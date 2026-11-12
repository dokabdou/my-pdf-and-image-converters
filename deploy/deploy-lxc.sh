#!/bin/sh
# Runs on the Proxmox host. Receives the image archive and the compose file in
# /opt/dok-uments, pushes them into the LXC, then hands over to deploy-inside-lxc.sh.
#
# Called by auto_deploy.sh:
#   LXC_ID=120 TAG=1.0.0 APP_PORT=4200 REMOTE_DIR=/opt/dok-uments sh deploy-lxc.sh
set -e

LXC_ID="${LXC_ID:?LXC_ID is required}"
REMOTE_DIR="${REMOTE_DIR:-/opt/dok-uments}"
TAG="${TAG:-1.0.0}"
APP_PORT="${APP_PORT:-4200}"
ARCHIVE="${ARCHIVE:-dok-uments-${TAG}.tar}"

echo "==> LXC ${LXC_ID} · ${REMOTE_DIR} · tag ${TAG} · port ${APP_PORT}"

STATUS=$(pct status "${LXC_ID}" | awk '{print $2}')
if [ "${STATUS}" != "running" ]; then
  echo "    LXC ${LXC_ID} is ${STATUS}, starting it"
  pct start "${LXC_ID}"
  sleep 2
fi

pct exec "${LXC_ID}" -- mkdir -p "${REMOTE_DIR}"

for FILE in "${ARCHIVE}" docker-compose-prod.yml deploy-inside-lxc.sh; do
  if [ ! -f "${REMOTE_DIR}/${FILE}" ]; then
    echo "    missing ${REMOTE_DIR}/${FILE} on the host" >&2
    exit 1
  fi
  echo "    pushing ${FILE}"
  pct push "${LXC_ID}" "${REMOTE_DIR}/${FILE}" "${REMOTE_DIR}/${FILE}"
done

pct exec "${LXC_ID}" -- env \
  TAG="${TAG}" \
  APP_PORT="${APP_PORT}" \
  LXC_ID="${LXC_ID}" \
  REMOTE_DIR="${REMOTE_DIR}" \
  ARCHIVE="${ARCHIVE}" \
  sh "${REMOTE_DIR}/deploy-inside-lxc.sh"
