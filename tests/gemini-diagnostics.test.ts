import {describe,it,expect} from 'vitest';
import {generationError,providerReason,validationError} from '../src/infrastructure/ai/gemini.js';
describe('Gemini diagnostics',()=>{
 it.each([
   [403,'PERMISSION_DENIED','AI_GENERATION_DENIED'],
   [401,'UNAUTHENTICATED','AI_GENERATION_DENIED'],
   [400,'API_KEY_INVALID','INVALID_AI_KEY'],
   [429,'RESOURCE_EXHAUSTED','AI_RATE_LIMITED'],
 ])('classifies generation HTTP %i with %s', (status,reason,code)=>{
   const provider=Object.assign(new Error(JSON.stringify({error:{message:'private-marker',details:[{reason}]}})),{status});
   const error=generationError(provider,'gemini-test');
   expect(error.code).toBe(code);
   expect(error.diagnostic).toMatchObject({stage:'generate_content',upstreamStatus:status,reason});
   expect(error.message+JSON.stringify(error.diagnostic)).not.toContain('private-marker');
 });
 it('recognizes a restricted free tier without retaining the raw provider message',()=>{
   const error=generationError(Object.assign(new Error(JSON.stringify({error:{status:'PERMISSION_DENIED',message:'The Gemini API free tier is not available for this project. private-marker'}})),{status:403}),'gemini-test');
   expect(error.diagnostic?.reason).toBe('FREE_TIER_UNAVAILABLE');
   expect(error.message).toContain('Google AI Studio Projects');
   expect(error.message).not.toContain('private-marker');
 });
 it('extracts only allowlisted reasons',()=>expect(providerReason({error:{details:[{reason:'API_KEY_INVALID',metadata:{key:'secret'}}]}})).toBe('API_KEY_INVALID'));
 it('never copies arbitrary upstream text',()=>expect(providerReason({error:{message:'secret',status:'secret',details:[{reason:'secret'}]}})).toBe('UNKNOWN'));
 it('distinguishes model and authentication errors',()=>{
 expect(validationError('get_model',404,'NOT_FOUND','gemini-test').code).toBe('AI_MODEL_UNAVAILABLE');
 expect(validationError('list_models',400,'API_KEY_INVALID','gemini-test').code).toBe('INVALID_AI_KEY');
 });
});
