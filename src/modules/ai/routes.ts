import type { Keyring } from '../../infrastructure/encryption/credentials.js';
import { getProviderKey } from '../credentials/credentials.js';
import { Hono } from 'hono';
import type { Db } from 'mongodb';
import type { Auth } from '../auth/auth.js';
import { requireSession,requireAdmin,type AppContext } from '../../middleware/auth.js';
import { AppError } from '../../core/errors.js';
import { questionInput } from '../questions/questions.js';
import { refineQuestion } from './generation.js';

export function createAiRoutes(db:Db,auth:Auth,model:string,ring:Keyring,adminKey?:string) {
  const router=new Hono<AppContext>();
  let running=false;
  let nextAllowed=0;
  router.post('/admin/ai/refine',requireSession(auth),requireAdmin(),async c=>{
    let key:string;
    try{key=await getProviderKey(db,c.get('user').id,ring,true);}catch(error){
      if(!(error instanceof AppError)||error.code!=='AI_KEY_REQUIRED')throw error;
      if(!adminKey)throw new AppError(503,'ADMIN_AI_NOT_CONFIGURED','Connect your admin Gemini key in Admin settings');
      key=adminKey;
    }
    const draft=questionInput.parse(await c.req.json());
    const topic=await db.collection('topics').findOne({slug:draft.topicSlug,active:true},{projection:{name:1}});
    if(!topic)throw new AppError(422,'INVALID_TOPIC','Choose an active topic');
    if(running||Date.now()<nextAllowed)throw new AppError(429,'AI_RATE_LIMITED','Another refinement is running or cooling down');
    running=true;nextAllowed=Date.now()+3000;
    try {
      const data=await refineQuestion(key,model,draft,String(topic.name),c.req.raw.signal);
      return c.json({data});
    } finally {running=false;}
  });
  return router;
}
