#!/usr/bin/env bash
# deploy.sh: build and run minishop with Docker Compose. Run it from Git Bash, in this folder.
#
#   ./deploy.sh up                  create .env (first run), build every image, start, wait until healthy
#   ./deploy.sh down                stop and remove the containers
#   ./deploy.sh build [service]     build every image, or only one
#   ./deploy.sh rebuild <service>   build one image again and restart only that container
#   ./deploy.sh status              list the containers and their health
#   ./deploy.sh health              call every health URL
#   ./deploy.sh logs [service]      follow the logs (Ctrl+C to stop)
#   ./deploy.sh trace <request-id>  show one request's log lines from every container
#   ./deploy.sh urls                print the URLs to open
#
# Services: user-service product-service order-service login-web products-web orders-web trace-web gateway

set -euo pipefail

# Git Bash rewrites arguments that look like Unix paths before passing them to Windows programs
# such as docker.exe. Turn that off so docker receives exactly what we wrote.
export MSYS_NO_PATHCONV=1

# Always work from the folder that contains this script.
cd "$(dirname "${BASH_SOURCE[0]}")"

ENV_FILE=".env"
ENV_EXAMPLE=".env.example"

# Built one at a time, in this order. Several builds at once can run out of Docker Desktop's memory.
#   backend services | Angular apps (one per page) | gateway
SERVICES=(user-service product-service order-service login-web products-web orders-web trace-web gateway)

# Pages, one Angular app each. The gateway serves /<page>/ from the <page>-web container.
PAGES=(login products orders trace)

# Published ports, written as  service:VARIABLE_IN_.env:default
PORTS=(
  "gateway:GATEWAY_PORT:80"
  "user-service:USER_SERVICE_PORT:8001"
  "product-service:PRODUCT_SERVICE_PORT:8002"
  "order-service:ORDER_SERVICE_PORT:8003"
)

