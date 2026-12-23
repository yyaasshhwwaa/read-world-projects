"""Passwords and JWT tokens.

user-service is the only service that CREATES tokens. All three services CHECK tokens,
each in its own language, using the same JWT_SECRET and issuer.
"""

import os
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

JWT_SECRET = os.environ["JWT_SECRET"]  # from .env, through compose.yaml. Missing = the service won't start.
JWT_ISSUER = "user-service"
TOKEN_MINUTES = 60

_hasher = PasswordHasher()

# DEMO ONLY: two users kept in memory. A real service stores users in a database.
# Only the Argon2 hash of each password is kept, never the password itself.
USERS = {
    "alice": {"name": "Alice", "role": "user", "password_hash": _hasher.hash("alice123")},
    "admin": {"name": "Admin", "role": "admin", "password_hash": _hasher.hash("admin123")},
}

# Checked when the username is unknown, so a wrong username takes as long as a wrong password.
_DUMMY_HASH = _hasher.hash("dummy-password")


def check_password(username: str, password: str) -> dict | None:
    """Return the user if the username and password match, otherwise None."""
    user = USERS.get(username)
    try:
        _hasher.verify(user["password_hash"] if user else _DUMMY_HASH, password)
    except VerificationError:
        return None
    return user


def create_token(username: str, user: dict) -> str:
    now = datetime.now(timezone.utc)
    claims = {
        "sub": username,                                 # who the token is about
        "name": user["name"],
        "role": user["role"],                            # used for permission checks (admin or user)
        "iss": JWT_ISSUER,                               # who created the token
        "iat": now,                                      # issued at
        "exp": now + timedelta(minutes=TOKEN_MINUTES),   # expires at
    }
    return jwt.encode(claims, JWT_SECRET, algorithm="HS256")


# Reads the "Authorization: Bearer <token>" header. It also adds the Authorize button to Swagger.
_bearer = HTTPBearer(auto_error=False, description="Paste the accessToken returned by /login")


def require_user(credentials: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> dict:
    """FastAPI dependency: check the token in "Authorization: Bearer <token>" and return its claims.

    Any endpoint that lists this dependency answers 401 when the token is missing or invalid.
    """
    if credentials is None:
        raise HTTPException(401, "Missing header: Authorization: Bearer <token>")
    try:
        # Checks the signature, the expiry time and the issuer. Only HS256 is accepted.
        return jwt.decode(credentials.credentials, JWT_SECRET, algorithms=["HS256"], issuer=JWT_ISSUER)
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Token has expired")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid token")
