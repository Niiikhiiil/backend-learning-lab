import { startConsumer } from '../modules/messaging/messaging.routes.ts';
const connection = await startConsumer();
console.log('RabbitMQ audit consumer started');
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, async () => {
    await connection.close();
    process.exit(0);
  });
