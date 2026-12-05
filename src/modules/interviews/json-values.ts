export function canonicalJson(value:unknown,depth=0):string{
 if(depth>40)throw new Error('JSON nesting limit');
 if(value===null||typeof value==='string'||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='number'){
  if(!Number.isFinite(value)||(Number.isInteger(value)&&!Number.isSafeInteger(value)))throw new Error('Unsupported JSON number');
  return JSON.stringify(value);
 }
 if(Array.isArray(value))return '['+value.map(v=>canonicalJson(v,depth+1)).join(',')+']';
 if(typeof value!=='object')throw new Error('Invalid JSON value');
 const obj=value as Record<string,unknown>;
 return '{'+Object.keys(obj).sort().map(k=>JSON.stringify(k)+':'+canonicalJson(obj[k],depth+1)).join(',')+'}';
}
