import { Router } from 'express';
import * as grpc from '@grpc/grpc-js';
import { z } from 'zod';
import { Shipping, type QuoteRequest, type QuoteResponse } from '../../services/shipping.ts';
import { asyncRoute, HttpError } from '../../utils/http.ts';
export const router = Router();
const client = new Shipping(
  process.env.SHIPPING_ADDRESS || '127.0.0.1:50051',
  grpc.credentials.createInsecure(),
) as unknown as grpc.Client & {
  quote(
    input: QuoteRequest,
    options: { deadline: Date },
    callback: (error: grpc.ServiceError | null, response: QuoteResponse) => void,
  ): void;
};
router.post(
  '/gateway/shipping/quote',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        weightGrams: z.number().int().min(1).max(100000),
        zone: z.enum(['local', 'national', 'international']),
      })
      .parse(req.body);
    const result = await new Promise<QuoteResponse>((resolve, reject) =>
      client.quote(input, { deadline: new Date(Date.now() + 3000) }, (error, response) => {
        if (error) reject(new HttpError(503, 'Shipping microservice unavailable'));
        else resolve(response);
      }),
    );
    res.json(result);
  }),
);
export function closeGateway() {
  client.close();
}
