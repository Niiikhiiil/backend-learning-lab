import { migrate } from './database/migrations.ts';
import { createServer } from 'node:http';
import { app } from './app.ts';
import { attachRealtime, attachRawWebSocket } from './modules/realtime/realtime.routes.ts';
import { startCron } from './modules/jobs/cron.service.ts';
import { recoverLocalJobs, closeQueue } from './modules/jobs/jobs.routes.ts';
import { closeCache } from './modules/cache/cache.routes.ts';
import { closeGateway } from './modules/gateway/gateway.routes.ts';
const server = createServer(app);
const io = attachRealtime(server);
const raw = attachRawWebSocket(server);
const cron = startCron();
migrate();
recoverLocalJobs();
server.listen(Number(process.env.PORT || 3000), () =>
  console.log('Learning API listening on port ' + (process.env.PORT || 3000)),
);
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    cron.stop();
    closeGateway();
    for (const socket of raw.clients) socket.terminate();
    raw.close();
    io.close(async () => {
      await Promise.allSettled([closeCache(), closeQueue()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  });
