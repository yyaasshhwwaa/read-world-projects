# Build flow for Python: no compile step. Install the packages, copy the code, run it.
FROM python:3.12-slim

# Print logs immediately, don't write .pyc files, don't keep pip's download cache in the image.
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_ROOT_USER_ACTION=ignore

WORKDIR /app

# 1. Packages first. Docker caches each step, so this slow step only runs again when requirements.txt changes.
COPY requirements.txt .
RUN pip install -r requirements.txt

# 2. Then the code.
COPY app ./app

# 3. Run as a normal user instead of root.
RUN useradd --uid 10001 --no-create-home appuser
USER 10001

EXPOSE 8000
# --no-access-log: our own middleware in app/main.py already logs each request, with its request ID.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
