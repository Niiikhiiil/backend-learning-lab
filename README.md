# TypeScript Backend Learning Lab

An Express + TypeScript backend with a SQLite store API and parallel MongoDB, PostgreSQL and MySQL inventory APIs. Requires Node 24+. SQL is written explicitly using prepared statements. Prices are integer cents.

## Run

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd run dev
```

Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) in .env and run npm.cmd run seed:admin before starting. Check types with npm.cmd run check. SQLite creates its database automatically. Email defaults to a JSON preview, including verification and reset tokens. Set SMTP variables in .env to use a real SMTP provider. The email test sends only to the signed-in user's address.

## API reference

All request bodies are JSON. Protected routes require Authorization: Bearer TOKEN. HEAD is automatically supported for GET endpoints. OPTIONS returns allowed HTTP methods.

| Method | Path                  | JSON body / query                                        | SQL or feature                                               |
| ------ | --------------------- | -------------------------------------------------------- | ------------------------------------------------------------ |
| GET    | /health               |                                                          | SELECT constant                                              |
| POST   | /auth/register        | name, email, password                                    | INSERT, password hashing, verification email                 |
| POST   | /auth/login           | email, password                                          | SELECT WHERE, INSERT session                                 |
| POST   | /auth/logout          | Bearer                                                   | DELETE session                                               |
| POST   | /auth/verify          | token                                                    | DELETE RETURNING, UPDATE, transaction                        |
| POST   | /auth/forgot-password | email                                                    | SELECT, INSERT token, reset email                            |
| POST   | /auth/reset-password  | token, password                                          | UPDATE, DELETE, transaction                                  |
| GET    | /me                   | Bearer                                                   | INNER JOIN, session expiry                                   |
| PATCH  | /me                   | name                                                     | UPDATE RETURNING                                             |
| GET    | /categories           |                                                          | SELECT ORDER BY                                              |
| POST   | /categories           | name                                                     | UPSERT                                                       |
| DELETE | /categories/:id       |                                                          | hard DELETE, SET NULL                                        |
| GET    | /products             | search, min, max, category, page, limit, sort, direction | LIKE, BETWEEN, LEFT JOIN, COUNT, LIMIT/OFFSET                |
| GET    | /products/:id         |                                                          | SELECT WHERE                                                 |
| POST   | /products             | name, price, stock, category_id                          | INSERT RETURNING                                             |
| POST   | /products/bulk        | array of products                                        | bulk INSERT in transaction                                   |
| PUT    | /products/:id         | name, price, stock, category_id                          | full UPDATE                                                  |
| PATCH  | /products/:id         | any product fields                                       | dynamic partial UPDATE                                       |
| DELETE | /products/:id         |                                                          | soft delete                                                  |
| POST   | /products/:id/restore |                                                          | UPDATE NULL                                                  |
| POST   | /orders               | array of {product_id, quantity}                          | transaction, conditional stock update, UPSERT, receipt email |
| GET    | /orders               | Bearer                                                   | SELECT filtered by user                                      |
| GET    | /orders/:id           | Bearer                                                   | INNER JOIN, ownership                                        |
| GET    | /reports/categories   |                                                          | GROUP BY, HAVING, COUNT, AVG, MIN, MAX, SUM                  |
| GET    | /reports/sales        |                                                          | VIEW, CTE, DENSE_RANK window function                        |
| GET    | /reports/unsold       |                                                          | correlated subquery, NOT EXISTS                              |
| GET    | /reports/catalog      |                                                          | UNION ALL                                                    |
| GET    | /reports/price-levels |                                                          | DISTINCT, CASE                                               |
| GET    | /reports/query-plan   |                                                          | EXPLAIN QUERY PLAN                                           |
| POST   | /email/send           | subject, text                                            | SMTP or JSON preview                                         |

## Practice workflow (PowerShell)

```powershell
$base = 'http://localhost:3000'
$register = Invoke-RestMethod "$base/auth/register" -Method Post -ContentType application/json -Body '{"name":"Student","email":"student@example.com","password":"practice123"}'
$login = Invoke-RestMethod "$base/auth/login" -Method Post -ContentType application/json -Body '{"email":"admin@example.com","password":"replace-with-admin-password"}'
$headers = @{ Authorization = "Bearer $($login.token)" }
$category = Invoke-RestMethod "$base/categories" -Method Post -Headers $headers -ContentType application/json -Body '{"name":"Books"}'
$product = Invoke-RestMethod "$base/products" -Method Post -Headers $headers -ContentType application/json -Body (@{name='SQL guide';price=1200;stock=10;category_id=$category.id} | ConvertTo-Json)
Invoke-RestMethod "$base/products?search=SQL&sort=price&direction=ASC"
Invoke-RestMethod "$base/orders" -Method Post -Headers $headers -ContentType application/json -Body "[{`"product_id`":$($product.id),`"quantity`":2}]"
Invoke-RestMethod "$base/reports/sales"
```

## Folder structure

```text
src/
  server.ts                     # Starts the HTTP server
  app.ts                        # JSON parser, routes, error middleware
  config/seed-admin.ts           # Explicit administrator provisioning
  database/
    sqlite.ts                    # Store schema, constraints, transactions
    postgres.ts                  # PostgreSQL pool and native SQL
    mysql.ts                     # MySQL pool and native SQL
    mongodb.ts                   # MongoDB client and native document queries
  middleware/
    auth.middleware.ts           # Authenticate session and authorize roles
    error.middleware.ts          # Central HTTP error responses
  routes/index.ts                # Feature router registration
  schemas/common.schemas.ts       # Shared Zod validation
  utils/                        # HTTP errors, async wrapper, password hashing
  modules/
    auth/                       # Login, registration, verification, tokens
    users/                      # Account profile
    categories/                 # Category management
    products/                   # Catalog CRUD
    orders/                     # Order and transactional stock management
    reports/                    # SQL analytics
    email/                      # Email routes, controller and transport service
    database-lab/               # Parallel DB routes, controller, schema, service
