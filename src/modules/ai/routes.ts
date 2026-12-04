import { Hono } from 'hono';
import type { Db } from 'mongodb';
import type { Auth } from '../auth/auth.js';
import { requireSession,requireAdmin,type AppContext } from '../../middleware/auth.js';
import { AppError } from '../../core/errors.js';
import { questionInput } from '../questions/questions.js';
import { refineQuestion } from './generation.js';

export function createAiRoutes(db:Db,auth:Auth,model:string,adminKey?:string) {
  const router=new Hono<AppContext>();
  let running=false;
  let nextAllowed=0;
  router.post('/admin/ai/refine',requireSession(auth),requireAdmin(),async c=>{
    if(!adminKey)throw new AppError(503,'ADMIN_AI_NOT_CONFIGURED','Admin AI is not configured');
    const draft=questionInput.parse(await c.req.json());
    const topic=await db.collection('topics').findOne({slug:draft.topicSlug,active:true},{projection:{name:1}});
    if(!topic)throw new AppError(422,'INVALID_TOPIC','Choose an active topic');
    if(running||Date.now()<nextAllowed)throw new AppError(429,'AI_RATE_LIMITED','Another refinement is running or cooling down');
    running=true;nextAllowed=Date.now()+3000;
    try {
      const data=await refineQuestion(adminKey,model,draft,String(topic.name),c.req.raw.signal);
      return c.json({data});
    } finally {running=false;}
  });
  return router;
}
