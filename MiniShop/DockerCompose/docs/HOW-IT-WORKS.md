# How minishop works

Each section explains one idea and points to the code that does it.
Run the commands in Git Bash, in the project folder, after `./deploy.sh up`.

## 1. The containers

```
browser
  │  http://localhost/...
  ▼
gateway (nginx, port 80) ── /login/       → login-web       ┐
                         ── /products/    → products-web    │ Angular apps
                         ── /orders/      → orders-web      │ (nginx serving built files, port 80)
                         ── /trace/       → trace-web       ┘
                         ── /api/users    → user-service    (Python,  port 8000)
                         ── /api/products → product-service (Node.js, port 3000)
                         ── /api/orders   → order-service   (Java,    port 8080)

order-service   ── calls ──► product-service   (to take stock, and in the trace)
product-service ── calls ──► user-service      (in the trace)
```

| Container | Built from | Port inside Docker | Port on your PC | Job |
|---|---|---|---|---|
| gateway | `gateway/`, nginx 1.30 | 80 | 80 | The only door: routes each path, adds headers |
| login-web, products-web, orders-web, trace-web | `frontend/<app>/`, Angular 22 + nginx | 80 | none | Serve one page each |
| user-service | `services/user-service/`, Python 3.12 + FastAPI | 8000 | 8001 | Login, signs tokens |
| product-service | `services/product-service/`, Node.js 26 + Express 5 | 3000 | 8002 | Products and stock |
| order-service | `services/order-service/`, Java 25 + Spring Boot 4.2 | 8080 | 8003 | Orders |

## 2. One request, step by step: "Buy 1"

1. **Browser.** On the Products page, `buy()` in `frontend/products/src/app/app.ts` sends `POST /api/orders` with `{"productId": 1, "quantity": 1}`. The URL has no host name, so it goes to the server the page came from: the gateway. `authInterceptor` in `frontend/products/src/app/shared/interceptors.ts` adds `Authorization: Bearer <token>`.
2. **Gateway** (`gateway/nginx.conf`). The path starts with `/api/orders`, so nginx forwards the request, unchanged, to `order-service:8080`. On the way it adds `X-Request-ID` (a new random ID), `X-Forwarded-For`, `X-Real-IP` and `X-Forwarded-Proto`.
3. **order-service (Java).** `RequestIdFilter` reads the request ID. Spring Security checks the token (`SecurityConfig.java`): a missing or bad token stops here with 401. `@Valid` checks the body: a bad body stops here with 400. Then `OrderController.create()` runs.
4. **order-service calls product-service** (`ProductClient.reserve()`): `POST http://product-service:3000/internal/products/1/reserve`, with `X-Internal-Key` and the same `X-Request-ID`. This call goes straight from container to container, without the gateway.
5. **product-service (Node.js)** checks `X-Internal-Key` (`requireInternalKey` in `middleware.js`), takes the stock and answers with the product's name and price. Not enough stock gives 409, an unknown product 404.
6. **order-service** works out the total from product-service's price (the browser never sends a price), stores the order and answers 201 Created. A 409 or 404 from product-service goes back to the browser with its message. If product-service doesn't answer, the browser gets 503.
7. **The gateway** passes the answer back and adds its security headers. The page shows the order, and the table at the bottom shows the request's `X-Request-ID`.

Every container logs that ID, so you can find one request in all the logs:

```bash
./deploy.sh trace <X-Request-ID from the page>
```

For a trace request it prints:

```
user-service-1    | ... request_id=verify-trace-1 GET /api/users/trace -> 200 (8 ms)
product-service-1 | ... request_id=verify-trace-1 GET /api/products/trace -> 200 (198 ms)
order-service-1   | ... request_id=verify-trace-1 GET /api/orders/trace -> 200 (245 ms)
gateway-1         | ... request_id=verify-trace-1 GET /api/orders/trace -> 200 upstream=172.18.0.4:8080 (0.250 s)
```

Each service writes its line when its answer is finished, so the innermost call comes first.

## 3. Headers, hop by hop

`GET /api/orders/trace` (the Trace page) sends one request through all three services. Each one reports the headers it received. A real result:

| Stop | Service | Host | X-Request-ID | X-Forwarded-For | User-Agent |
|---|---|---|---|---|---|
| 1 | order-service (Java) | localhost | verify-trace-1 | 172.18.0.1 | curl/8.6.0 |
| 2 | product-service (Node.js) | product-service:3000 | verify-trace-1 | (not sent) | Java/25.0.5.1 |
| 3 | user-service (Python) | user-service:8000 | verify-trace-1 | (not sent) | node |

What this shows:
- **Headers don't travel by themselves.** Each service builds a new request to the next one and copies only the headers it chooses. Ours copy `Authorization` and `X-Request-ID`, so those arrive everywhere. Nobody copies `X-Forwarded-For`, so only the first stop gets it.
- **`Host` and `User-Agent` change at every stop**, because every stop has a different caller. Java's HTTP client sends `Java/25...`, and Node's `fetch` sends `node`.

