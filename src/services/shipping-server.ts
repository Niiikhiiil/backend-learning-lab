import * as grpc from '@grpc/grpc-js';
import { Shipping, quote, type QuoteRequest, type QuoteResponse } from './shipping.ts';
const server = new grpc.Server();
server.addService(Shipping.service, {
  quote(
    call: grpc.ServerUnaryCall<QuoteRequest, QuoteResponse>,
    callback: grpc.sendUnaryData<QuoteResponse>,
  ) {
    try {
      callback(null, quote(call.request));
    } catch {
      callback({ code: grpc.status.INVALID_ARGUMENT, message: 'Invalid shipping request' });
    }
  },
});
server.bindAsync(
  process.env.SHIPPING_BIND || '127.0.0.1:50051',
  grpc.ServerCredentials.createInsecure(),
  (error, port) => {
    if (error) throw error;
    console.log('Shipping gRPC microservice listening on ' + port);
  },
);
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => server.tryShutdown(() => process.exit(0)));
