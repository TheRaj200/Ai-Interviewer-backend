import {describe,it,expect} from 'vitest';
import {questionInput,validatePracticeCases,publicPractice} from '../src/modules/questions/questions.js';
const base={topicSlug:'javascript',title:'Sum',prompt:'Return input',answer:'Return x',difficulty:'easy',kind:'coding'} as const;
describe('Practice cases',()=>{
 it('keeps hidden cases private',()=>{
 const content=questionInput.parse({...base,samples:[{input:'1',expected:'1'}],hiddenTests:[{input:'987654',expected:'987654'}]});
 validatePracticeCases(content);
 const result=publicPractice({...content,version:1,publishedAt:new Date()});
 expect(result.samples).toHaveLength(1);expect(JSON.stringify(result)).not.toContain('987654');expect(result).not.toHaveProperty('hiddenTests');
 });
 it('rejects duplicate inputs across visibility',()=>expect(()=>validatePracticeCases(questionInput.parse({...base,samples:[{input:'{"a":1,"b":2}',expected:'1'}],hiddenTests:[{input:'{"b":2,"a":1}',expected:'2'}]}))).toThrow());
 it('rejects malformed JSON and theory tests',()=>{
 expect(()=>validatePracticeCases(questionInput.parse({...base,samples:[{input:'undefined',expected:'1'}]}))).toThrow();
 expect(()=>validatePracticeCases(questionInput.parse({...base,kind:'theory',samples:[{input:'1',expected:'1'}]}))).toThrow();
 });
 it('preserves old questions without cases',()=>expect(()=>validatePracticeCases(questionInput.parse(base))).not.toThrow());
});