Request headers in this project:

| Header | Who adds it | Who uses it | Why |
|---|---|---|---|
| `Authorization: Bearer <token>` | the page (`authInterceptor`). order-service and product-service copy it in the trace | all three services | Says who the user is |
| `X-Request-ID` | the gateway (a random ID, unless the caller sent one). Every service copies it on | every service logs it and returns it | Follow one request through all the logs |
| `X-Forwarded-For`, `X-Real-IP` | the gateway | the first service | The browser's address. The service itself only sees the gateway's address |
| `X-Forwarded-Proto` | the gateway | the first service | `http` or `https`, as the browser used it |
| `Host` | whoever makes the call | the service | Which host name the caller used |
| `X-Internal-Key` | order-service | product-service's `/internal/` endpoints | Proves the caller is one of our services |

Response headers:

| Header | Who adds it | Why |
|---|---|---|
| `X-Request-ID` | every service | The page shows it, so you can look the request up in the logs |
| `WWW-Authenticate` | order-service (Spring Security), with a 401 | The standard place to say why a token was refused |
| `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` | the gateway | Basic browser protections. The gateway drops the copies Spring Security sends, so each appears once |

The gateway hides its version (`server_tokens off`), and product-service hides `X-Powered-By: Express`, so the answers don't tell attackers what software to target.

Headers are input from outside, like a request body. Each service accepts an incoming `X-Request-ID` only if it is at most 64 letters, digits, `.`, `_` or `-`. Otherwise it creates a new one.

Try it:

```bash
curl -i http://localhost/api/orders/health                          # Java's answer, through the gateway
curl -i -H 'X-Request-ID: my-id-1' http://localhost/api/products    # your ID comes back
```

## 4. How services find and call each other

- **One Docker network, names as addresses.** Compose puts all four containers on one network (`minishop_default`) with its own small DNS server. Each service name in `compose.yaml` works as a host name, so order-service calls `http://product-service:3000`. `compose.yaml` passes these addresses in as `PRODUCT_SERVICE_URL` and `USER_SERVICE_URL`.
- **Ports inside and outside.** On the Docker network, services use their own ports: 8000, 3000 and 8080. Ports 8001, 8002 and 8003 on your PC exist only so you can try a service directly. The services never use them.
- **The gateway looks names up on every request** (`resolver 127.0.0.11 valid=10s` together with `set $service ...`). A rebuilt container can get a new address, and the gateway finds it without a restart.
- **Start-up order doesn't matter.** A service looks for another one only when a request needs it, so `compose.yaml` has no `depends_on`.
- **Every call has a timeout.** A stopped container often doesn't answer "connection refused" straight away, so the call hangs until it times out. Each caller waits longer than the service it calls, so the service in the middle can still report what went wrong:

  | Caller | Waits at most | For |
  |---|---|---|
  | the gateway | 15 s | any service or Angular app |
  | order-service | 5 s | product-service |
  | product-service | 2 s | user-service |

- **A failure stays small.** Stop one service with `docker compose stop product-service` and try:
  - Placing an order: 503 "product-service is unavailable, try again later".
  - The product list: 503 from the gateway.
  - "My orders" still works, because order-service has its own data.
  - The trace shows stop 2 as unreachable.

  Start it again with `docker compose start product-service`. The stock goes back to the start values, because it lives in memory.

The HTTP clients:

| Language | Client | Where |
|---|---|---|
| Java | Spring's `RestClient` | `ProductClient.java` |
| Node.js | the built-in `fetch` | the `/api/products/trace` route in `server.js` |
| Python | (calls no other service) | |

## 5. Security, layer by layer

### Login and tokens (authentication)

1. `POST /api/users/login` checks the password against an Argon2 hash (`app/security.py`). A wrong username and a wrong password get the same answer, so nobody can find out which usernames exist.
2. user-service creates a JWT, signed with `JWT_SECRET` (algorithm HS256). A JWT has three parts, `header.payload.signature`. The Login page shows the three parts in different colours, and decodes the payload:
   ```json
   {"sub": "alice", "name": "Alice", "role": "user", "iss": "user-service", "iat": 1796715234, "exp": 1796718834}
   ```
   Anyone holding the token can read this. Nobody can change it without breaking the signature.
3. Every later request carries `Authorization: Bearer <token>`. Each service checks the token on its own with the same secret, without asking user-service. It checks the signature, the expiry time (`exp`, 60 minutes after login) and the issuer (`iss`), and accepts only HS256.

| Language | Library | Where |
|---|---|---|
| Python | PyJWT | `require_user()` in `app/security.py` |
| Node.js | jsonwebtoken | `requireUser()` in `src/middleware.js` |
| Java | Spring Security (OAuth2 resource server) | `SecurityConfig.java` |

