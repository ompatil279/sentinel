FROM python:3.12-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.13.15 /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

FROM python:3.12-slim
WORKDIR /app
COPY --from=build /app/.venv .venv
COPY services/api-gateway/gateway services/api-gateway/gateway
COPY databases/migrations databases/migrations
ENV PYTHONPATH=/app/services/api-gateway PATH="/app/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1
USER 10001:10001
EXPOSE 8000
CMD ["uvicorn","gateway.main:app","--host","0.0.0.0","--no-access-log"]
