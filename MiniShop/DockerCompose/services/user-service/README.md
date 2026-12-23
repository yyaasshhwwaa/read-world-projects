# user-service (Python, FastAPI)

Logs users in and signs JWT tokens. The other services check those tokens on their own.

| | |
|---|---|
| Language | Python 3.12 and FastAPI, run by the uvicorn web server |
| Port | 8000 inside Docker, 8001 on your PC |
| Endpoints | `GET /api/users/health`, `POST /api/users/login`, `GET /api/users/me`, `GET /api/users/trace` |
| Swagger | http://localhost:8001/api/users/docs |

## Files before a build

```
user-service/
├─ app/
│  ├─ __init__.py       marks app/ as a Python package
│  ├─ main.py           the FastAPI app: request ID middleware, error format, the endpoints
│  └─ security.py       demo users, password hashing, creating and checking JWT tokens
├─ requirements.txt     the Python packages it needs, with exact versions
├─ Dockerfile           how the image is built
├─ .dockerignore        what Docker leaves out of the build (.venv, caches)
└─ README.md            this file
```

## How the build works

Python reads the `.py` files when it runs, so there is no compile step. Building means installing
the packages from `requirements.txt` and putting them in one image together with the code.

```
python:3.12-slim (base image) ──┐
requirements.txt ─► pip install ─┼─► image minishop-user-service ─► container
app/*.py ────────────────────────┘
```

The `Dockerfile`, step by step:

| Step | What happens | Runs again when |
|---|---|---|
| `FROM python:3.12-slim` | Start from a small Debian Linux image with Python 3.12 | the base image changes |
| `ENV ...` | Logs appear at once, no `.pyc` files, no pip download cache in the image | never |
| `COPY requirements.txt .` and `RUN pip install -r requirements.txt` | Install the 4 packages and the packages they need, about 20 in all | `requirements.txt` changes |
| `COPY app ./app` | Add the code | a file in `app/` changes |
| `RUN useradd ...` and `USER 10001` | Run as a normal user, not root | never |
| `CMD ["uvicorn", "app.main:app", ...]` | The command that starts when the container starts | |

Docker caches each step. A code change re-runs only the steps from `COPY app` onwards, so the slow
`pip install` step is skipped.

## What the build produces

**On your PC**, after the development commands below:
- `.venv/`: a virtual environment, a private copy of Python with about 20 packages installed.
- `app/__pycache__/`: compiled bytecode that Python writes the first time it loads each file.

Both are listed in `.gitignore` and `.dockerignore`.

**In the image** (`minishop-user-service`, about 205 MB):

```
/app/requirements.txt
/app/app/__init__.py
/app/app/main.py
/app/app/security.py
/usr/local/lib/python3.12/site-packages/     the installed packages
```

The container runs `uvicorn app.main:app --host 0.0.0.0 --port 8000 --no-access-log` as the user
`appuser` (uid 10001).

## Development: run it on your PC

You need Python 3.12, which this PC has. In Git Bash, in this folder:

```bash
python -m venv .venv                    # once: create the virtual environment
source .venv/Scripts/activate           # in every new terminal (on Linux or macOS: source .venv/bin/activate)
pip install -r requirements.txt         # once, and again after requirements.txt changes

# Use the same secret as the containers, so tokens from this copy work with them too.
export JWT_SECRET="$(grep '^JWT_SECRET=' ../../.env | cut -d= -f2)"

uvicorn app.main:app --reload --port 8000
```

- Open http://localhost:8000/api/users/docs.
- `--reload` restarts the server every time you save a `.py` file.
- Port 8000 doesn't clash with the container, which uses 8001 on your PC. The other containers
  keep calling the user-service container, not this copy.
- Stop the server with Ctrl+C. Leave the virtual environment with `deactivate`.

Creating the virtual environment and installing the packages took about 70 seconds on this PC.

To try a change inside the whole system instead, rebuild only this container. From the project
folder: `./deploy.sh rebuild user-service`.

## Production: build and run the image

From this folder:

```bash
docker build -t minishop/user-service:1.0.0 .

docker run -d --name user-service -p 8001:8000 -e JWT_SECRET='<a long random secret>' minishop/user-service:1.0.0
curl http://localhost:8001/api/users/health
docker rm -f user-service
```

Without `JWT_SECRET`, the container stops at once with `KeyError: 'JWT_SECRET'`, so a missing
secret can't go unnoticed.

To push the image to Amazon ECR for EKS (replace `<account>` and `<region>`):

```bash
aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
docker tag minishop/user-service:1.0.0 <account>.dkr.ecr.<region>.amazonaws.com/minishop/user-service:1.0.0
docker push <account>.dkr.ecr.<region>.amazonaws.com/minishop/user-service:1.0.0
```

What makes the image fit for production:
- Exact package versions, so every build installs the same code.
- A slim base image and no pip cache: less to download, and less software an attacker could use.
- It runs as a normal user, not root.
- No `--reload`: in production the code doesn't change while it runs.
- Logs go to standard output, where Docker and Kubernetes collect them.
- One process per container. For more traffic, run more containers (on EKS, more replicas).
- The secret is given when the container starts. It's never stored in the image.

Not done in this demo: automated tests (a build pipeline would run `pytest` before building), and
an image scan for known vulnerabilities (for example Amazon ECR's scan on push).

## Development and production compared

| | Development | Production |
|---|---|---|
| Runs | on your PC, from the source files | in a container, from the image |
| Started by | `uvicorn ... --reload` | the image's `CMD`, without `--reload` |
| Packages live in | `.venv/` | the image |
| A code change | is picked up when you save | needs a new image |
| The secret comes from | `export JWT_SECRET=...` in your terminal | `-e JWT_SECRET=...`, or a Kubernetes Secret |