All three services were tested with these tokens, and all three answer 401 to each:

| Token | Message |
|---|---|
| none | Missing header: Authorization: Bearer \<token\> |
| expired | Token has expired |
| from another issuer | Invalid token |
| signed with another secret | Invalid token |
| payload edited to `"role": "admin"` | Invalid token |

### Permissions (authorization)

- **401 Unauthorized**: the service doesn't know who you are (no token, or a bad one).
- **403 Forbidden**: it knows who you are, and you may not do this.

`POST /api/products` needs the `admin` role (`requireRole('admin')` in `server.js`): logged out you get 401, as alice 403, as admin 201. order-service only returns the orders of the user named in the token (`sub`).

### Two ways for one service to call another

| | Token propagation | Service key |
|---|---|---|
| Used for | the trace chain | taking stock (`/internal/products/{id}/reserve`) |
| Header | the user's own `Authorization` | `X-Internal-Key: <INTERNAL_API_KEY from .env>` |
| The called service learns | which user the call is for | that one of our services is calling |

Node compares the key with `timingSafeEqual`. It takes the same time wherever the first wrong character is, so nobody can guess the key by timing the answers.

### The gateway (nginx)

- `/internal/...` from outside gets 404. Only the services call those endpoints, over the Docker network.
- Login allows about 10 attempts a minute per address, with a burst of 5. Extra attempts get 429 Too Many Requests.
- Security headers are added to every answer.

Ports 8001 to 8003 skip the gateway, so from your PC you can reach `/internal/` on port 8002 directly. That's why the endpoint also checks `X-Internal-Key`: each layer protects on its own. On EKS, only the gateway or a load balancer would be reachable from outside.

### Other basics

- **Check all input.** Request bodies are checked by Pydantic in Python, by hand in Node.js, and by `@Valid` rules in Java. Bad input gets 400. Prices come from product-service, never from the browser.
- **Secrets stay out of the code.** `JWT_SECRET` and `INTERNAL_API_KEY` are random values in `.env`. `deploy.sh` creates them on the first run, and `compose.yaml` passes them to the containers as environment variables. `.env` is in `.gitignore`.
- **Secrets stay out of the output.** The trace shows only the start of `Authorization` and `X-Internal-Key`.
- **Containers don't run as root.** user-service and order-service run as user 10001, product-service as the image's `node` user.
- **No CORS setup needed.** The pages and the APIs come from the same address, `http://localhost`, so the browser allows the calls. If a page called `http://localhost:8003` directly, the browser would block it unless order-service sent CORS headers.
- **No open redirect.** The Login page goes back to the page that sent you (`/login/?next=/orders/`), but only to one of our own pages. A link with `?next=https://evil.example/` can't use it to send you to another site.

### Simplified for the demo

| Here | In a real system |
|---|---|
| One shared secret both signs and checks tokens, so any service holding it could create tokens | user-service signs with a private key (RS256). The others check with the public key, often fetched from a JWKS URL |
| Users and passwords in the code | A user database, or an identity provider such as Amazon Cognito or Keycloak |
| Plain HTTP | HTTPS, usually handled at the load balancer |
| Token in sessionStorage | Often an HttpOnly cookie, which page scripts can't read |
| Data in memory | A database for each service |

## 6. How each part is built

| Part | Build tool | Compile step | Dockerfile | Final image contains | Size on your PC |
|---|---|---|---|---|---|
| user-service | pip | none | 1 stage: `pip install`, copy the code | Python, packages, code | 205 MB |
| product-service | npm | none (plain JavaScript) | 1 stage: `npm ci`, copy the code | Node.js, `node_modules`, code | 261 MB |
| order-service | Maven | `javac`, packed into one JAR | 2 stages: build with Maven and a JDK, run on a JRE | a Java runtime and one JAR | 366 MB |
| each Angular app | npm and the Angular CLI | `ng build`: TypeScript to bundled JavaScript | 2 stages: build with Node.js, serve with nginx | nginx and one built app | 102 MB |
| gateway | none | none | 1 stage: copy `nginx.conf` into nginx | nginx and its config | 101 MB |

The five nginx-based images share the same nginx base layers, so Docker stores those layers only once.

Two ideas appear in every Dockerfile:
- **Dependencies first, code second.** Docker caches each step and reuses it until that step's input files change. The install step only sees `requirements.txt`, `package.json` or `pom.xml`, so a code change skips the slow install. The first Java build took about 3 minutes, mostly Maven downloading libraries. After that, a code change rebuilds in seconds.
- **Multi-stage builds.** order-service and the Angular apps are built in one image, and only the result is copied into a second, smaller one. The compiler, Maven, Node.js and the source code stay behind.

Try it:

