import type { Grade } from './grading.js';
import { z } from 'zod';
const text=z.string().trim().min(1).max(500);
export const codeReviewSchema=z.object({
 coding:z.number().int().min(0).max(30),
 problemSolving:z.number().int().min(0).max(15),
 strengths:z.array(text).max(5),
 improvements:z.array(text).min(1).max(5),
 complexity:z.object({time:text,space:text,reasoning:text}).strict(),
 summary:text,
}).strict();
export type Evaluation={
 version:1;
 evidence:'static_code_review'|'none';
 assessedAt:Date;
 categories:{key:string;label:string;score:number|null;max:number}[];
 assessedScore:number;
 assessedMax:number;
 strengths:string[];
 improvements:string[];
 complexity:{time:string;space:string;reasoning:string}|null;
 summary:string;
 hiddenTestSummary?:Grade;
 ranked:false;
};
export function buildEvaluation(review:z.infer<typeof codeReviewSchema>|null,now=new Date()):Evaluation{
 const categories=[
 {key:'technical',label:'Technical knowledge',score:null,max:30},
 {key:'coding',label:'Coding / debugging (static review)',score:review?.coding??null,max:30},
 {key:'problemSolving',label:'Problem solving (static review)',score:review?.problemSolving??null,max:15},
 {key:'communication',label:'Communication clarity',score:null,max:10},
 {key:'english',label:'English proficiency',score:null,max:10},
 {key:'explanation',label:'Code explanation',score:null,max:5},
 ];
 return {version:1,evidence:review?'static_code_review':'none',assessedAt:now,categories,assessedScore:categories.reduce((sum,c)=>sum+(c.score??0),0),assessedMax:categories.reduce((sum,c)=>sum+(c.score===null?0:c.max),0),strengths:review?.strengths??[],improvements:review?.improvements??[],complexity:review?.complexity??null,summary:review?.summary??'No assessable code evidence was available. Voice answers are not captured for scoring in this preview.',ranked:false};
}
