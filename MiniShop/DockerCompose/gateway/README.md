# gateway (nginx)

The only door from your PC into minishop. It holds no application code. Everything it does is in
`nginx.conf`:
- It sends each path to the right container.
- It adds headers on the way (`X-Request-ID`, `X-Forwarded-For` and the security headers).
- It limits login attempts.
- It blocks `/internal/` paths.

| | |
|---|---|
| Software | nginx 1.30 on Alpine Linux |
| Port | 80 inside Docker, 80 on your PC (`GATEWAY_PORT` in `.env`) |
| Health check | `GET /health` |

## Files before a build

```
gateway/
├─ nginx.conf    the whole configuration
├─ Dockerfile    copies nginx.conf into the official nginx image
└─ README.md     this file
```

## How the build works

There is nothing to compile and nothing to install. The build copies one file:

| Step | What happens |
|---|---|
| `FROM nginx:1.30-alpine` | The official nginx image |
| `COPY nginx.conf /etc/nginx/nginx.conf` | Replace nginx's main configuration with ours |

## What the build produces

No files appear in this folder. The image (`minishop-gateway`, about 101 MB) is the nginx image
with our `/etc/nginx/nginx.conf`.

What `nginx.conf` routes:

| Path | Goes to |
|---|---|
| `/login/`, `/products/`, `/orders/`, `/trace/` | the containers `login-web`, `products-web`, `orders-web`, `trace-web` |
| `/api/users...` | user-service, port 8000 |
| `/api/products...` | product-service, port 3000 |
| `/api/orders...` | order-service, port 8080 |
| `/` | a redirect to `/products/` |
| `/internal/...` and anything else | 404 |

## Development

Edit `nginx.conf`, then check it for mistakes before you use it. From this folder:

```bash
docker build -t minishop/gateway:dev . && docker run --rm minishop/gateway:dev nginx -t
```

It prints `configuration file /etc/nginx/nginx.conf test is successful`, or the line with the
mistake. Then rebuild and restart only the gateway, from the project folder:

```bash
./deploy.sh rebuild gateway
./deploy.sh logs gateway      # one line per request, with its request_id and the container that answered (upstream=...)
```

## Production

```bash
docker build -t minishop/gateway:1.0.0 .
```

The gateway is useful only next to the containers it routes to. On its own, only `/health` works.

To push the image to Amazon ECR for EKS (replace `<account>` and `<region>`):

```bash
aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
docker tag minishop/gateway:1.0.0 <account>.dkr.ecr.<region>.amazonaws.com/minishop/gateway:1.0.0
docker push <account>.dkr.ecr.<region>.amazonaws.com/minishop/gateway:1.0.0
```

What production usually adds:
- **HTTPS:** a certificate and `listen 443 ssl`, so passwords and tokens are encrypted on the way.
- **On EKS:** the gateway's job often moves to a Kubernetes Ingress, usually an AWS Application
  Load Balancer, with the same path rules. HTTPS is then handled there, with a certificate from
  AWS Certificate Manager.
