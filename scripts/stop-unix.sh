#!/bin/sh
set -eu

if ! docker container inspect pm-kanban >/dev/null 2>&1; then
  echo "pm-kanban is not running."
  exit 0
fi

docker stop pm-kanban
