#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf 'ERROR: %s\n' "$1" >&2
  exit 1
}

command -v docker >/dev/null 2>&1 || fail "docker is not installed"
docker info >/dev/null 2>&1 || fail "docker is unavailable; run as a user with Docker access"
docker compose version >/dev/null 2>&1 || fail "docker compose is unavailable"

BACKEND_CONTAINER=concepttree-backend
FRONTEND_CONTAINER=concepttree-frontend
PROJECT_DIR=$(docker inspect "$BACKEND_CONTAINER" --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' 2>/dev/null || true)
[ -n "$PROJECT_DIR" ] || fail "concepttree-backend was not found; refusing to guess the deployment directory"
[ -d "$PROJECT_DIR" ] || fail "deployment directory does not exist: $PROJECT_DIR"
case "$PROJECT_DIR" in
  /|/etc|/usr|/var|/home|/opt|/srv|/root) fail "unsafe deployment directory: $PROJECT_DIR" ;;
esac

COMPOSE_FILE="$PROJECT_DIR/docker-compose.yml"
[ -f "$COMPOSE_FILE" ] || fail "docker-compose.yml is missing from $PROJECT_DIR"
grep -q 'container_name:[[:space:]]*concepttree-backend' "$COMPOSE_FILE" || fail "backend identity check failed"
grep -q 'container_name:[[:space:]]*concepttree-frontend' "$COMPOSE_FILE" || fail "frontend identity check failed"
docker inspect "$FRONTEND_CONTAINER" >/dev/null 2>&1 || fail "concepttree-frontend was not found"

preflight() {
  printf 'LearningMaster directory: %s\n' "$PROJECT_DIR"
  printf 'Environment file: '
  if [ -f "$PROJECT_DIR/.env" ]; then printf '.env will be preserved\n'; else printf 'no .env found; compose environment must already be configured\n'; fi
  printf '\nTarget containers:\n'
  docker ps -a --filter "name=^/${BACKEND_CONTAINER}$" --filter "name=^/${FRONTEND_CONTAINER}$" --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
  printf '\nOther running containers (read-only inventory):\n'
  docker ps --format '{{.Names}}' | while read -r name; do
    case "$name" in "$BACKEND_CONTAINER"|"$FRONTEND_CONTAINER") ;; *) printf '%s\n' "$name" ;; esac
  done
  printf '\nDisk space:\n'
  df -h "$PROJECT_DIR"
}

deploy() {
  command -v curl >/dev/null 2>&1 || fail "curl is required for health checks"
  local archive="${1:-}"
  [ -f "$archive" ] || fail "release archive not found: $archive"
  local timestamp staging backup_dir
  timestamp=$(date +%Y%m%d-%H%M%S)
  staging=$(mktemp -d /tmp/learningmaster-release.XXXXXX)
  trap "rm -rf -- '$staging'" EXIT

  tar -xzf "$archive" -C "$staging"
  [ -d "$staging/backend" ] || fail "release backend directory is missing"
  [ -d "$staging/frontend" ] || fail "release frontend directory is missing"
  [ -f "$staging/docker-compose.yml" ] || fail "release docker-compose.yml is missing"
  grep -q 'container_name:[[:space:]]*concepttree-backend' "$staging/docker-compose.yml" || fail "release backend identity check failed"
  grep -q 'container_name:[[:space:]]*concepttree-frontend' "$staging/docker-compose.yml" || fail "release frontend identity check failed"

  backup_dir="$PROJECT_DIR/.deploy-backups/$timestamp"
  mkdir -p "$backup_dir"
  printf 'Backing up only LearningMaster to %s\n' "$backup_dir"
  tar -czf "$backup_dir/source-before.tar.gz" \
    --exclude='backend/.env' --exclude='backend/.venv' --exclude='backend/**/__pycache__' \
    --exclude='frontend/.env' --exclude='frontend/node_modules' --exclude='frontend/.npm-cache' \
    -C "$PROJECT_DIR" backend frontend docker-compose.yml
  docker inspect "$BACKEND_CONTAINER" "$FRONTEND_CONTAINER" > "$backup_dir/containers-before.json"
  docker ps --format '{{.Names}}' | sort > "$backup_dir/running-containers-before.txt"

  cp -a "$staging/backend/." "$PROJECT_DIR/backend/"
  cp -a "$staging/frontend/." "$PROJECT_DIR/frontend/"
  cp "$staging/docker-compose.yml" "$COMPOSE_FILE"

  cd "$PROJECT_DIR"
  printf 'Building only backend and frontend.\n'
  docker compose build backend frontend
  printf 'Recreating only backend and frontend; postgres and other services are not dependencies of this operation.\n'
  docker compose up -d --no-deps backend frontend

  printf 'Waiting for backend health.\n'
  local healthy=false
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 5 http://127.0.0.1:8000/health >/dev/null 2>&1; then
      healthy=true
      break
    fi
    sleep 2
  done
  if [ "$healthy" != true ]; then
    docker logs --tail 80 "$BACKEND_CONTAINER" >&2 || true
    fail "backend health check failed; backup is available at $backup_dir"
  fi
  curl -fsS --max-time 10 http://127.0.0.1:18080/ >/dev/null || fail "frontend check failed; backup is available at $backup_dir"

  printf '\nDeployment succeeded. Target containers:\n'
  docker ps --filter "name=^/${BACKEND_CONTAINER}$" --filter "name=^/${FRONTEND_CONTAINER}$" --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
  printf 'Backup: %s\n' "$backup_dir"
}

case "${1:-preflight}" in
  preflight) preflight ;;
  deploy) deploy "${2:-}" ;;
  *) fail "usage: bash deploy-learningmaster.sh preflight | deploy /path/to/release.tar.gz" ;;
esac
