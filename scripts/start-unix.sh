#!/bin/sh
set -eu

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env ]; then
  echo "Missing project-root .env file." >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Docker engine is unavailable." >&2
  exit 1
fi

if docker ps --filter "name=^/pm-kanban$" --format '{{.Names}}' | grep -qx pm-kanban; then
  if curl --fail --silent --max-time 2 http://127.0.0.1:8000/api/health >/dev/null; then
    echo "pm-kanban is already running at http://127.0.0.1:8000"
    exit 0
  fi
  echo "pm-kanban is running but not ready." >&2
  exit 1
fi

docker build --tag pm-kanban .
mkdir -p data
docker run --rm --detach \
  --user "$(id -u):$(id -g)" \
  --name pm-kanban \
  --publish 127.0.0.1:8000:8000 \
  --env-file "$ROOT_DIR/.env" \
  --mount "type=bind,source=$ROOT_DIR/data,target=/app/data" \
  pm-kanban

attempt=0
until curl --fail --silent --max-time 2 http://127.0.0.1:8000/api/health >/dev/null; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 30 ]; then
    echo "The app did not become ready; container logs follow:" >&2
    if ! docker logs pm-kanban; then
      echo "Unable to read container logs." >&2
    fi
    docker stop pm-kanban
    exit 1
  fi
  sleep 1
done

echo "pm-kanban started at http://127.0.0.1:8000"