```bash
# Change a log message in services/product-service/src/server.js, then:
./deploy.sh rebuild product-service      # "npm ci" shows CACHED, and only this container restarts
docker history minishop-order-service    # the layers of the final Java image
```

## 7. The four Angular apps

Each page is a separate Angular application, set up as a micro-frontend: like a backend service,
each app has its own folder, dependencies, build and container.

| Page | Container | Folder | Calls |
|---|---|---|---|
| `/login/` | login-web | `frontend/login/` | user-service |
| `/products/` | products-web | `frontend/products/` | product-service, and order-service to buy |
| `/orders/` | orders-web | `frontend/orders/` | order-service |
| `/trace/` | trace-web | `frontend/trace/` | order-service, which calls the other two |

What is in one app folder, for example `frontend/products/`:

| File | Job |
|---|---|
| `package.json`, `package-lock.json` | This app's own packages and their exact versions |
| `angular.json`, `tsconfig.json`, `tsconfig.app.json` | Angular and TypeScript settings for this app |
| `src/index.html`, `src/main.ts` | The app's own HTML page, and the code that starts the app |
| `src/app/app.ts`, `app.html` | The page |
| `src/app/shared/` | This app's copy of the shared code: nav bar, token, interceptors, API helper, call log |
| `Dockerfile` | `npm ci` and `ng build --base-href /products/`, then nginx with the built files |
| `nginx.conf` | Serves the built files under `/products/` |

How they fit together:
- **The gateway routes by path.** `gateway/nginx.conf` sends `/products/...` to the products-web container, unchanged, and `/api/...` to the backend services. `/` redirects to `/products/`.
- **Each app is built for its path.** `ng build --base-href /products/` puts `<base href="/products/">` in the app's `index.html`, so the browser asks for the app's files under `/products/`. That's the path the gateway forwards to products-web.
- **Each app container serves only its own files.** Its `nginx.conf` sends a file if it exists. Any other path, such as `/orders/anything`, gets the app's `index.html`.
- **The links are plain `<a href>`.** Clicking one makes the browser load another app from another container: a new `index.html`, a new `main-....js`, and a fresh start. Watch it in the browser's developer tools (F12, Network tab).
- **The login carries over through sessionStorage.** The four apps share no memory, but the browser sees them all at one origin, `http://localhost`, because they come through the gateway. Pages of one origin in one browser tab share sessionStorage. The "Calls this page made" table lives in memory, so it starts empty on every page.
- **One app down doesn't break the others.** Stop products-web and the Products page answers 503, while the other pages and all the APIs keep working.
- **Shared code is copied.** Each app has the same files in `src/app/shared/`. A change to the nav bar has to be copied to all four apps. Micro-frontends usually accept a little copied code, because it keeps the apps independent. When there is more of it, teams publish it as a versioned npm package that each app installs.

Compared with the usual Angular setup:

| | One app with the Angular Router | One app per page (this project) |
|---|---|---|
| `index.html` files | one | one per app |
| Moving between pages | the router swaps components, no reload | the browser loads the other app |
| Sharing data between pages | in memory | only through storage, cookies or the server |
| Build and release | one build, one container | one build and one container per app, released on its own |
| Shared code | one copy | one copy per app, or a shared package |
| Common for | most Angular sites | large sites where different teams own different pages ("micro-frontends") |

## 8. Where things are in the code

| To see | Open |
|---|---|
| Routing, the headers the gateway adds, the rate limit | `gateway/nginx.conf` |
| How a page adds the token and records each call | `frontend/<app>/src/app/shared/interceptors.ts` |
| How one Angular app is built and served | `frontend/<app>/Dockerfile` and `frontend/<app>/nginx.conf` |
| Login and token creation | `services/user-service/app/security.py` |
| Request ID handling | `user-service/app/main.py`, `product-service/src/middleware.js`, `order-service/.../RequestIdFilter.java` |
| Token checks | `security.py`, `middleware.js`, `SecurityConfig.java` |
| Role check (403) and service key check | `requireRole` and `requireInternalKey` in `middleware.js` |
| One service calling another | `ProductClient.java`, and the trace route in `server.js` |
| Container ports, settings and health checks | `compose.yaml` |

## 9. Towards EKS

| Here (Docker Compose) | On EKS (Kubernetes) |
|---|---|
| A service in `compose.yaml` | A Deployment and a Service |
| An Angular app container | A Deployment and a Service too (or the built files on Amazon S3 behind CloudFront) |
| The nginx gateway | An Ingress, usually an AWS load balancer, with the same path rules |
| Service names as host names | The same: Kubernetes DNS resolves Service names |
| `/health` URLs | Liveness and readiness probes |
| `.env` | A Kubernetes Secret, or AWS Secrets Manager |
| `./deploy.sh build` | A CI pipeline that builds the images and pushes them to Amazon ECR |
