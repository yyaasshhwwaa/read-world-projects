// product-service (Node.js, Express).
//
// Endpoints:
//   GET  /api/products/health               liveness check, no login needed
//   GET  /api/products                      list products (public)
//   GET  /api/products/:id                  one product (public)
//   POST /api/products                      add a product (needs a token with role "admin")
//   GET  /api/products/trace                headers received, then calls user-service (needs a token)
//   POST /internal/products/:id/reserve     take stock. Only for order-service (needs X-Internal-Key)
import express from 'express';
import { masked, requestId, requireInternalKey, requireRole, requireUser } from './middleware.js';

const SERVICE = 'product-service';
const PORT = 3000;
// Inside Docker, services reach each other by their compose service name.
const USER_SERVICE_URL = process.env.USER_SERVICE_URL ?? 'http://user-service:8000';

// DEMO ONLY: products kept in memory. They reset when the container restarts.
const products = [
  { id: 1, name: 'Coffee mug', price: 8.5, stock: 10 },
  { id: 2, name: 'T-shirt', price: 15, stock: 5 },
  { id: 3, name: 'Notebook', price: 4.25, stock: 20 },
  { id: 4, name: 'Sticker pack', price: 2.99, stock: 0 },
];
let nextId = 5;

const findProduct = (id) => products.find((p) => p.id === Number(id));

const app = express();
app.disable('x-powered-by'); // don't announce "Express" in every response
app.use(express.json({ limit: '10kb' })); // read JSON bodies, refuse huge ones
app.use(requestId);

app.get('/api/products/health', (req, res) => res.json({ status: 'ok', service: SERVICE }));

app.get('/api/products', (req, res) => res.json(products));

// Declared before '/api/products/:id', otherwise "trace" would be read as a product id.
app.get('/api/products/trace', requireUser, async (req, res) => {
  const hop = {
    service: SERVICE,
    runtime: `Node.js ${process.version} / Express`,
    requestId: req.requestId,
    caller: { username: req.user.sub, role: req.user.role },
    headersReceived: Object.fromEntries(Object.entries(req.headers).map(([name, value]) => [name, masked(name, value)])),
    downstream: null,
  };

  // Call the next service. Forward the user's token and the request ID, so user-service
  // can check who the user is and logs the same request ID.
  try {
    const response = await fetch(`${USER_SERVICE_URL}/api/users/trace`, {
      headers: { Authorization: req.get('authorization'), 'X-Request-ID': req.requestId },
      // Never wait forever for another service. 2 seconds is shorter than order-service's
      // 5 second wait for us, so we can still answer "user-service unreachable" in time.
      signal: AbortSignal.timeout(2000),
    });
    hop.downstream = response.ok
      ? await response.json()
      : { service: 'user-service', error: `answered HTTP ${response.status}` };
  } catch (err) {
    hop.downstream = { service: 'user-service', error: `unreachable (${err.cause?.code ?? err.name})` };
  }
  res.json(hop);
});

app.get('/api/products/:id', (req, res) => {
  const product = findProduct(req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  res.json(product);
});

app.post('/api/products', requireUser, requireRole('admin'), (req, res) => {
  const { name, price, stock } = req.body ?? {};
  // Never trust what the client sends: check every field.
  const valid = typeof name === 'string' && name.trim() !== '' && name.length <= 100
    && typeof price === 'number' && price > 0
    && Number.isInteger(stock) && stock >= 0;
  if (!valid) {
    return res.status(400).json({ error: 'Send {"name": text, "price": number above 0, "stock": whole number 0 or more}' });
  }
  const product = { id: nextId++, name: name.trim(), price, stock };
  products.push(product);
  res.status(201).json(product);
});

app.post('/internal/products/:id/reserve', requireInternalKey, (req, res) => {
  const product = findProduct(req.params.id);
  const quantity = req.body?.quantity;
  if (!product) return res.status(404).json({ error: 'Product not found' });
  if (!Number.isInteger(quantity) || quantity < 1) {
    return res.status(400).json({ error: 'quantity must be a whole number, 1 or more' });
  }
  if (product.stock < quantity) {
    return res.status(409).json({ error: `Only ${product.stock} left of '${product.name}'` });
  }
  product.stock -= quantity;
  res.json({ productId: product.id, name: product.name, price: product.price, remainingStock: product.stock });
});

// Unknown paths and errors: answer with JSON instead of Express's default HTML page.
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  const status = err.status ?? 500; // for example 400 when the JSON body can't be parsed
  if (status >= 500) console.error(`request_id=${req.requestId}`, err);
  res.status(status).json({ error: status >= 500 ? 'Internal error' : err.message });
});

const server = app.listen(PORT, () => console.log(`${SERVICE} listening on port ${PORT}`));

// "docker compose down" sends SIGTERM. Node ignores it when it runs as the container's first
// process, so handle it: finish the open requests, then exit.
process.on('SIGTERM', () => server.close(() => process.exit(0)));