```

Each feature has a routes file that maps HTTP methods and URLs to controllers. Controllers validate requests and call database operations. The database lab uses a typed repository contract and a connection service. Authentication uses hashed opaque session tokens stored in SQLite. Registration always creates a regular user; the seed command creates administrators. Catalog writes and database lab mutations require the admin role. Order reads are restricted to their owner.

## MongoDB, PostgreSQL and MySQL setup

Use existing local databases or run the optional compose stack with Docker installed:

```powershell
docker compose up -d
```

Uncomment POSTGRES_URL, MYSQL_URL and MONGO_URL in .env. The compose configuration uses local learning credentials. MongoDB runs as a single-member replica set for transaction support. Wait until the databases are ready. Start the server, then request the health endpoints below; schema tables and indexes are initialized on the first request.

Each database keeps its own independent inventory data. The original store routes, users and sessions continue to use SQLite.

Use one of postgres, mysql or mongodb for :database in the routes below. All three implement the same API with their native driver.

| Method | URL suffix after /databases/:database | Body / query                                             |
| ------ | ------------------------------------- | -------------------------------------------------------- |
| GET    | /health                               | connection/schema readiness                              |
| GET    | /items                                | search, category, min, max, page, limit, sort, direction |
| GET    | /items/:id                            | UUID                                                     |
| POST   | /items                                | name, category, price, stock                             |
| POST   | /items/bulk                           | array of items                                           |
| PUT    | /items/:id                            | all four fields                                          |
| PATCH  | /items/:id                            | any item fields                                          |
| DELETE | /items/:id                            | UUID                                                     |
| GET    | /reports/categories                   | grouped count, avg, sum, min, max                        |
| POST   | /transfer                             | from, to, quantity (atomic stock transfer)               |

Example with an admin token from the earlier login:

```powershell
foreach ($database in @('postgres','mysql','mongodb')) {
  $url = "$base/databases/$database"
  Invoke-RestMethod "$url/health"
  $one = Invoke-RestMethod "$url/items" -Method Post -Headers $headers -ContentType application/json -Body '{"name":"Notebook","category":"Stationery","price":500,"stock":20}'
  $two = Invoke-RestMethod "$url/items" -Method Post -Headers $headers -ContentType application/json -Body '{"name":"Pen","category":"Stationery","price":100,"stock":5}'
  $from = if ($database -eq 'mongodb') { $one._id } else { $one.id }
  $to = if ($database -eq 'mongodb') { $two._id } else { $two.id }
  Invoke-RestMethod "$url/transfer" -Method Post -Headers $headers -ContentType application/json -Body (@{from=$from;to=$to;quantity=2} | ConvertTo-Json)
  Invoke-RestMethod "$url/items?category=Stationery&sort=price&direction=asc"
  Invoke-RestMethod "$url/reports/categories"
  Invoke-RestMethod "$url/items/$from" -Method Patch -Headers $headers -ContentType application/json -Body '{"price":550}'
  Invoke-RestMethod "$url/items/$to" -Method Delete -Headers $headers
}
```

### Query comparison

| Operation      | PostgreSQL                         | MySQL                                         | MongoDB                        |
| -------------- | ---------------------------------- | --------------------------------------------- | ------------------------------ |
| Insert         | INSERT RETURNING, $1 parameters    | INSERT, ? parameters                          | insertOne                      |
| List           | SELECT, ILIKE, LIMIT OFFSET        | SELECT, LIKE, LIMIT OFFSET                    | find, regex, sort, skip, limit |
| Single item    | SELECT WHERE                       | SELECT WHERE                                  | findOne                        |
| Full update    | UPDATE RETURNING                   | UPDATE then SELECT                            | findOneAndReplace              |
| Partial update | Dynamic validated UPDATE           | Dynamic validated UPDATE                      | $set                           |
| Delete         | DELETE                             | DELETE                                        | deleteOne                      |
| Bulk           | Transactional inserts              | Transactional inserts                         | insertMany in transaction      |
| Reports        | GROUP BY, HAVING, window function  | GROUP BY, HAVING, window function             | $group, $project, $sort        |
| Atomic stock   | BEGIN, FOR UPDATE, COMMIT/ROLLBACK | beginTransaction, FOR UPDATE, commit/rollback | withTransaction, $inc, $gte    |

This is a local learning backend. SMTP is optional. Database URLs may remain unset while learning SQLite; external routes then return HTTP 503. Real deployment requires secure credentials, rate limiting and appropriate access controls.

## Advanced authentication lab

The existing /auth/login creates an opaque bearer session in SQLite. All ordinary protected API routes accept opaque bearer tokens, signed JWT access tokens, or the session cookie. Read-only API keys also work on ordinary GET/HEAD routes. Basic authentication has its own profile endpoint.

Set AUTH_SECRET in .env to a persistent random value of at least 32 characters. It is used for JWT signing, OTP HMACs and encryption of authenticator secrets. Without it, an ephemeral key is used and MFA enrollment is disabled. Use COOKIE_SECURE=true with HTTPS. Email previews contain authentication secrets for local learning, so use a configured SMTP transport for real users. The local rate limiter allows 30 auth requests per minute per IP.

| Method | Path                           | JSON or authentication                                               |
| ------ | ------------------------------ | -------------------------------------------------------------------- |
| POST   | /auth/jwt/login                | email, password, optional code                                       |
| POST   | /auth/jwt/refresh              | refreshToken                                                         |
| POST   | /auth/cookie/login             | email, password, optional code; X-CSRF-Protection: 1                 |
| POST   | /auth/logout                   | bearer or cookie; revokes corresponding session                      |
| GET    | /auth/basic/profile            | Authorization: Basic base64(email:password); X-MFA-Code when enabled |
| POST   | /auth/otp/request              | email (verified account)                                             |
| POST   | /auth/otp/verify               | challenge UUID, six-digit code, optional mfaCode                     |
| POST   | /auth/magic/request            | email (verified account)                                             |
| GET    | /auth/magic/open               | open link received by email                                          |
| POST   | /auth/magic/verify             | token, optional authenticator code                                   |
| POST   | /auth/mfa/setup                | password, authenticated                                              |
| POST   | /auth/mfa/enable               | password, code, authenticated                                        |
| POST   | /auth/mfa/disable              | password, code, authenticated                                        |
| POST   | /auth/api-keys                 | label, authenticated                                                 |
| GET    | /auth/api-keys                 | authenticated                                                        |
| DELETE | /auth/api-keys/:id             | authenticated                                                        |
| GET    | /auth/oauth/google/start       | browser                                                              |
| GET    | /auth/oauth/github/start       | browser                                                              |
| GET    | /auth/oauth/:provider/callback | provider redirects with code/state                                   |
| POST   | /auth/oauth/mfa                | challenge, code                                                      |

### JWT and refresh tokens

```powershell
$login = Invoke-RestMethod "$base/auth/jwt/login" -Method Post -ContentType application/json -Body '{"email":"student@example.com","password":"practice123"}'
$jwtHeaders = @{ Authorization = "Bearer $($login.accessToken)" }
Invoke-RestMethod "$base/me" -Headers $jwtHeaders
$newPair = Invoke-RestMethod "$base/auth/jwt/refresh" -Method Post -ContentType application/json -Body (@{refreshToken=$login.refreshToken} | ConvertTo-Json)
```

Access tokens expire in 15 minutes. Refresh sessions expire in seven days. Each refresh replaces the refresh token; reuse of an old token removes the entire session family, including outstanding access tokens. Logout and password reset revoke credentials.

### Cookie authentication

```powershell
Invoke-RestMethod "$base/auth/cookie/login" -Method Post -ContentType application/json -Headers @{'X-CSRF-Protection'='1'} -Body '{"email":"student@example.com","password":"practice123"}' -SessionVariable cookieSession
Invoke-RestMethod "$base/me" -WebSession $cookieSession
Invoke-RestMethod "$base/auth/logout" -Method Post -WebSession $cookieSession -Headers @{'X-CSRF-Protection'='1'}
```

The cookie is HTTP-only and SameSite=Lax. State-changing cookie requests require the custom header, so cross-origin HTML form submissions cannot perform them. Keep cross-origin credentialed requests restricted to trusted origins.

### OTP and magic links

First register and verify your email via /auth/verify. With local email previews, parse the JSON preview to read the OTP challenge and code or the magic token. With real SMTP, the same information arrives by email.

OTP expires after five minutes and is consumed on success. Five invalid attempts invalidate the challenge. Magic tokens expire after one hour and are single-use; the browser page requires an explicit button press before consuming the token.

### Authenticator app (TOTP)

1. Sign in, then POST /auth/mfa/setup with your password.
2. Enter the returned Base32 secret in a TOTP authenticator app, using six digits and a 30-second period.
3. POST /auth/mfa/enable with your password and current six-digit code.
4. Sign in again with email, password and an unused authenticator code. JWT, cookie, OTP, magic and OAuth flows enforce MFA too.
5. To disable MFA, POST /auth/mfa/disable with your password and an unused code.

Enrollment and disable revoke existing sessions and API keys. Codes cannot be reused. This example has no self-service MFA recovery codes, so keep access to your authenticator.

### API keys and Basic authentication

```powershell
$key = Invoke-RestMethod "$base/auth/api-keys" -Method Post -Headers $headers -ContentType application/json -Body '{"label":"CLI practice"}'
Invoke-RestMethod "$base/me" -Headers @{'X-API-Key'=$key.key}
Invoke-RestMethod "$base/auth/api-keys/$($key.id)" -Method Delete -Headers $headers

