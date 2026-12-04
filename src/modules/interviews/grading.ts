import {getQuickJS,shouldInterruptAfterDeadline} from 'quickjs-emscripten';
export type TestCase={input:string;expected:string};
export type Grade={passed:number;total:number;failed:number;status:'completed'|'unavailable';expectedValues:'ai_generated_unverified'};
function canonical(v:unknown):string{
 if(v===null||typeof v!=='object')return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 const obj=v as Record<string,unknown>;
 return '{'+Object.keys(obj).sort().map(k=>JSON.stringify(k)+':'+canonical(obj[k])).join(',')+'}';
}
export async function gradeCode(code:string,cases:TestCase[]):Promise<Grade>{
 const total=cases.length;
 const unavailable:Grade={passed:0,total,failed:0,status:'unavailable',expectedValues:'ai_generated_unverified'};
 if(!total||total>8||code.length>60000)return unavailable;
 try{
  const prepared=cases.map(c=>({input:JSON.stringify(JSON.parse(c.input)),expected:canonical(JSON.parse(c.expected))}));
  const module=await getQuickJS();
  let passed=0;
  for(const test of prepared){
   const runtime=module.newRuntime();
   try{
    runtime.setMemoryLimit(16*1024*1024);
    runtime.setMaxStackSize(512*1024);
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now()+500));
    const vm=runtime.newContext();
    try{
     // No host functions, filesystem, networking or Node globals are installed.
     const source='const input = JSON.parse('+JSON.stringify(test.input)+');\n'+code+'\n;typeof solve === "function" ? JSON.stringify(solve(input)) : undefined;';
     const result=vm.evalCode(source,'submission.js');
     if(result.error){result.error.dispose();continue;}
     try{
      if(vm.typeof(result.value)!=='string')continue;
      const actual=vm.getString(result.value);
      if(actual.length<=12000&&canonical(JSON.parse(actual))===test.expected)passed++;
     }catch{/* Invalid candidate return value. */}
     finally{result.value.dispose();}
    }finally{vm.dispose();}
   }finally{runtime.dispose();}
  }
  return {passed,total,failed:total-passed,status:'completed',expectedValues:'ai_generated_unverified'};
 }catch{return unavailable;}
}
