# minishop: a microservices learning demo

Three small backend services in three languages, four basic Angular apps (one per page), and an
nginx gateway in front of them all. Use it to see how requests, headers and security pass between
services, and how each language is built into a Docker image.

```
browser ──► gateway (nginx, port 80) ──► login-web, products-web, orders-web, trace-web   (Angular apps)
                                     ──► user-service, product-service, order-service     (APIs)
```

| Backend service | Language | Job | Port on your PC |
|---|---|---|---|
| user-service | Python, FastAPI | Login, signs JWT tokens | 8001 |
| product-service | Node.js, Express | Products and stock | 8002 |
| order-service | Java, Spring Boot | Orders. Calls product-service | 8003 |

| Page | Angular app (container) | Calls |
|---|---|---|
| http://localhost/login/ | `login-web` | user-service |
| http://localhost/products/ | `products-web` | product-service, and order-service to buy |
| http://localhost/orders/ | `orders-web` | order-service |
| http://localhost/trace/ | `trace-web` | order-service, which calls product-service, which calls user-service |

The **gateway** (`gateway/`) is the only door from your PC. Each **Angular app** (`frontend/<app>/`)
is a separate project with its own `index.html`, build and container, the same way each backend
service is. http://localhost/ opens the Products page.

The data lives in memory, so it resets when a container restarts.
How everything works, with pointers into the code: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

Each part has its own README. It lists the files before and after a build, explains each build
step, and gives the commands for development and for production:

| Part | README |
|---|---|
| user-service (Python) | [services/user-service/README.md](services/user-service/README.md) |
| product-service (Node.js) | [services/product-service/README.md](services/product-service/README.md) |
| order-service (Java) | [services/order-service/README.md](services/order-service/README.md) |
| login-web, products-web, orders-web, trace-web (Angular) | [frontend/login/README.md](frontend/login/README.md), [products](frontend/products/README.md), [orders](frontend/orders/README.md), [trace](frontend/trace/README.md) |
| gateway (nginx) | [gateway/README.md](gateway/README.md) |

## Run it

You need Docker Desktop running and Git Bash. In Git Bash, in this folder:

```bash
./deploy.sh up
```

The first run takes about 5 to 10 minutes: Maven downloads the Java libraries, and each Angular app
installs its own packages. Later runs reuse Docker's cache. Then open http://localhost and log in
with one of the demo accounts:

| Username | Password | Role |
|---|---|---|
| alice | alice123 | user |
| admin | admin123 | admin |

## deploy.sh commands

| Command | What it does |
|---|---|
| `./deploy.sh up` | Creates `.env` on the first run, builds every image one at a time, starts everything, waits until healthy |
| `./deploy.sh down` | Stops and removes the containers |
| `./deploy.sh build [service]` | Builds every image, or one |
| `./deploy.sh rebuild <service>` | Builds one image again and restarts only that container |
| `./deploy.sh status` | Lists the containers and their health |
| `./deploy.sh health` | Calls every health URL and page, directly and through the gateway |
| `./deploy.sh logs [service]` | Follows the logs. Ctrl+C stops following |
| `./deploy.sh trace <request-id>` | Shows one request's log lines from every container |
| `./deploy.sh urls` | Prints the URLs to open |

Service names: `user-service`, `product-service`, `order-service`, `login-web`, `products-web`,
`orders-web`, `trace-web`, `gateway`. For example, after changing the Products page:
`./deploy.sh rebuild products-web`.

## Try it

