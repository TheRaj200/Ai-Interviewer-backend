import {Worker} from 'node:worker_threads';
import type {Grade,TestCase} from './grading.js';
export async function executeHiddenTests(code:string,cases:TestCase[]):Promise<Grade>{
 const unavailable:Grade={passed:0,total:cases.length,failed:0,status:'unavailable',expectedValues:'ai_generated_unverified'};
 if(!cases.length||cases.length>8||code.length>60000)return unavailable;
 // Production worker is emitted by tsc. No candidate code enters Node eval.
 return new Promise(resolve=>{
  let worker:Worker;
  try{worker=new Worker(new URL('./grading.worker.js',import.meta.url),{workerData:{code,cases},resourceLimits:{maxOldGenerationSizeMb:48,maxYoungGenerationSizeMb:16,stackSizeMb:2},env:{},execArgv:[]});}catch{resolve(unavailable);return;}
  let done=false;
  const finish=(value:Grade)=>{if(done)return;done=true;clearTimeout(timer);void worker.terminate().catch(()=>{});resolve(value);};
  const timer=setTimeout(()=>finish(unavailable),7000);
  worker.once('message',(value:Grade|null)=>finish(value??unavailable));
  worker.once('error',()=>finish(unavailable));
  worker.once('exit',()=>finish(unavailable));
 });
}
