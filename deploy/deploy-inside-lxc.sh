#!/bin/sh
# Runs inside the LXC: docker load, compose down/up, then waits for /healthz.
# The port guard ignores the app's own container so redeploys never abort on the
# port it already publishes.
set -e

TAG="${TAG:-1.0.0}"
APP_PORT="${APP_PORT:-4200}"
REMOTE_DIR="${REMOTE_DIR:-/opt/dok-uments}"
ARCHIVE="${ARCHIVE:-dok-uments-${TAG}.tar}"
APP_NAME="dok-uments"

cd "${REMOTE_DIR}"

if docker compose version >/dev/null 2>&1; then
  COMPOSE="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE="docker-compose"
else
  echo "docker compose is not installed in this LXC" >&2
  exit 1
fi

if [ ! -f "${ARCHIVE}" ]; then
  echo "missing ${REMOTE_DIR}/${ARCHIVE}" >&2
  exit 1
fi

# --- Port guard -----------------------------------------------------------
HOLDER=$(docker ps --format '{{.Names}} {{.Ports}}' 2>/dev/null \
  | grep ":${APP_PORT}->" \
  | awk '{print $1}' \
  | grep -v "^${APP_NAME}$" \
  | head -n 1 || true)
if [ -n "${HOLDER}" ]; then
  echo "Port ${APP_PORT} is already published by '${HOLDER}' in this LXC." >&2
  echo "  · wrong LXC?      rerun auto_deploy.sh --lxc <id>" >&2
  echo "  · port is taken?  rerun auto_deploy.sh --port 8095 (and update the Proxy Host)" >&2
  exit 1
fi

echo "==> Stopping the current version"
${COMPOSE} -f docker-compose-prod.yml down || true

echo "==> Loading ${ARCHIVE}"
docker load -i "${ARCHIVE}"

echo "==> Starting ${APP_NAME} (tag ${TAG}, port ${APP_PORT})"
TAG="${TAG}" APP_PORT="${APP_PORT}" ${COMPOSE} -f docker-compose-prod.yml up -d

echo "==> Waiting for the health probe"
I=0
STATUS="unknown"
while [ "${I}" -lt 40 ]; do
  STATUS=$(docker inspect --format '{{.State.Health.Status}}' "${APP_NAME}" 2>/dev/null || echo missing)
  [ "${STATUS}" = "healthy" ] && break
  I=$((I + 1))
  sleep 2
done

if [ "${STATUS}" != "healthy" ]; then
  echo "Container ${APP_NAME} is '${STATUS}' after 80 s. Last logs:" >&2
  docker logs --tail 80 "${APP_NAME}" >&2 || true
  exit 1
fi

docker image prune -f >/dev/null 2>&1 || true
echo "    health: healthy · http://127.0.0.1:${APP_PORT}/healthz"
echo "OK — Dok-uments ${TAG} deployed on port ${APP_PORT}"
