import { describe,it,expect } from 'vitest';
import { parseGenerated,interviewContent,interviewSelection } from '../src/modules/ai/generation.js';
describe('AI output boundary',()=>{
 const valid={title:'Closures',prompt:'Explain lexical scope.',referenceAnswer:'Functions retain lexical scope.',rubric:['Scope','Lifetime','Example']};
 it('accepts structured output',()=>expect(parseGenerated(JSON.stringify(valid),interviewContent)).toEqual(valid));
 it('rejects malformed, incomplete and unexpected output',()=>{
   for(const raw of ['not json','{}',JSON.stringify({...valid,rubric:[]}),JSON.stringify({...valid,extra:'bad'})])expect(()=>parseGenerated(raw,interviewContent)).toThrow();
 });
 it('rejects unsupported language and question type',()=>expect(interviewSelection.safeParse({topicSlug:'javascript',difficulty:'easy',kind:'unknown',language:'english'}).success).toBe(false));
});
