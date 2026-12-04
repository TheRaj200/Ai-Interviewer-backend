import {describe,it,expect} from 'vitest';
import {summarize,type AnalyticsRow} from '../src/modules/interviews/analytics.js';
import {buildEvaluation} from '../src/modules/interviews/evaluation.js';
const now=new Date('2026-01-03T12:00:00Z');
const row:AnalyticsRow={selection:{topicSlug:'js',kind:'coding',difficulty:'easy',language:'english'},status:'submitted',createdAt:now,finishedAt:now};
describe('Analytics',()=>{
 it('excludes missing scores and terminated interviews from assessment',()=>{
  const result=summarize([row,{...row,status:'terminated'},{...row,evaluation:buildEvaluation(null)}],now);
  expect(result.completed).toBe(2);expect(result.assessed).toBe(0);expect(result.average).toBeNull();expect(result.streak).toBe(1);
 });
 it('counts distinct consecutive UTC completion days',()=>{
  const result=summarize([row,row,{...row,finishedAt:new Date('2026-01-02T23:00:00Z')}],now);
  expect(result.streak).toBe(2);
 });
});
