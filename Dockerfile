# Stage 1: Build frontend
# The built files are plain JS/CSS, so this stage runs on the build machine's own
# architecture even when the image is built for another (arm64 under QEMU).
FROM --platform=$BUILDPLATFORM node:24-slim AS frontend-builder

ARG COMMIT_HASH=unknown

WORKDIR /build

COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci

COPY frontend/ ./
RUN VITE_COMMIT_HASH=${COMMIT_HASH} npm run build


# Stage 2: Python runtime
FROM python:3.14-slim

ARG COMMIT_HASH=unknown

WORKDIR /app

ENV COMMIT_HASH=${COMMIT_HASH}

# Install uv
COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /usr/local/bin/uv

# Copy dependency files first for layer caching
COPY pyproject.toml uv.lock ./

# Install dependencies (no dev/test deps)
RUN uv sync --frozen --no-dev

# Copy application code
COPY app/ ./app/

# Copy license attributions
COPY LICENSES.md ./

# Copy built frontend from first stage
COPY --from=frontend-builder /build/dist ./frontend/dist

# Create data directory for SQLite database
RUN mkdir -p /app/data

EXPOSE 8000

# `uv run` would sync the default groups (dev tools included) on every start,
# downloading ruff/pyright from the network. The venv is complete after the
# `uv sync --no-dev` above, so never sync at run time. The env var also covers
# compose files that override the command with a plain `uv run uvicorn ...`.
ENV UV_NO_SYNC=1

# Run the application (we retain root for max compatibility)
# app.serve is uvicorn with exit code 0 after a clean stop in Home Assistant add-on mode.
CMD ["uv", "run", "--no-sync", "python", "-m", "app.serve", "app.asgi:app", "--host", "0.0.0.0", "--port", "8000"]
