import './demo.js'; // first: it sets defaults the other files read
import { createApp } from './app.js';
import { Db } from './db.js';
import { seed } from './seed.js';
const app = await createApp();
if (process.env.NODE_ENV !== 'production') await seed(app.get(Db));
const port = Number(process.env.PORT ?? 3000);
await app.listen(port, process.env.HOST ?? '127.0.0.1');
console.log(`AgroConnect API on http://localhost:${port}`);