info() { printf '==> %s\n' "$*"; }
die()  { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# docker compose, printing one line per step. The default animated output repeats lines in Git Bash.
compose() { docker compose --progress plain "$@"; }

usage() { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; }

# Read NAME from .env, or print the default.
env_value() {
  local line
  line="$(grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -n 1 || true)"
  if [[ -z "$line" ]]; then printf '%s' "$2"; else line="${line#*=}"; printf '%s' "${line%$'\r'}"; fi
}

# First run only: copy .env.example to .env and fill in random secrets.
ensure_env() {
  [[ -f "$ENV_FILE" ]] && return
  [[ -f "$ENV_EXAMPLE" ]] || die "$ENV_EXAMPLE is missing."
  info "Creating $ENV_FILE with random secrets (first run only)"
  cp "$ENV_EXAMPLE" "$ENV_FILE"
  local name
  for name in JWT_SECRET INTERNAL_API_KEY; do
    sed -i "s|^${name}=.*|${name}=$(openssl rand -hex 32)|" "$ENV_FILE"
  done
}

check_service() {
  local service
  for service in "${SERVICES[@]}"; do [[ "$service" == "$1" ]] && return; done
  die "Unknown service '$1'. Use one of: ${SERVICES[*]}"
}

# Stop early with a clear message when Docker isn't running or a port is taken by another program.
preflight() {
  docker info >/dev/null 2>&1 || die "Docker is not running. Start Docker Desktop and wait until it is ready."
  local entry service variable default port
  for entry in "${PORTS[@]}"; do
    IFS=: read -r service variable default <<<"$entry"
    port="$(env_value "$variable" "$default")"
    # A port held by our own running container is fine.
    if [[ -z "$(compose ps --status running --quiet "$service" 2>/dev/null)" ]] \
       && (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
      die "Port $port is in use by another program (needed by $service). Close it, or change $variable in $ENV_FILE."
    fi
  done
}

build() {
  local service
  for service in "$@"; do
    info "Building $service"
    compose build "$service"
  done
  echo
  info "Image sizes:"
  docker image ls --filter 'reference=minishop-*' --format '{{.Repository}}  {{.Size}}' | sed 's/^/  /'
}

urls() {
  local f u p o
  f="http://localhost:$(env_value GATEWAY_PORT 80)"
  f="${f%:80}"
  u="http://localhost:$(env_value USER_SERVICE_PORT 8001)"
  p="http://localhost:$(env_value PRODUCT_SERVICE_PORT 8002)"
  o="http://localhost:$(env_value ORDER_SERVICE_PORT 8003)"
  cat <<EOF
Open in your browser (four Angular apps, all through the gateway):
  Login page                     $f/login/
  Products page                  $f/products/
  Orders page                    $f/orders/
  Trace page                     $f/trace/
  user-service Swagger (Python)  $u/api/users/docs
  product-service (Node.js)      $p/api/products
  order-service (Java)           $o/api/orders/health
Demo logins: alice / alice123 (role user), admin / admin123 (role admin)
EOF
}

cmd_up() {
  ensure_env
  preflight
  build "${SERVICES[@]}"
  info "Starting the containers and waiting for their health checks"
  # --remove-orphans: also remove containers of services that are no longer in compose.yaml.
  compose up -d --wait --wait-timeout 300 --remove-orphans \
    || { compose ps --all; die "Something didn't become healthy. Try ./deploy.sh logs <service>"; }
  echo
  compose ps
  echo
  urls
}

cmd_health() {
  local g u p o line name url code page
  g="http://localhost:$(env_value GATEWAY_PORT 80)"
  u="http://localhost:$(env_value USER_SERVICE_PORT 8001)"
  p="http://localhost:$(env_value PRODUCT_SERVICE_PORT 8002)"
  o="http://localhost:$(env_value ORDER_SERVICE_PORT 8003)"
  local checks=(
    "gateway (nginx)|$g/health"
    "user-service direct|$u/api/users/health"
    "product-service direct|$p/api/products/health"
    "order-service direct|$o/api/orders/health"
    "user-service via gateway|$g/api/users/health"
    "product-service via gateway|$g/api/products/health"
    "order-service via gateway|$g/api/orders/health"
  )
  for page in "${PAGES[@]}"; do
    checks+=("$page-web via gateway|$g/$page/")
  done
  local failed=0
  for line in "${checks[@]}"; do
    name="${line%%|*}"
    url="${line#*|}"
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$url" || true)"
    if [[ "$code" == "200" ]]; then printf '  OK    %-29s %s\n' "$name" "$url"
    else printf '  FAIL  %-29s %s (HTTP %s)\n' "$name" "$url" "$code"; failed=1; fi
  done
  return "$failed"
}

cmd_trace() {
  local id="${1:-}"
  [[ "$id" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || die "Usage: ./deploy.sh trace <request-id>  (copy the ID from the web page or an X-Request-ID header)"
  # --timestamps puts the time after the "|", so sorting on that field puts the lines in time order.
  compose logs --no-color --timestamps | grep -F "request_id=$id" | sort -t '|' -k 2 \
    || die "No log lines with request_id=$id"
}

main() {
  local command="${1:-help}"
  [[ $# -gt 0 ]] && shift
  case "$command" in
    up)      cmd_up ;;
    down)    compose down ;;
    build)   ensure_env; if [[ $# -gt 0 ]]; then check_service "$1"; build "$1"; else build "${SERVICES[@]}"; fi ;;
    rebuild) [[ $# -gt 0 ]] || die "Usage: ./deploy.sh rebuild <service>"
             check_service "$1"; ensure_env; build "$1"
             info "Restarting only $1"; compose up -d --no-deps --wait "$1" ;;
    status)  compose ps --all ;;
    health)  cmd_health ;;
    logs)    if [[ $# -gt 0 ]]; then check_service "$1"; fi; compose logs -f --tail 50 "$@" ;;
    trace)   cmd_trace "$@" ;;
    urls)    urls ;;
    help|-h|--help) usage ;;
    *)       usage >&2; die "Unknown command: $command" ;;
  esac
}

main "$@"
