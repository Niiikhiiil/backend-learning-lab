import * as grpc from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { fileURLToPath } from 'node:url';
export type QuoteRequest = { weightGrams: number; zone: string };
export type QuoteResponse = { costCents: number; currency: string; estimatedDays: number };
const definition = loadSync(fileURLToPath(new URL('../proto/shipping.proto', import.meta.url)), {
  defaults: true,
});
const loaded = grpc.loadPackageDefinition(definition) as unknown as {
  learning: { shipping: { Shipping: grpc.ServiceClientConstructor } };
};
export const Shipping = loaded.learning.shipping.Shipping;
export function quote(input: QuoteRequest): QuoteResponse {
  if (
    !Number.isInteger(input.weightGrams) ||
    input.weightGrams < 1 ||
    input.weightGrams > 100000 ||
    !['local', 'national', 'international'].includes(input.zone)
  )
    throw new Error('Invalid shipping request');
  const zone = input.zone === 'local' ? 1 : input.zone === 'national' ? 2 : 4;
  return {
    costCents: zone * (300 + Math.ceil(input.weightGrams / 500) * 100),
    currency: 'USD',
    estimatedDays: zone + 1,
  };
}
