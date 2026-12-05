import {getQuickJS,shouldInterruptAfterDeadline} from 'quickjs-emscripten';
import {canonicalJson as canonical} from './json-values.js';
export type TestCase={input:string;expected:string};
export type Grade={passed:number;total:number;failed:number;status:'completed'|'unavailable';expectedValues:'ai_generated_unverified'};
export async function gradeCode(code:string,cases:TestCase[]):Promise<Grade>{
 const total=cases.length;
 const unavailable:Grade={passed:0,total,failed:0,status:'unavailable',expectedValues:'ai_generated_unverified'};
 if(!total||total>8||code.length>60000)return unavailable;
 try{
  const prepared=cases.map(c=>({input:canonical(JSON.parse(c.input)),expected:canonical(JSON.parse(c.expected))}));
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
     // Capture the host-side VM handles before running any candidate code.
     // No expected outputs, host functions or host APIs enter the guest.
     const setup=vm.evalCode('(function(){const parse=JSON.parse;const stringify=JSON.stringify;return {parse,stringify};})()');
     if(setup.error){setup.error.dispose();throw new Error('Sandbox setup failed');}
     const json=setup.value;
     try{
      const parse=vm.getProp(json,'parse'),stringify=vm.getProp(json,'stringify');
      try{
       const inputString=vm.newString(test.input);
       const parsed=vm.callFunction(parse,vm.undefined,inputString);
       inputString.dispose();
       if(parsed.error){parsed.error.dispose();continue;}
       try{
        const compiled=vm.evalCode('(function(input){"use strict";\n'+code+'\n;return typeof solve === "function" ? solve(input) : undefined;\n})','submission.js');
        if(compiled.error){compiled.error.dispose();continue;}
        try{
         const result=vm.callFunction(compiled.value,vm.undefined,parsed.value);
         if(result.error){result.error.dispose();continue;}
         try{
          const encoded=vm.callFunction(stringify,vm.undefined,result.value);
          if(encoded.error){encoded.error.dispose();continue;}
          try{
           if(vm.typeof(encoded.value)!=='string')continue;
           const actual=vm.getString(encoded.value);
           if(actual.length<=12000&&canonical(JSON.parse(actual))===test.expected)passed++;
          }catch{/* Invalid candidate return value. */}
          finally{encoded.value.dispose();}
         }finally{result.value.dispose();}
        }finally{compiled.value.dispose();}
       }finally{parsed.value.dispose();}
      }finally{parse.dispose();stringify.dispose();}
     }finally{json.dispose();}
    }finally{vm.dispose();}
   }finally{runtime.dispose();}
  }
  return {passed,total,failed:total-passed,status:'completed',expectedValues:'ai_generated_unverified'};
 }catch{return unavailable;}
}
