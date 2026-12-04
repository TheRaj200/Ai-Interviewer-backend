import { MongoClient } from 'mongodb';
import type { Config } from '../../config/env.js';

export function createDatabase(config: Config) {
  const client = new MongoClient(config.MONGODB_URI, {
    maxPoolSize: 10,
    minPoolSize: 0,
    maxIdleTimeMS: 60_000,
    serverSelectionTimeoutMS: 5_000,
    waitQueueTimeoutMS: 3_000,
  });
  const db = client.db(config.MONGODB_DATABASE);

  return {
    client,
    db,
    async connect() {
      await client.connect();
      await db.command({ ping: 1 });
    },
    async ready() {
      try {
        await db.command({ ping: 1 }, { timeoutMS: 3_000 });
        return true;
      } catch {
        return false;
      }
    },
    close: () => client.close(),
  };
}
