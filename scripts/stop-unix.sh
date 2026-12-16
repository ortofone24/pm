#!/bin/sh
set -eu

if ! docker info >/dev/null 2>&1; then
  echo "Docker engine is unavailable." >&2
  exit 1
fi

if ! docker container inspect pm-kanban >/dev/null 2>&1; then
  echo "pm-kanban is not running."
  exit 0
fi

docker stop pm-kanban
