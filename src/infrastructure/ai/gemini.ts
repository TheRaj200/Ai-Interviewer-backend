import { GoogleGenAI } from '@google/genai';
import { AppError } from '../../core/errors.js';

export function geminiClient(apiKey: string) {
  return new GoogleGenAI({ apiKey, vertexai: false });
}
const allowedReasons=new Set(['API_KEY_INVALID','API_KEY_SERVICE_BLOCKED','API_KEY_HTTP_REFERRER_BLOCKED','API_KEY_IP_ADDRESS_BLOCKED','API_KEY_EXPIRED','SERVICE_DISABLED','BILLING_DISABLED','ACCESS_TOKEN_TYPE_UNSUPPORTED','API_KEY_ANDROID_APP_BLOCKED','PERMISSION_DENIED','UNAUTHENTICATED','INVALID_ARGUMENT','NOT_FOUND','RESOURCE_EXHAUSTED','FAILED_PRECONDITION','UNAVAILABLE','INTERNAL']);
export function providerReason(body:unknown):string{
 if(!body||typeof body!=='object'||!('error' in body))return 'UNKNOWN';
 const error=body.error;
 if(!error||typeof error!=='object')return 'UNKNOWN';
 if('details' in error&&Array.isArray(error.details)){
  for(const detail of error.details){
   if(detail&&typeof detail==='object'&&typeof detail.reason==='string'&&allowedReasons.has(detail.reason))return detail.reason;
  }
 }
 return 'status' in error&&typeof error.status==='string'&&allowedReasons.has(error.status)?error.status:'UNKNOWN';
}
export function validationError(stage:'list_models'|'get_model',status:number,reason:string,model:string){
 const diagnostic={provider:'gemini' as const,stage,upstreamStatus:status,reason,model};
 const suffix=' (Google HTTP '+status+', '+reason+').';
 if(status===429)return new AppError(429,'AI_RATE_LIMITED','Gemini quota or rate limit reached'+suffix,diagnostic);
 if(reason==='API_KEY_INVALID'||reason==='API_KEY_EXPIRED'||status===401)return new AppError(422,'INVALID_AI_KEY','Google rejected the API key'+suffix,diagnostic);
 if(stage==='get_model'&&status===404)return new AppError(422,'AI_MODEL_UNAVAILABLE','Configured model '+model+' is unavailable to this key'+suffix,diagnostic);
 if(status===403)return new AppError(422,'AI_PERMISSION_DENIED','Google denied '+(stage==='list_models'?'API access':'model access')+suffix,diagnostic);
 if(status===400||status===404)return new AppError(422,'AI_VALIDATION_FAILED','Google rejected '+(stage==='list_models'?'model-list authentication':'configured model '+model)+suffix,diagnostic);
 return new AppError(503,'AI_UNAVAILABLE','Gemini verification failed'+suffix,diagnostic);
}
export function generationError(error: unknown, model: string) {
 const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : 0;
 let reason = 'UNKNOWN';
 if (error instanceof Error) {
   try {
     const body = JSON.parse(error.message);
     reason = providerReason(body);
     // Only retain fixed classifications. Provider text may contain user data.
     const message = typeof body?.error?.message === 'string' ? body.error.message : '';
     if (/reported as leaked/i.test(message)) reason = 'API_KEY_LEAKED';
     else if (/free[ -]tier (?:is )?(?:not available|unavailable|restricted)/i.test(message)) reason = 'FREE_TIER_UNAVAILABLE';
     else if (/project has been denied access/i.test(message)) reason = 'PROJECT_ACCESS_DENIED';
     else if (/user location is not supported/i.test(message)) reason = 'LOCATION_UNSUPPORTED';
   } catch { /* Transport failures may have no provider JSON. */ }
 }
 const diagnostic = {provider:'gemini' as const, stage:'generate_content' as const, upstreamStatus:status, reason, model};
 const detail = status ? ` (Google HTTP ${status}, ${reason}, ${model}).` : '.';
 if (reason === 'API_KEY_LEAKED' || reason === 'API_KEY_INVALID' || reason === 'API_KEY_EXPIRED')
   return new AppError(422,'INVALID_AI_KEY','Google rejected the saved Gemini credential'+detail,diagnostic);
 if (reason === 'FREE_TIER_UNAVAILABLE' || reason === 'PROJECT_ACCESS_DENIED')
   return new AppError(422,'AI_GENERATION_DENIED','Google restricted generation for this project. Check its Status and Billing Tier in Google AI Studio Projects'+detail,diagnostic);
 if (status === 401 || status === 403)
   return new AppError(422,'AI_GENERATION_DENIED','Google denied content generation for this credential and model'+detail,diagnostic);
 if (status === 429) return new AppError(429,'AI_RATE_LIMITED','Gemini generation quota or rate limit reached'+detail,diagnostic);
 if (status === 404) return new AppError(422,'AI_MODEL_UNAVAILABLE','Google could not serve the configured generation model'+detail,diagnostic);
 return new AppError(503,'AI_UNAVAILABLE','Gemini generation failed'+detail,diagnostic);
}

export async function verifyGenerationAccess(apiKey: string, model: string) {
 try {
   await geminiClient(apiKey).models.generateContent({
     model, contents:'Reply OK.', config:{maxOutputTokens:8,abortSignal:AbortSignal.timeout(12000)},
   });
 } catch (error) {
   throw generationError(error, model);
 }
}

export async function validateGeminiKey(apiKey:string,model:string){
 const signal=AbortSignal.timeout(12000);
 for(const stage of ['list_models','get_model'] as const){
  const path=stage==='list_models'?'models?pageSize=1':'models/'+encodeURIComponent(model);
  let response:Response;
  try{response=await fetch('https://generativelanguage.googleapis.com/v1beta/'+path,{headers:{'x-goog-api-key':apiKey},signal,redirect:'error'});}
  catch{throw validationError(stage,0,'NETWORK_OR_TIMEOUT',model);}
  if(!response.ok){const body:unknown=await response.json().catch(()=>null);throw validationError(stage,response.status,providerReason(body),model);}
  if(stage==='get_model'){
   const body=await response.json().catch(()=>null) as {supportedGenerationMethods?:unknown}|null;
   if(!Array.isArray(body?.supportedGenerationMethods)||!body.supportedGenerationMethods.includes('generateContent'))throw validationError(stage,422,'GENERATE_CONTENT_UNSUPPORTED',model);
  }else{await response.body?.cancel();}
 }
}
