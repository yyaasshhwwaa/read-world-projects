"""user-service (Python, FastAPI).

Endpoints, all under /api/users:
  GET  /health   liveness check, no login needed
  POST /login    {"username", "password"} -> a signed JWT
  GET  /me       who am I (needs the token)
  GET  /trace    the headers this service received (needs the token). Last stop of the trace chain.
Swagger docs: http://localhost:8001/api/users/docs
"""

import logging
import platform
import re
import time
import uuid

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.security import TOKEN_MINUTES, check_password, create_token, require_user

SERVICE = "user-service"
PREFIX = "/api/users"

logging.basicConfig(level=logging.INFO, format="%(message)s")
log = logging.getLogger(SERVICE)

app = FastAPI(title=SERVICE, docs_url=f"{PREFIX}/docs", openapi_url=f"{PREFIX}/openapi.json", redoc_url=None)

# Headers are input from outside, so check them like any other input.
# Accept a request ID only if it is short and made of safe characters.
REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    """Runs for every request: pick the request ID, log one line, return the ID in the response."""
    incoming = request.headers.get("x-request-id", "")
    request_id = incoming if REQUEST_ID_PATTERN.match(incoming) else uuid.uuid4().hex
    request.state.request_id = request_id

    started = time.perf_counter()
    response = await call_next(request)
    took_ms = (time.perf_counter() - started) * 1000

    response.headers["X-Request-ID"] = request_id
    if request.url.path != f"{PREFIX}/health":  # Docker calls /health every 10 seconds, so don't log it
        log.info("request_id=%s %s %s -> %s (%.0f ms)",
                 request_id, request.method, request.url.path, response.status_code, took_ms)
    return response


# All three services answer errors in the same shape: {"error": "message"}.
@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    first = exc.errors()[0]
    field = ".".join(str(part) for part in first["loc"])
    return JSONResponse({"error": f"Invalid request: {field}: {first['msg']}"}, status_code=400)


def masked(name: str, value: str) -> str:
    """Never show secrets in full. Show only the start of the value."""
    if name in ("authorization", "x-internal-key", "cookie"):
        return value[:20] + "...(hidden)"
    return value


class LoginRequest(BaseModel):
    username: str
    password: str


@app.get(f"{PREFIX}/health")
def health():
    return {"status": "ok", "service": SERVICE}


@app.post(f"{PREFIX}/login")
def login(body: LoginRequest):
    user = check_password(body.username, body.password)
    if user is None:
        # Same message for a wrong username and a wrong password, so callers can't discover usernames.
        raise HTTPException(401, "Wrong username or password")
    return {"accessToken": create_token(body.username, user), "tokenType": "Bearer", "expiresIn": TOKEN_MINUTES * 60}


@app.get(f"{PREFIX}/me")
def me(claims: dict = Depends(require_user)):
    return {"username": claims["sub"], "name": claims["name"], "role": claims["role"]}


@app.get(f"{PREFIX}/trace")
def trace(request: Request, claims: dict = Depends(require_user)):
    return {
        "service": SERVICE,
        "runtime": f"Python {platform.python_version()} / FastAPI",
        "requestId": request.state.request_id,
        "caller": {"username": claims["sub"], "role": claims["role"]},
        "headersReceived": {name: masked(name, value) for name, value in request.headers.items()},
        "downstream": None,  # user-service calls no other service: this is the end of the chain
    }
