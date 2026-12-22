import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

type Operation = Record<string, unknown>;
const paths: Record<string, Record<string, Operation>> = {};
const root = fileURLToPath(new URL('../modules/', import.meta.url));
const string = { type: 'string' },
  integer = { type: 'integer' };
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
});
const array = (items: unknown) => ({ type: 'array', items });
const product = object(
  {
    name: string,
    price: integer,
    stock: integer,
    category_id: { type: 'integer', nullable: true },
  },
  ['name', 'price', 'stock'],
);
const item = object({ name: string, category: string, price: integer, stock: integer });
const login = object({ email: string, password: string, code: string }, ['email', 'password']);
const bodies: Record<string, unknown> = {
  'POST /auth/register': object({ name: string, email: string, password: string }),
  'POST /auth/login': login,
  'POST /auth/jwt/login': login,
  'POST /auth/cookie/login': login,
  'POST /auth/jwt/refresh': object({ refreshToken: string }),
  'POST /auth/verify': object({ token: string }),
  'POST /auth/reset-password': object({ token: string, password: string }),
  'POST /auth/forgot-password': object({ email: string }),
  'POST /auth/otp/request': object({ email: string }),
  'POST /auth/otp/verify': object({ challenge: string, code: string, mfaCode: string }, [
    'challenge',
    'code',
  ]),
  'POST /auth/magic/request': object({ email: string }),
  'POST /auth/magic/verify': object({ token: string, code: string }, ['token']),
  'POST /auth/mfa/setup': object({ password: string }),
  'POST /auth/mfa/enable': object({ password: string, code: string }),
  'POST /auth/mfa/disable': object({ password: string, code: string }),
  'POST /auth/oauth/mfa': object({ challenge: string, code: string }),
  'POST /auth/api-keys': object({ label: string }),
  'PATCH /me': object({ name: string }),
  'POST /categories': object({ name: string }),
  'POST /products': product,
  'PUT /products/:id': product,
  'PATCH /products/:id': { ...product, required: [] },
  'POST /products/bulk': array(product),
  'POST /orders': array(object({ product_id: integer, quantity: integer })),
  'POST /email/send': object({ subject: string, text: string }),
  'POST /email/send-template': object(
    { title: string, message: string, attachReport: { type: 'boolean' } },
    ['title', 'message'],
  ),
  'POST /databases/:database/items': item,
  'POST /databases/:database/items/bulk': array(item),
  'PUT /databases/:database/items/:id': item,
  'PATCH /databases/:database/items/:id': { ...item, required: [] },
  'POST /databases/:database/transfer': object({ from: string, to: string, quantity: integer }),
  'POST /payments/checkout': object({ orderId: integer }),
  'POST /messages/audit': object({ message: string }),
  'POST /graphql': object({ query: string, variables: { type: 'object' }, operationName: string }, [
    'query',
  ]),
  'POST /gateway/shipping/quote': object({
    weightGrams: integer,
    zone: { type: 'string', enum: ['local', 'national', 'international'] },
  }),
};
const publicAuth = new Set([
  '/auth/register',
  '/auth/login',
  '/auth/verify',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/jwt/login',
  '/auth/jwt/refresh',
  '/auth/cookie/login',
  '/auth/otp/request',
  '/auth/otp/verify',
  '/auth/magic/request',
  '/auth/magic/open',
  '/auth/magic/verify',
  '/auth/oauth/:provider/start',
  '/auth/oauth/:provider/callback',
  '/auth/oauth/mfa',
]);
function add(method: string, route: string, tag: string, source = '') {
  const upper = method.toUpperCase();
  const path = route.replace(/:(\w+)/g, '{$1}');
  const protectedPath =
    source.includes('authenticate') ||
    source.includes('authorize(') ||
    route === '/me' ||
    (route.startsWith('/auth/') && !publicAuth.has(route));
  const parameters = [...route.matchAll(/:(\w+)/g)].map((match) => ({
    name: match[1],
    in: 'path',
    required: true,
    schema:
      match[1] === 'database'
        ? { type: 'string', enum: ['postgres', 'mysql', 'mongodb'] }
        : match[1] === 'provider'
          ? { type: 'string', enum: ['google', 'github'] }
          : string,
  }));
  if (upper === 'GET' && (route === '/products' || route === '/databases/:database/items')) {
    for (const name of ['search', 'category', 'min', 'max', 'page', 'limit', 'sort', 'direction'])
      parameters.push({ name, in: 'query', required: false, schema: string });
  }
  const operation: Operation = {
    tags: [tag],
    summary: upper + ' ' + route,
    parameters,
    responses: {
      '200': { description: 'Success' },
      '201': { description: 'Created' },
      '202': { description: 'Accepted' },
      '204': { description: 'No content' },
      '400': { description: 'Invalid request' },
      '401': { description: 'Authentication required' },
      '403': { description: 'Access denied' },
      '404': { description: 'Not found' },
      '409': { description: 'Conflict' },
      '503': { description: 'Service unavailable' },
    },
  };
  if (protectedPath)
    operation.security =
      route === '/auth/basic/profile'
        ? [{ basicAuth: [] }]
        : [
            { bearerAuth: [] },
            { cookieAuth: [] },
            ...(upper === 'GET' && !route.startsWith('/auth/') ? [{ apiKey: [] }] : []),
          ];
  if (route === '/auth/cookie/login')
    parameters.push({
      name: 'X-CSRF-Protection',
      in: 'header',
      required: true,
      schema: { type: 'string', enum: ['1'] },
    });
  if (bodies[upper + ' ' + route])
    operation.requestBody = {
      required: true,
      content: { 'application/json': { schema: bodies[upper + ' ' + route] } },
    };
  if (upper === 'POST' && ['/files', '/csv/products/import'].includes(route))
    operation.requestBody = {
      required: true,
      content: {
        'multipart/form-data': { schema: object({ file: { type: 'string', format: 'binary' } }) },
      },
    };
  if (route === '/payments/webhook') {
    operation.requestBody = {
      required: true,
      content: { 'application/json': { schema: { type: 'object' } } },
    };
    parameters.push({ name: 'Stripe-Signature', in: 'header', required: true, schema: string });
  }
  (paths[path] ??= {})[method] = operation;
}
for (const folder of readdirSync(root, { withFileTypes: true }).filter((entry) =>
  entry.isDirectory(),
)) {
  const directory = join(root, folder.name);
  for (const file of readdirSync(directory).filter((name) => name.endsWith('.routes.ts'))) {
    const text = readFileSync(join(directory, file), 'utf8');
    for (const match of text.matchAll(
      /(?:router|webhookRouter)\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]\s*,\s*(authenticate|authorize\([^)]*\))?/g,
    ))
      add(match[1], match[2], folder.name, match[3] || '');
  }
}
add('get', '/health', 'system');
add('get', '/v1/products', 'versioning');
add('get', '/openapi.json', 'documentation');
export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Backend Learning Lab',
    version: '1.0.0',
    description:
      'Native database, authentication and distributed backend examples. See README for detailed flows.',
  },
  servers: [{ url: '/' }],
  paths,
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer' },
      basicAuth: { type: 'http', scheme: 'basic' },
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'learning_session' },
      apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
    },
  },
};
export const router = Router();
router.get('/openapi.json', (_req, res) => res.json(openapi));
router.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));
