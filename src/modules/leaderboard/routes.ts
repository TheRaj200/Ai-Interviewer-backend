import { Hono } from 'hono';
import type { Auth } from '../auth/auth.js';
import { requireSession,type AppContext } from '../../middleware/auth.js';

export function createLeaderboardRoutes(auth:Auth){
 const router=new Hono<AppContext>();
 router.get('/leaderboard',requireSession(auth),c=>c.json({data:{
  enabled:false,
  reason:'Ranked interviews require verified server-side execution, calibrated difficulty and verified conversation evidence.',
  entries:[],
  myStanding:null,
 }}));
 return router;
}