$basic = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes('student@example.com:practice123'))
Invoke-RestMethod "$base/auth/basic/profile" -Headers @{Authorization="Basic $basic"}
```

API keys are hashed in the database, returned only at creation and expire after 30 days. They have read-only scope and cannot manage authentication settings. Basic credentials are sent with each request and should be used over HTTPS.

### Google and GitHub OAuth

Create an OAuth web application in each provider's developer console. Configure callback URLs:

- Google: http://localhost:3000/auth/oauth/google/callback
- GitHub: http://localhost:3000/auth/oauth/github/callback

Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and PUBLIC_BASE_URL in .env. Open the corresponding /start endpoint in your browser. The code exchange happens on the server; the provider access token is used to obtain a verified identity. State, browser binding and PKCE are included. Successful sign-in creates a cookie session, or returns an MFA challenge for an enrolled account. Visit /me in the same browser.

To keep accounts safe, the example refuses automatic linking to an existing account with the same email. OAuth users are identified by provider and immutable subject.

### Where to study the code

- src/modules/auth/advanced.routes.ts: all new endpoint mappings.
- src/modules/auth/advanced.controller.ts: OTP, magic links, MFA, Basic and API key endpoints.
- src/modules/auth/advanced.service.ts: JWTs, rotation, session issuance and TOTP.
- src/modules/auth/oauth.controller.ts: authorization code flow.
- src/database/auth-schema.ts: tables for refresh tokens, API keys, MFA, OTP and OAuth.
- src/middleware/auth.middleware.ts: shared credential validation and authorization.
- src/modules/auth/auth.controller.ts: original login, email verification and password recovery.

References: [OWASP OAuth2](https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html), [OWASP MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html), [OWASP sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

# Advanced backend learning modules

The new modules build on the existing store and auth APIs. All prices and payment amounts are integer USD cents. Start with the local API, then configure external services one at a time.

## Quick start

```powershell
npm.cmd install
Copy-Item .env.example .env
# Set ADMIN_PASSWORD and AUTH_SECRET in .env.
npm.cmd run seed:admin
npm.cmd run migrate
npm.cmd run dev
```

Open http://localhost:3000/docs for interactive Swagger/OpenAPI documentation. The JSON specification is at /openapi.json. Get an administrator bearer token from /auth/login, click Swagger's Authorize button and paste the token.

```powershell
npm.cmd run check
npm.cmd test
```

The tests start a temporary database, HTTP API and real local gRPC server, and exercise REST, authentication, rollback, caching, files, payment simulation, GraphQL, jobs, messaging, Socket.IO and SSE.

## Advanced folder map

| File / folder                                     | Concept                                                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| src/modules/cache/cache.routes.ts                 | Redis and local TTL cache, cache-aside, invalidation                       |
| src/modules/realtime/realtime.routes.ts           | Socket.IO handshake, rooms, events, SSE                                    |
| src/modules/graphql/graphql.routes.ts             | GraphQL schema, queries, mutations, relations, limits                      |
| src/proto/shipping.proto                          | Protocol Buffers and RPC contract                                          |
| src/services/shipping.ts                          | Shipping business logic and shared gRPC types                              |
| src/services/shipping-server.ts                   | Independent shipping microservice process                                  |
| src/modules/gateway/gateway.routes.ts             | HTTP gateway calling gRPC with a deadline                                  |
| src/modules/files/files.routes.ts                 | Multer, file metadata, local/S3 object storage, CSV                        |
| src/modules/jobs/jobs.routes.ts                   | BullMQ producer/worker, retries, local job fallback, status                |
| src/services/worker.ts                            | Independent BullMQ worker process                                          |
| src/modules/jobs/cron.service.ts                  | Scheduled cleanup of expired credentials                                   |
| src/modules/messaging/messaging.routes.ts         | RabbitMQ durable queue, confirms, consumer acknowledgements, deduplication |
| src/services/consumer.ts                          | Independent RabbitMQ consumer process                                      |
| src/modules/payments/payments.routes.ts           | Order checkout, payment state, mock payments, Stripe webhooks and refunds  |
| src/modules/email/template.controller.ts          | Escaped HTML email and file attachment                                     |
| src/database/advanced-schema.ts                   | File, payment, webhook and job persistence                                 |
| src/database/migrations.ts                        | Versioned, transactional, repeatable schema upgrades                       |
| src/modules/observability/observability.routes.ts | Pino structured request logs, request IDs, Prometheus metrics              |
| src/routes/docs.routes.ts                         | OpenAPI endpoint specification and Swagger                                 |
| src/routes/version.routes.ts                      | Versioned REST endpoint                                                    |
| src/app.ts                                        | Helmet headers, CORS, rate limits, JSON parsing, raw webhook parsing       |
| tests/                                            | Unit, integration and end-to-end tests                                     |
| Dockerfile, compose.yaml                          | Container build and local orchestration                                    |
| deploy/                                           | Nginx reverse proxy and Prometheus scrape config                           |
| .github/workflows/ci.yml                          | Automated type-check, tests and Docker build                               |

## Advanced API reference

All authenticated examples reuse the Bearer token from the earlier login. Use an admin account for administrative routes.

| Method | Path                        | Access           | Body / purpose                  |
| ------ | --------------------------- | ---------------- | ------------------------------- |
| GET    | /cache/products             | Public           | Cached inventory summary        |
| DELETE | /cache/products             | Admin            | Explicit cache invalidation     |
| GET    | /events/catalog             | Public           | SSE catalog change stream       |
| GET    | /realtime/profile           | Signed in        | Realtime session profile        |
| POST   | /graphql                    | Query-dependent  | query, variables, operationName |
| POST   | /gateway/shipping/quote     | Public           | weightGrams, zone               |
| POST   | /files                      | Signed in        | multipart field file            |
| GET    | /files                      | Signed in        | Own uploads                     |
| GET    | /files/:id                  | Owner            | Download                        |
| DELETE | /files/:id                  | Owner            | Delete stored object            |
| POST   | /csv/products/import        | Admin            | multipart CSV file              |
| GET    | /csv/products/export        | Admin            | Download CSV                    |
| POST   | /jobs/report                | Signed in        | Enqueue inventory report        |
| GET    | /jobs/:id                   | Owner            | Get job state and result        |
| POST   | /messages/audit             | Admin            | message                         |
| GET    | /messages/audit             | Admin            | Recent processed events         |
| POST   | /payments/checkout          | Signed in        | orderId                         |
| GET    | /payments/:id               | Owner            | Payment state                   |
| GET    | /payments/return            | Public           | Checkout return page            |
| POST   | /payments/:id/mock-complete | Owner            | Confirm mock payment            |
| POST   | /payments/:id/refund        | Admin            | Full refund                     |
| POST   | /payments/webhook           | Stripe signature | Raw Stripe event                |
| POST   | /email/send-template        | Signed in        | title, message, attachReport    |
| GET    | /v1/products                | Public           | Versioned REST example          |
| GET    | /ready                      | Public           | Process readiness               |
| GET    | /metrics                    | Public           | Prometheus metrics              |
| GET    | /docs                       | Public           | Interactive Swagger UI          |
| GET    | /openapi.json               | Public           | OpenAPI JSON                    |

## Redis caching

```powershell
Invoke-RestMethod "$base/cache/products" # Database on first request
Invoke-RestMethod "$base/cache/products" # Memory or Redis on subsequent request
Invoke-RestMethod "$base/cache/products" -Method Delete -Headers $headers
```

Set REDIS_URL to use Redis with 30-second TTL; without Redis, the API uses memory for this cache. Catalog mutations invalidate it and emit catalog events. In a distributed environment, cached results can be briefly stale around concurrent writes. See src/modules/cache/cache.routes.ts for cache-aside GET/SET/DEL.

## Socket.IO and Server-Sent Events

Open an SSE stream in a separate terminal:

```powershell
curl.exe -N http://localhost:3000/events/catalog
```

Create or update a product to receive catalog.changed events. SSE demonstrates one-way HTTP streaming and heartbeats.

Socket.IO uses the normal API port. Paste this into a Node script (or adapt it for a frontend), replacing the token with a valid session or JWT:

```typescript
import { io } from 'socket.io-client';
const socket = io('http://localhost:3000', {
  auth: { token: 'your-token' },
  transports: ['websocket'],
});
socket.on('connect', () => {
  socket.emit('message:send', { text: 'Hello realtime' }, console.log);
});
socket.on('message:new', console.log);
socket.on('connect_error', console.error);
```

This example sends messages to the authenticated user's room, and validates the session again before accepting messages. Socket.IO uses WebSocket transport with its own event protocol, rather than raw WebSocket messages.

## GraphQL and gRPC

```powershell
Invoke-RestMethod "$base/graphql" -Method Post -ContentType application/json -Body '{"query":"{ products(limit: 5) { id name price category { name } } }"}'
Invoke-RestMethod "$base/graphql" -Method Post -Headers $headers -ContentType application/json -Body '{"query":"mutation { createProduct(input: { name: \"Notebook\", price: 500, stock: 15 }) { id name } }"}'
```

The GraphQL schema supports nested product/category relationships, variable input, current user queries and an admin mutation. Query depth and selection count are limited.

Start the independent shipping service in another terminal:

```powershell
npm.cmd run shipping
```

Then call the HTTP gateway:

```powershell
Invoke-RestMethod "$base/gateway/shipping/quote" -Method Post -ContentType application/json -Body '{"weightGrams":750,"zone":"national"}'
```

The gateway validates the request and makes a Protocol Buffers RPC to the shipping service. The sample supports local, national and international zones. No shipping vendor credentials are required. A three-second deadline limits failed RPC calls.

## File uploads and AWS S3

In local mode, uploads use the uploads directory. An SQLite record stores file ownership, storage backend, size and filename. Configure S3_BUCKET and AWS_REGION to use a private S3 bucket with the SDK's credential provider chain. The API accepts one attachment up to 5 MB; downloads are sent as attachments.

```powershell
curl.exe -X POST "$base/files" -H "Authorization: Bearer $($login.token)" -F "file=@README.md"
Invoke-RestMethod "$base/files" -Headers $headers
```

Replace FILE_ID with the returned id:

```powershell
Invoke-WebRequest "$base/files/FILE_ID" -Headers $headers -OutFile downloaded.txt
Invoke-RestMethod "$base/files/FILE_ID" -Method Delete -Headers $headers
```

CSV import requires admin authorization, checks every row and inserts all rows in one transaction. Example CSV:

```csv
name,price,stock
Notebook,500,20
Pen,100,15
```

Save it as products.csv and run:

```powershell
curl.exe -X POST "$base/csv/products/import" -H "Authorization: Bearer $($login.token)" -F "file=@products.csv"
Invoke-WebRequest "$base/csv/products/export" -Headers $headers -OutFile catalog.csv
```

## Email templates and attachments

```powershell
Invoke-RestMethod "$base/email/send-template" -Method Post -Headers $headers -ContentType application/json -Body '{"title":"Learning report","message":"Your report is ready","attachReport":true}'
```

Dynamic HTML is escaped and the optional attachment is generated server-side. Local JSON email previews show the rendered message. Configure SMTP for real delivery to the signed-in user's address.

## Background jobs, scheduled cleanup and RabbitMQ

Without REDIS_URL the API queues reports in SQLite and processes them locally. With Redis configured, start a dedicated worker in a separate terminal:

```powershell
npm.cmd run worker
```

```powershell
$job = Invoke-RestMethod "$base/jobs/report" -Method Post -Headers $headers
Invoke-RestMethod "$base/jobs/$($job.id)" -Headers $headers
```

The BullMQ example uses three attempts with exponential backoff, worker concurrency of two, and job status/result storage. The API also runs a five-minute cron job that removes expired sessions, refresh families, tokens, OTP challenges and OAuth state.

Set AMQP_URL to the RabbitMQ connection and start the audit consumer:

```powershell
npm.cmd run consumer
Invoke-RestMethod "$base/messages/audit" -Method Post -Headers $headers -ContentType application/json -Body '{"message":"Inventory checked"}'
Invoke-RestMethod "$base/messages/audit" -Headers $headers
```

The publisher waits for broker confirms, the consumer acknowledges after the database write, and the primary key deduplicates re-deliveries. Unconfigured RabbitMQ uses the same SQLite event storage directly. This is an event-driven example with a separate consumer process.

## Stripe payments and webhooks

Payments default to an explicitly labeled mock provider, so you can practice without transferring money. Create a normal order first, then use its order id.

```powershell
$payment = Invoke-RestMethod "$base/payments/checkout" -Method Post -Headers $headers -ContentType application/json -Body (@{orderId=1} | ConvertTo-Json)
# Mock provider only:
Invoke-RestMethod "$base/payments/$($payment.id)/mock-complete" -Method Post -Headers $headers
Invoke-RestMethod "$base/payments/$($payment.id)" -Headers $headers
# Administrator:
Invoke-RestMethod "$base/payments/$($payment.id)/refund" -Method Post -Headers $headers
```

For Stripe test mode, set STRIPE_SECRET_KEY to a test key and STRIPE_WEBHOOK_SECRET to the signing secret for /payments/webhook. Use the Stripe CLI or dashboard to forward checkout.session.completed, checkout.session.async_payment_succeeded, refund.created and refund.updated events to the webhook. Open the checkout_url returned by checkout creation, complete a test payment, and retrieve payment status.

Amounts are calculated from the stored order. The Stripe checkout and refund use stable idempotency keys. Signed webhooks are parsed from their raw request body, event IDs are persisted for replay deduplication, and the order status is updated in a transaction. Refunds represent payment state only; inventory returns are a separate business workflow. Live Stripe keys are rejected by this learning example.

## API versioning, security, logging and monitoring

- /v1/products demonstrates an explicit API version prefix.
- HTTP headers use Helmet; CORS_ORIGINS is an explicit comma-separated allowlist.
- The global and auth-specific rate limiters provide basic IP-based throttling.
- Zod validates request input, parameterized SQL protects values, and dynamic sort/field names are allowlisted.
- JSON logs contain request IDs, method, path and response status. Credentials, cookies and query strings are excluded from request logs.
- /health checks SQLite, /ready exposes process readiness, and /metrics exposes HTTP counters, latency histograms and process metrics.
- External services should use their own readiness checks. The API can run when optional integrations are unconfigured.

## Docker, CI and deployment

For infrastructure only:

```powershell
docker compose up -d
```

This launches PostgreSQL, MySQL, MongoDB, Redis and RabbitMQ locally. Set the corresponding URLs in .env and run the API, worker, consumer and shipping service in separate terminals as needed.

For the complete local container stack:

```powershell
docker compose --profile app up -d --build
docker compose --profile app exec api node src/config/seed-admin.ts
```

Set ADMIN_EMAIL, ADMIN_PASSWORD and AUTH_SECRET in .env before running Compose. The container API mounts persistent SQLite and uploads storage; the worker and consumer share the database volume for this learning stack. Access the backend and Swagger via http://localhost:8080, RabbitMQ management at http://localhost:15672, and Prometheus at http://localhost:9090. Nginx forwards HTTP, WebSocket upgrades and SSE. Services bind to localhost on the host.

The GitHub Actions workflow installs locked dependencies, type-checks, runs automated tests and builds the Docker image. This provides local/CI deployment configuration; it does not provision a production cloud environment. For actual internet-facing deployment, configure TLS termination, secure secrets, trusted proxies, shared rate-limit state and private metrics access.

## Learning module coverage

- Core: TypeScript, Node, Express, request lifecycle, modular routing, controllers, validation, error middleware, REST, CRUD, pagination and SQL queries.
- Databases: SQLite, MongoDB, PostgreSQL, MySQL, indexes, constraints, joins, aggregation, transactions, migrations.
- Authentication: opaque sessions, JWT/refresh, cookies, OAuth, OTP, magic link, MFA, keys, Basic auth, password recovery and RBAC.
- Advanced: caching, realtime transports, GraphQL, gRPC, files, CSV, background queues, cron, event messages, payments, webhooks, email templates and attachments.
- Operations: API contracts, logging, metrics, health endpoints, automated testing, Docker, reverse proxy and CI.

Local automated tests exercise the core and local-mode advanced functionality. Real provider testing needs the corresponding external service: MongoDB, PostgreSQL, MySQL, Redis/BullMQ, RabbitMQ, AWS S3, Stripe test mode, SMTP and Google/GitHub OAuth. Docker is optional for the local tests.

References: [Stripe Checkout](https://docs.stripe.com/payments/existing-customers?platform=web&ui=stripe-hosted), [AWS S3 JavaScript examples](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/javascript_s3_code_examples.html), [BullMQ quick start](https://docs.bullmq.io/quick-start).

### Raw WebSocket protocol

The public catalog feed also has a native WebSocket endpoint at ws://localhost:3000/ws/catalog, independent of Socket.IO. It sends catalog-change messages and responds to the text message ping with a JSON pong. In a browser console:

```javascript
const ws = new WebSocket('ws://localhost:3000/ws/catalog');
ws.onopen = () => ws.send('ping');
ws.onmessage = (event) => console.log(JSON.parse(event.data));
```

Compare this protocol with Socket.IO's authenticated rooms and SSE's one-way HTTP stream.

## Code formatting

The repository uses Prettier and EditorConfig for consistent TypeScript, JSON, YAML and Markdown formatting.

```powershell
npm.cmd run format
npm.cmd run format:check
npm.cmd run check
npm.cmd test
```

The CI workflow checks formatting, type safety and automated tests before building the Docker image.
