import {describe,it,expect} from 'vitest';
import {buildEvaluation,codeReviewSchema} from '../src/modules/interviews/evaluation.js';
describe('Evidence-limited assessment',()=>{
 const review={coding:24,problemSolving:12,strengths:['Clear loop'],improvements:['Handle empty input'],complexity:{time:'O(n)',space:'O(1)',reasoning:'Single pass'},summary:'Static review only'};
 it('uses only assessed categories and never ranks',()=>{
  const result=buildEvaluation(codeReviewSchema.parse(review));
  expect(result.assessedScore).toBe(36);expect(result.assessedMax).toBe(45);expect(result.ranked).toBe(false);
  expect(result.categories.find(x=>x.key==='english')?.score).toBeNull();
 });
 it('does not fabricate a score for absent evidence',()=>{
  expect(buildEvaluation(null).assessedMax).toBe(0);
  expect(buildEvaluation(null).categories.every(x=>x.score===null)).toBe(true);
 });
 it('rejects out-of-range scores',()=>expect(codeReviewSchema.safeParse({...review,coding:31}).success).toBe(false));
});
