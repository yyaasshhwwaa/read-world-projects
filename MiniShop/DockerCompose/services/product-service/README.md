# product-service (Node.js, Express)

Keeps the product list and the stock. Adding a product needs the admin role. order-service takes
stock through an internal endpoint that browsers can't reach.

| | |
|---|---|
| Language | JavaScript on Node.js, with Express 5 |
| Port | 3000 inside Docker, 8002 on your PC |
| Endpoints | `GET /api/products/health`, `GET /api/products`, `GET /api/products/{id}`, `POST /api/products` (admin), `GET /api/products/trace`, `POST /internal/products/{id}/reserve` (services only) |

## Files before a build

```
product-service/
├─ src/
│  ├─ server.js          the Express app: products in memory, the routes, start and stop
│  └─ middleware.js      request ID and logging, token check, admin check, internal key check
├─ package.json          name, scripts, and the 2 packages it needs: express and jsonwebtoken
├─ package-lock.json     the exact version of every package, including the packages they need
├─ Dockerfile            how the image is built
├─ .dockerignore         keeps node_modules out of the build
└─ README.md             this file
```

## How the build works

This service is plain JavaScript, so Node.js runs the files as they are, with no compile step.
Building means installing the exact packages from `package-lock.json` and putting them in one
image together with the code.

```
node:26-alpine (base image) ─────────────────────────────┐
package.json + package-lock.json ─► npm ci ─► node_modules ┼─► image minishop-product-service ─► container
src/*.js ──────────────────────────────────────────────────┘
```

The `Dockerfile`, step by step:

| Step | What happens | Runs again when |
|---|---|---|
| `FROM node:26-alpine` | Start from a small Alpine Linux image with Node.js 26 | the base image changes |
| `ENV NODE_ENV=production` | Tells npm and Express that this is production | never |
| `COPY package.json package-lock.json ./` and `RUN npm ci --omit=dev` | Install exactly the versions in the lockfile, without development-only packages | either file changes |
| `COPY src ./src` | Add the code | a file in `src/` changes |
| `USER node` | Run as `node`, the normal user that comes with the image, not root | never |
| `CMD ["node", "src/server.js"]` | The command that starts when the container starts | |

`npm install` and `npm ci` both install packages. `npm install` may update `package-lock.json`.
`npm ci` never does: it deletes `node_modules`, installs exactly what the lockfile lists, and stops
with an error if `package.json` and the lockfile disagree. Builds use `npm ci`, so every build
gets the same packages.

## What the build produces

**On your PC**, after `npm install`: `node_modules/`, about 80 packages, about 5 MB. It is listed
in `.gitignore` and `.dockerignore`.

**In the image** (`minishop-product-service`, about 261 MB, most of it Node.js itself):

```
/app/package.json
/app/package-lock.json
/app/node_modules/        about 80 packages, about 5 MB
/app/src/server.js
/app/src/middleware.js
```

The container runs `node src/server.js` as the user `node`.

## Development: run it on your PC

You need Node.js 20 or newer. This PC has 20.17. In Git Bash, in this folder:

```bash
npm install                     # once, and again after package.json changes

# Use the same secrets as the containers, so tokens and the internal key work with them too.
export JWT_SECRET="$(grep '^JWT_SECRET=' ../../.env | cut -d= -f2)"
export INTERNAL_API_KEY="$(grep '^INTERNAL_API_KEY=' ../../.env | cut -d= -f2)"
# The trace calls user-service: use the container, through its port on your PC.
export USER_SERVICE_URL=http://localhost:8001

npm run dev                     # runs: node --watch src/server.js
```

- Open http://localhost:3000/api/products.
- `npm run dev` restarts the server every time you save a file in `src/`.
- Port 3000 doesn't clash with the container, which uses 8002 on your PC.
- Stop it with Ctrl+C.

`npm install` took about 12 seconds on this PC.

To try a change inside the whole system instead, rebuild only this container. From the project
folder: `./deploy.sh rebuild product-service`.

## Production: build and run the image

From this folder:

```bash
docker build -t minishop/product-service:1.0.0 .

docker run -d --name product-service -p 8002:3000 \
  -e JWT_SECRET='<secret>' -e INTERNAL_API_KEY='<key>' minishop/product-service:1.0.0
curl http://localhost:8002/api/products
docker rm -f product-service
```

On its own, everything works except the trace, which reports user-service as unreachable.

The same production install without Docker, on any machine with Node.js:
`npm ci --omit=dev`, then `NODE_ENV=production node src/server.js`.

To push the image to Amazon ECR for EKS (replace `<account>` and `<region>`):

```bash
aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
docker tag minishop/product-service:1.0.0 <account>.dkr.ecr.<region>.amazonaws.com/minishop/product-service:1.0.0
docker push <account>.dkr.ecr.<region>.amazonaws.com/minishop/product-service:1.0.0
```

What makes the image fit for production:
- `npm ci` with the lockfile: the same package versions in every build.
- `--omit=dev` and `NODE_ENV=production`: no development tools in the image.
- Node.js runs directly as the container's main process, not through `npm start`. `server.js`
  handles the `SIGTERM` signal that `docker stop` sends, so the service finishes open requests and exits.
- It runs as a normal user, not root.
- A small Alpine base image.
- The secrets are given when the container starts. They're never stored in the image.

Not done in this demo: automated tests (`npm test`) and a check of the packages for known
vulnerabilities (`npm audit --omit=dev`).

## Development and production compared

| | Development | Production |
|---|---|---|
| Runs | on your PC, from the source files | in a container, from the image |
| Started by | `npm run dev` (`node --watch`) | the image's `CMD`: `node src/server.js` |
| Packages | `npm install`, including any development packages | `npm ci --omit=dev` |
| A code change | restarts the server when you save | needs a new image |
| Secrets come from | `export` in your terminal | `-e ...`, or a Kubernetes Secret |