**In the browser** (http://localhost):
1. On the Products page, click "Log in". The Login page logs you in as alice and sends you back.
2. Click "Buy 1". order-service (Java) calls product-service (Node.js), and the stock goes down.
3. Buy the "Sticker pack": it has no stock, so you get 409 from product-service, passed on by order-service.
4. Add a product as alice (403). Later, log in as admin and add it (201).
5. Open the Orders page to see your order, then the Trace page and click "Run trace" to see
   the headers each service received.
6. On the Login page, see your token in its three parts and its decoded payload.
7. Copy an X-Request-ID from the "Calls this page made" table and run `./deploy.sh trace <id>`.

Open your browser's developer tools (F12), Network tab, and click between pages: each page loads
its own `index.html` and `main-....js`.

**With curl** (Git Bash):

```bash
# Log in as alice and keep the token in a shell variable
TOKEN=$(curl -s -X POST http://localhost/api/users/login \
  -H 'Content-Type: application/json' -d '{"username":"alice","password":"alice123"}' \
  | sed -E 's/.*"accessToken":"([^"]+)".*/\1/')

curl -s http://localhost/api/users/me -H "Authorization: Bearer $TOKEN"     # Python
curl -s http://localhost/api/products                                      # Node.js, no token needed
curl -s -X POST http://localhost/api/orders -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"productId":1,"quantity":1}'    # Java, which calls Node.js

# Send your own request ID through all three services, then find it in every log
curl -s http://localhost/api/orders/trace -H "Authorization: Bearer $TOKEN" -H 'X-Request-ID: my-test-1'
./deploy.sh trace my-test-1

# Response headers: 401, WWW-Authenticate and X-Request-ID
curl -i http://localhost/api/orders
```

**One container down:**

```bash
docker compose stop product-service     # orders now get 503, the trace shows stop 2 as unreachable
docker compose start product-service

docker compose stop products-web        # only the Products page is gone, the other pages still work
docker compose start products-web
```

**Swagger** for user-service: http://localhost:8001/api/users/docs. Run `/login`, copy the
`accessToken`, click Authorize and paste it, then run `/me`.

## Endpoints

| Service | Endpoint | Needs |
|---|---|---|
| user-service (Python) | `GET /api/users/health` | nothing |
| | `POST /api/users/login` | body `{"username": ..., "password": ...}` |
| | `GET /api/users/me`, `GET /api/users/trace` | token |
| product-service (Node.js) | `GET /api/products/health`, `GET /api/products`, `GET /api/products/{id}` | nothing |
| | `POST /api/products` | token with role admin |
| | `GET /api/products/trace` | token |
| | `POST /internal/products/{id}/reserve` | `X-Internal-Key`. Services only: the gateway blocks it |
| order-service (Java) | `GET /api/orders/health` | nothing |
| | `POST /api/orders`, `GET /api/orders`, `GET /api/orders/trace` | token |
| gateway (nginx) | `GET /health` | nothing |
| each Angular app | `GET /healthz` inside Docker | nothing |

Every API path works through the gateway (`http://localhost/api/...`) and directly on the
service's own port (for example `http://localhost:8003/api/orders/health`). The Angular apps have
no port on your PC: you reach them through the gateway.

## Folders

```
WEB/
├─ deploy.sh              build and run everything (Git Bash)
├─ compose.yaml           the eight containers: ports, settings, health checks
├─ .env.example           settings template. deploy.sh creates .env from it (never committed)
├─ gateway/               nginx in front of everything
│  ├─ nginx.conf          routing by path, headers, login rate limit, blocked /internal/
│  └─ Dockerfile
├─ frontend/              one folder per Angular app, nothing else (plus .vscode/)
│  ├─ login/              each app is a complete Angular project:
│  │  ├─ Dockerfile         ng build, then nginx serving the built files
│  │  ├─ nginx.conf         serves this app's files under /login/
│  │  ├─ angular.json, package.json, package-lock.json, tsconfig*.json
│  │  └─ src/               index.html, main.ts, styles.css, app/ (the page), app/shared/
│  ├─ products/
│  ├─ orders/
│  └─ trace/
├─ services/
│  ├─ user-service/       Python: app/main.py, app/security.py
│  ├─ product-service/    Node.js: src/server.js, src/middleware.js
│  └─ order-service/      Java: pom.xml, src/main/java/com/minishop/orders/
└─ docs/HOW-IT-WORKS.md   the concepts
```

## Leftovers from the earlier version

The first, MySQL-based version is no longer part of the project, but Docker still keeps its
database volume and image. Remove them when you no longer need them:

```bash
docker volume rm shop_mysql_data
docker image rm shop-user-api
```
