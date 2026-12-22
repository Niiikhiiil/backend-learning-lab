import { WebSocket } from 'ws';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as socketClient } from 'socket.io-client';
import * as grpc from '@grpc/grpc-js';
import type { AddressInfo } from 'node:net';

test('Backend end-to-end learning examples', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'learning-lab-'));
  Object.assign(process.env, {
    DATABASE: ':memory:',
    UPLOAD_DIR: folder,
    AUTH_SECRET: 'integration-test-secret-12345678901234567890',
    REDIS_URL: '',
    AMQP_URL: '',
    S3_BUCKET: '',
    STRIPE_SECRET_KEY: '',
    SMTP_HOST: '',
    LOG_LEVEL: 'silent',
  });
  const shipping = await import('../src/services/shipping.ts');
  const grpcServer = new grpc.Server();
  grpcServer.addService(shipping.Shipping.service, {
    quote(
      call: grpc.ServerUnaryCall<
        import('../src/services/shipping.ts').QuoteRequest,
        import('../src/services/shipping.ts').QuoteResponse
      >,
      callback: grpc.sendUnaryData<import('../src/services/shipping.ts').QuoteResponse>,
    ) {
      callback(null, shipping.quote(call.request));
    },
  });
  const grpcPort = await new Promise<number>((resolve, reject) =>
    grpcServer.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (error, port) =>
      error ? reject(error) : resolve(port),
    ),
  );
  process.env.SHIPPING_ADDRESS = '127.0.0.1:' + grpcPort;
  const { app } = await import('../src/app.ts');
  const { db } = await import('../src/database/sqlite.ts');
  const { passwordHash, matches } = await import('../src/utils/crypto.ts');
  const { attachRealtime, attachRawWebSocket } =
    await import('../src/modules/realtime/realtime.routes.ts');
  const { closeGateway } = await import('../src/modules/gateway/gateway.routes.ts');
  const server = createServer(app);
  const io = attachRealtime(server);
  const raw = attachRawWebSocket(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const request = async (
    path: string,
    method = 'GET',
    body?: unknown,
    token?: string,
    status = 200,
  ) => {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = 'Bearer ' + token;
    if (body !== undefined && !(body instanceof FormData))
      headers['content-type'] = 'application/json';
    const response = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
    const content = await response.text();
    assert.equal(response.status, status, path + ' ' + content);
    return response.headers.get('content-type')?.includes('application/json')
      ? JSON.parse(content)
      : content;
  };
  let token = '',
    admin = '',
    productId: number,
    paymentId: string;
  const password = 'student-password123';
  try {
    await t.test('password hashing and login / RBAC', async () => {
      const hash = passwordHash(password);
      assert.ok(matches(password, hash));
      assert.ok(!matches('wrong', hash));
      db.prepare(
        "INSERT INTO users(name,email,password,role,verified) VALUES ('Admin','admin@example.com',?,'admin',1)",
      ).run(passwordHash(password));
      await request(
        '/auth/register',
        'POST',
        { name: 'Student', email: 'student@example.com', password },
        undefined,
        201,
      );
      token = (await request('/auth/login', 'POST', { email: 'student@example.com', password }))
        .token;
      admin = (await request('/auth/login', 'POST', { email: 'admin@example.com', password }))
        .token;
      await request('/products', 'POST', { name: 'Book', price: 1000, stock: 20 }, token, 403);
    });
    await t.test('REST CRUD, cache, order rollback and payment refund', async () => {
      const first = await request('/cache/products');
      assert.equal(first.source, 'database');
      assert.equal((await request('/cache/products')).source, 'memory');
      const product = await request(
        '/products',
        'POST',
        { name: 'Book', price: 1000, stock: 20 },
        admin,
        201,
      );
      productId = product.id;
      assert.equal((await request('/cache/products')).data.products, 1);
      await request('/orders', 'POST', [{ product_id: product.id, quantity: 99 }], token, 409);
      assert.equal((await request('/products/' + product.id)).stock, 20);
      const order = (
        await request('/orders', 'POST', [{ product_id: product.id, quantity: 2 }], token, 201)
      ).order;
      assert.equal((await request('/products/' + product.id)).stock, 18);
      const payment = await request(
        '/payments/checkout',
        'POST',
        { orderId: order.id },
        token,
        201,
      );
      paymentId = payment.id;
      assert.equal(payment.amount, 2000);
      assert.equal(
        (await request('/payments/' + paymentId + '/mock-complete', 'POST', {}, token)).status,
        'paid',
      );
      assert.equal(
        (await request('/payments/' + paymentId + '/refund', 'POST', {}, admin)).status,
        'refunded',
      );
    });
    await t.test('JWT refresh rotation and replay invalidation', async () => {
      const pair = await request('/auth/jwt/login', 'POST', {
        email: 'student@example.com',
        password,
      });
      await request('/me', 'GET', undefined, pair.accessToken);
      const newer = await request('/auth/jwt/refresh', 'POST', { refreshToken: pair.refreshToken });
      await request(
        '/auth/jwt/refresh',
        'POST',
        { refreshToken: pair.refreshToken },
        undefined,
        401,
      );
      await request('/me', 'GET', undefined, newer.accessToken, 401);
    });
    await t.test('GraphQL and gRPC gateway', async () => {
      const query = await request('/graphql', 'POST', { query: '{ products { id name stock } }' });
      assert.equal(query.data.products[0].name, 'Book');
      const quote = await request('/gateway/shipping/quote', 'POST', {
        weightGrams: 500,
        zone: 'local',
      });
      assert.equal(quote.costCents, 400);
    });
    await t.test('multipart upload, owner authorization and CSV', async () => {
      const form = new FormData();
      form.append('file', new Blob(['hello']), 'hello.txt');
      const uploaded = await request('/files', 'POST', form, token, 201);
      assert.equal(await request('/files/' + uploaded.id, 'GET', undefined, token), 'hello');
      await request('/files/' + uploaded.id, 'GET', undefined, admin, 404);
      await request('/files/' + uploaded.id, 'DELETE', undefined, token, 204);
      const csv = new FormData();
      csv.append('file', new Blob(['name,price,stock\nPen,100,5\n']), 'products.csv');
      assert.equal((await request('/csv/products/import', 'POST', csv, admin, 201)).inserted, 1);
      assert.match(await request('/csv/products/export', 'GET', undefined, admin), /Pen/);
    });
    await t.test('background job and message event', async () => {
      const job = await request('/jobs/report', 'POST', {}, token, 202);
      let result;
      for (let i = 0; i < 20; i++) {
        result = await request('/jobs/' + job.id, 'GET', undefined, token);
        if (result.status === 'completed') break;
        await new Promise((r) => setTimeout(r, 20));
      }
      assert.equal(result.status, 'completed');
      assert.equal(result.result.products, 2);
      await request('/messages/audit', 'POST', { message: 'Inventory checked' }, admin, 202);
      assert.equal(
        (await request('/messages/audit', 'GET', undefined, admin))[0].message,
        'Inventory checked',
      );
    });
    await t.test('Socket.IO authenticated messaging and SSE', async () => {
      const socket = socketClient(base, {
        auth: { token },
        transports: ['websocket'],
        timeout: 2000,
        reconnection: false,
      });
      try {
        await new Promise<void>((resolve, reject) => {
          socket.once('connect', resolve);
          socket.once('connect_error', reject);
        });
        const message = new Promise<{ text: string }>((resolve) =>
          socket.once('message:new', resolve),
        );
        socket.emit('message:send', { text: 'Practice' });
        assert.equal((await message).text, 'Practice');
      } finally {
        socket.disconnect();
      }
      const controller = new AbortController();
      const stream = await fetch(base + '/events/catalog', { signal: controller.signal });
      const reader = stream.body!.getReader();
      try {
        assert.match(new TextDecoder().decode((await reader.read()).value), /connected/);
        await request('/products/' + productId, 'PATCH', { stock: 15 }, admin);
        assert.match(new TextDecoder().decode((await reader.read()).value), /catalog.changed/);
      } finally {
        controller.abort();
        await reader.cancel().catch(() => {});
      }
    });
    await t.test('Raw WebSocket catalog stream', async () => {
      const ws = new WebSocket(base.replace('http', 'ws') + '/ws/catalog');
      try {
        const connected = await new Promise<string>((resolve, reject) => {
          ws.once('message', (data) => resolve(data.toString()));
          ws.once('error', reject);
        });
        assert.equal(JSON.parse(connected).type, 'connected');
        const pong = new Promise<string>((resolve) =>
          ws.once('message', (data) => resolve(data.toString())),
        );
        ws.send('ping');
        assert.equal(JSON.parse(await pong).type, 'pong');
      } finally {
        ws.terminate();
      }
    });
    await t.test('OpenAPI, monitoring, versioned endpoint', async () => {
      const spec = await request('/openapi.json');
      assert.ok(spec.paths['/auth/jwt/login']);
      assert.ok(spec.paths['/payments/webhook']);
      assert.ok(spec.paths['/files']);
      assert.match(await request('/metrics'), /learning_http_requests_total/);
      assert.equal((await request('/v1/products')).version, 1);
      assert.equal((await request('/ready')).status, 'ready');
    });
  } finally {
    closeGateway();
    grpcServer.forceShutdown();
    for (const socket of raw.clients) socket.terminate();
    raw.close();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    db.close();
    await rm(folder, { recursive: true, force: true });
  }
});
