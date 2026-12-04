import type {Db} from 'mongodb';
import type {Logger} from 'pino';
export async function ensureErrorEventIndexes(db:Db){
 await db.collection('error_events').createIndex({createdAt:1},{expireAfterSeconds:604800});
 await db.collection('error_events').createIndex({requestId:1});
}
type Event={requestId:string;method:string;route:string;status:number;code:string;provider?:unknown};
export async function recordError(db:Db|undefined,logger:Logger,event:Event){
 logger.warn(event,'request error');
 if(!db)return;
 try{await db.collection('error_events').insertOne({...event,createdAt:new Date()},{timeoutMS:1000});}
 catch{logger.warn({requestId:event.requestId},'error event persistence failed');}
}
