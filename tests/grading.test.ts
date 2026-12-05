import {describe,it,expect} from 'vitest';
import {gradeCode} from '../src/modules/interviews/grading.js';
const cases=[{input:'[1,2]',expected:'3'},{input:'[]',expected:'0'}];
describe('Server WASM grading',()=>{
 it('executes isolated cases',async()=>expect(await gradeCode('function solve(x){return x.reduce((a,b)=>a+b,0)}',cases)).toMatchObject({passed:2,total:2,status:'completed'}));
 it('interrupts infinite loops',async()=>expect(await gradeCode('function solve(){while(true){}}',cases.slice(0,1))).toMatchObject({passed:0,failed:1,status:'completed'}));
 it('does not expose host APIs',async()=>expect(await gradeCode('function solve(){return typeof process+":"+typeof fetch+":"+typeof require}',[{input:'null',expected:'"undefined:undefined:undefined"'}])).toMatchObject({passed:1}));
 it('compares object keys independent of order',async()=>expect(await gradeCode('function solve(){return {b:2,a:1}}',[{input:'null',expected:'{"a":1,"b":2}'}])).toMatchObject({passed:1}));
 it('does not accept a replaced JSON serializer',async()=>expect(await gradeCode('JSON.stringify=()=>"3";function solve(){return 99}',cases.slice(0,1))).toMatchObject({passed:0,failed:1}));
 it('does not let a candidate replace the parsed input',async()=>expect(await gradeCode('JSON.parse=()=>[99];function solve(x){return x.reduce((a,b)=>a+b,0)}',cases)).toMatchObject({passed:2}));
 it('rejects nonfinite and unsafe expected values',async()=>expect(await gradeCode('function solve(){return null}',[{input:'null',expected:'1e999'}])).toMatchObject({status:'unavailable'}));
 it('reports infrastructure failure separately',async()=>expect(await gradeCode('function solve(){return 1}',[])).toMatchObject({status:'unavailable'}));
});
