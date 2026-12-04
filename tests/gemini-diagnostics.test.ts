import {describe,it,expect} from 'vitest';
import {providerReason,validationError} from '../src/infrastructure/ai/gemini.js';
describe('Gemini diagnostics',()=>{
 it('extracts only allowlisted reasons',()=>expect(providerReason({error:{details:[{reason:'API_KEY_INVALID',metadata:{key:'secret'}}]}})).toBe('API_KEY_INVALID'));
 it('never copies arbitrary upstream text',()=>expect(providerReason({error:{message:'secret',status:'secret',details:[{reason:'secret'}]}})).toBe('UNKNOWN'));
 it('distinguishes model and authentication errors',()=>{
 expect(validationError('get_model',404,'NOT_FOUND','gemini-test').code).toBe('AI_MODEL_UNAVAILABLE');
 expect(validationError('list_models',400,'API_KEY_INVALID','gemini-test').code).toBe('INVALID_AI_KEY');
 });
});
