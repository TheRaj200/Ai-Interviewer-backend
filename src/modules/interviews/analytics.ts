import type { Interview } from './state.js';
export type AnalyticsRow=Pick<Interview,'selection'|'status'|'createdAt'|'submittedAt'|'evaluation'|'finishedAt'>;
export function utcDay(date:Date){return date.toISOString().slice(0,10);}
export function summarize(rows:AnalyticsRow[],now=new Date()){
 const completed=rows.filter(r=>r.status==='submitted');
 const scored=completed.filter(r=>r.evaluation?.evidence==='static_code_review'&&r.evaluation.assessedMax===45);
 const completionDate=(r:AnalyticsRow)=>r.finishedAt??r.submittedAt??r.createdAt;
 const trendRows=[...scored].sort((a,b)=>completionDate(b).getTime()-completionDate(a).getTime()).slice(0,20).reverse();
 const percentage=(r:AnalyticsRow)=>Math.round(100*r.evaluation!.assessedScore/r.evaluation!.assessedMax);
 const average=(items:AnalyticsRow[])=>items.length?Math.round(items.reduce((s,r)=>s+percentage(r),0)/items.length):null;
 const topics=new Map<string,{completed:number;scored:AnalyticsRow[]}>();
 for(const row of completed){const key=row.selection.topicSlug;const item=topics.get(key)??{completed:0,scored:[]};item.completed++;if(row.evaluation?.evidence==='static_code_review'&&row.evaluation.assessedMax===45)item.scored.push(row);topics.set(key,item);}
 const days=new Set(completed.map(r=>utcDay(r.finishedAt??r.submittedAt??r.createdAt)));
 let day=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
 if(!days.has(utcDay(day)))day=new Date(day.getTime()-86400000);
 let streak=0;while(days.has(utcDay(day))){streak++;day=new Date(day.getTime()-86400000);}
 const topicStats=[...topics].map(([topicSlug,item])=>({topicSlug,completed:item.completed,assessed:item.scored.length,average:average(item.scored)})).sort((a,b)=>a.topicSlug.localeCompare(b.topicSlug));
 const weakest=topicStats.filter(t=>t.assessed>=2&&t.average!==null).sort((a,b)=>a.average!-b.average!||a.topicSlug.localeCompare(b.topicSlug))[0];
 return {completed:completed.length,terminated:rows.filter(r=>r.status==='terminated').length,assessed:scored.length,average:average(scored),streak,timezone:'UTC',topics:topicStats,trend:trendRows.map(r=>({date:completionDate(r),topicSlug:r.selection.topicSlug,percentage:percentage(r)})),recommendation:weakest&&weakest.average!<70?{topicSlug:weakest.topicSlug,reason:'Review this topic: your recent static code assessments average below 70%.'}:null};
}
