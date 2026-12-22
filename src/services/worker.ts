import { startWorker } from '../modules/jobs/jobs.routes.ts';
const worker = startWorker();
console.log('BullMQ report worker started');
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, async () => {
    await worker.close();
    process.exit(0);
  });
