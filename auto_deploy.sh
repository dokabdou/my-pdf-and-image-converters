#!/usr/bin/env sh
# =============================================================================
# Dok-uments — one-command deployment (Windows → Proxmox → LXC → Nginx Proxy Manager)
#
#   sh auto_deploy.sh                        deploys (LXC required, port 4200)
#   sh auto_deploy.sh --lxc 120 --tag 1.0.0  first deployment to LXC 120
#   sh auto_deploy.sh --check                checks docker + SSH, then stops
#   sh auto_deploy.sh --tag 1.0.1            new image tag
#   sh auto_deploy.sh --port 8095            if 4200 is already taken in the LXC
#   sh auto_deploy.sh --ssh-port 22          another ssh port
#   sh auto_deploy.sh --help                 all the options
#
# Pipeline (same as the playbook in DEPLOYMENT-GUIDE):
#   1. checks (docker, ssh/scp, SSH port probe without a password)
#   2. docker build (unit tests + client build + in-image self-test)
#   3. local container test: /healthz, version, capabilities and a real
#      PDF→JPG + ICO + HTML→PDF conversion inside the built image
#   4. docker save → dist/dok-uments-<tag>.tar
#   5. scp + pct push → /opt/dok-uments inside the LXC
#   6. docker load + compose up -d, wait for healthy
#
# Credentials: three Proxmox passwords (mkdir, scp, exec). Remove them with
#   ssh-keygen -t ed25519 && ssh-copy-id -p 2222 root@192.168.1.55
# or: sh auto_deploy.sh --setup-key
# =============================================================================
set -e

PROXMOX_HOST="${PROXMOX_HOST:-root@192.168.1.55}"
SSH_PORT="${SSH_PORT:-2222}"
LXC_ID="${LXC_ID:-}"
REMOTE_DIR="${REMOTE_DIR:-/opt/dok-uments}"
TAG="${TAG:-1.0.0}"
APP_PORT="${APP_PORT:-4200}"
SUBDOMAIN="${SUBDOMAIN:-dok-uments}"
DOMAIN="${DOMAIN:-abdoudiallo.fr}"
APP_NAME="dok-uments"
CHECK_ONLY="${CHECK_ONLY:-no}"
LOCAL_TEST="${LOCAL_TEST:-yes}"
TEST_PORT="${TEST_PORT:-18080}"
SETUP_KEY="${SETUP_KEY:-no}"
NO_CACHE="${NO_CACHE:-no}"
SKIP_BUILD_SELFTEST="${SKIP_BUILD_SELFTEST:-no}"

if [ -z "${SSH_BIN:-}" ]; then
  if [ -x /usr/bin/ssh ]; then SSH_BIN=/usr/bin/ssh; else SSH_BIN=ssh; fi
fi
if [ -z "${SCP_BIN:-}" ]; then
  if [ -x /usr/bin/scp ]; then SCP_BIN=/usr/bin/scp; else SCP_BIN=scp; fi
fi

usage() {
  cat <<'AIDE'
Dok-uments — build, test, ship and deploy the image to the LXC.

  sh auto_deploy.sh [options]

Options:
  --check                   checks docker + SSH, then stops (no build)
  --setup-key               installs the public key on the Proxmox host
  --no-cache                ignores the Docker build cache
  --skip-build-selftest     builds without the in-image Chromium self-test
  --tag <tag>               image tag                          (default 1.0.0)
  --port <port>             port published in the LXC           (default 4200)
  --ssh-port <port>         ssh port of the Proxmox host        (default 2222)
  --lxc <id>                target LXC container                (required, no default)
  --host <user@host>        Proxmox host                        (default root@192.168.1.55)
  --remote-dir <path>       remote directory                    (default /opt/dok-uments)
  --subdomain <name>        public subdomain                    (default dok-uments)
  --domain <domain>         public domain                       (default abdoudiallo.fr)
  --no-local-test           skips the local container test
  -h, --help                shows this help

Examples:
  sh auto_deploy.sh --lxc 120 --tag 1.0.0
  sh auto_deploy.sh --lxc 120 --tag 1.0.1
  sh auto_deploy.sh --check
  sh auto_deploy.sh --lxc 120 --port 8095

Environment-variable equivalents: PROXMOX_HOST, SSH_PORT, LXC_ID, REMOTE_DIR,
TAG, APP_PORT, SUBDOMAIN, DOMAIN, LOCAL_TEST, TEST_PORT, NO_CACHE,
SKIP_BUILD_SELFTEST, SSH_BIN, SCP_BIN.
AIDE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --check) CHECK_ONLY="yes" ;;
    --setup-key) SETUP_KEY="yes" ;;
    --no-cache) NO_CACHE="yes" ;;
    --skip-build-selftest) SKIP_BUILD_SELFTEST="yes" ;;
    --tag) shift; TAG="${1:?--tag expects a value}" ;;
    --port|--app-port) shift; APP_PORT="${1:?--port expects a value}" ;;
    --ssh-port) shift; SSH_PORT="${1:?--ssh-port expects a value}" ;;
    --lxc) shift; LXC_ID="${1:?--lxc expects a value}" ;;
    --host) shift; PROXMOX_HOST="${1:?--host expects a value}" ;;
    --remote-dir) shift; REMOTE_DIR="${1:?--remote-dir expects a value}" ;;
    --subdomain) shift; SUBDOMAIN="${1:?--subdomain expects a value}" ;;
    --domain) shift; DOMAIN="${1:?--domain expects a value}" ;;
    --no-local-test) LOCAL_TEST="no" ;;
    -h|--help) usage; exit 0 ;;
    -*) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
    *) echo "Unexpected argument: $1 (options only, see --help)" >&2; exit 1 ;;
  esac
  shift
done

if [ "$SETUP_KEY" = "yes" ]; then
  echo "Copying the public key to $PROXMOX_HOST (port $SSH_PORT)."
  if command -v ssh-copy-id >/dev/null 2>&1; then
    ssh-copy-id -p "$SSH_PORT" "$PROXMOX_HOST"
  else
    PUB=$(ls "$HOME"/.ssh/*.pub 2>/dev/null | head -n 1)
    [ -n "$PUB" ] || { echo "No public key found. Generate one first: ssh-keygen -t ed25519" >&2; exit 1; }
    "$SSH_BIN" -p "$SSH_PORT" "$PROXMOX_HOST" "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && echo 'key installed'" < "$PUB"
  fi
  exit 0
fi

ROOT_DIR=$(cd "$(dirname "$0")" && pwd)
cd "$ROOT_DIR"
IMAGE="${APP_NAME}:${TAG}"
ARCHIVE="${APP_NAME}-${TAG}.tar"

banner() { printf '\n=== %s\n' "$1"; }

banner "1/6 Checks"
command -v docker >/dev/null 2>&1 || { echo "docker was not found in the PATH." >&2; exit 1; }
command -v "$SCP_BIN" >/dev/null 2>&1 || { echo "scp was not found (OpenSSH). Install Git for Windows, or set SCP_BIN." >&2; exit 1; }
command -v "$SSH_BIN" >/dev/null 2>&1 || { echo "ssh was not found (OpenSSH). Install Git for Windows, or set SSH_BIN." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "The Docker daemon is not responding: start Docker Desktop." >&2; exit 1; }
echo "    docker OK · target $PROXMOX_HOST:$SSH_PORT · tag $TAG · port $APP_PORT"
if [ -n "$LXC_ID" ]; then
  echo "    LXC $LXC_ID · remote directory $REMOTE_DIR"
else
  echo "    LXC: not set (pass --lxc <id> for the deployment)"
fi

PROBE=$("$SSH_BIN" -p "$SSH_PORT" -o ConnectTimeout=8 -o BatchMode=yes -o PreferredAuthentications=none "$PROXMOX_HOST" true 2>&1 || true)
case "$PROBE" in
  *"Permission denied"*)
    echo "    SSH reachable on port $SSH_PORT"
    ;;
  *)
    echo "    ! SSH unreachable at $PROXMOX_HOST (port $SSH_PORT)" >&2
    echo "      response: $(printf '%s' "$PROBE" | head -n 1)" >&2
    echo "      · sshd on another port ?  sh auto_deploy.sh --ssh-port 22" >&2
    echo "      · host changed ?          sh auto_deploy.sh --host root@10.0.0.5" >&2
    echo "      · first connection ?      ssh -p $SSH_PORT $PROXMOX_HOST" >&2
    exit 1
    ;;
esac

if [ "$CHECK_ONLY" = "yes" ]; then
  echo "    --check: checks completed, stopping before the build."
  exit 0
fi

if [ -z "$LXC_ID" ]; then
  echo "" >&2
  echo "The target LXC is required for a deployment (there is no safe default)." >&2
  echo "  sh auto_deploy.sh --lxc <LXC_ID> --tag $TAG" >&2
  echo "  (create it first with features nesting=1,keyctl=1, then install Docker)" >&2
  exit 1
fi

banner "2/6 Building the image $IMAGE"
BUILD_ARGS=""
[ "$NO_CACHE" = "yes" ] && BUILD_ARGS="--no-cache"
[ "$SKIP_BUILD_SELFTEST" = "yes" ] && BUILD_ARGS="$BUILD_ARGS --build-arg SKIP_SELFTEST=1"
# shellcheck disable=SC2086
docker build $BUILD_ARGS --build-arg "VERSION=$TAG" -t "$IMAGE" -t "${APP_NAME}:latest" .
echo "    image built (unit tests + client build + in-image self-test passed)"

banner "3/6 Local container test"
if [ "$LOCAL_TEST" = "no" ]; then
  echo "    skipped (--no-local-test)"
elif ! command -v curl >/dev/null 2>&1; then
  echo "    skipped: curl is missing from this shell"
else
  docker rm -f "${APP_NAME}-selftest" >/dev/null 2>&1 || true
  docker volume rm "${APP_NAME}-selftest-data" >/dev/null 2>&1 || true
  CID=$(docker run -d --name "${APP_NAME}-selftest" \
    --read-only --tmpfs /tmp:rw,size=512m \
    -v "${APP_NAME}-selftest-data:/data" \
    -e "DOKUMENTS_VERSION=$TAG" \
    -p "127.0.0.1:${TEST_PORT}:8080" \
    "$IMAGE")
  cleanup_test() {
    docker rm -f "$CID" >/dev/null 2>&1 || true
    docker volume rm "${APP_NAME}-selftest-data" >/dev/null 2>&1 || true
  }
  trap cleanup_test EXIT INT TERM

  HEALTHY="no"
  i=0
  while [ "$i" -lt 30 ]; do
    if curl -fsS "http://127.0.0.1:${TEST_PORT}/healthz" >/dev/null 2>&1; then
      HEALTHY="yes"
      break
    fi
    i=$((i + 1))
    sleep 1
  done

  if [ "$HEALTHY" != "yes" ]; then
    echo "    FAILURE: /healthz does not answer on 127.0.0.1:${TEST_PORT}" >&2
    docker logs --tail 60 "$CID" >&2 || true
    exit 1
  fi
  echo "    /healthz 200 OK"

  VERSION_JSON=$(curl -fsS "http://127.0.0.1:${TEST_PORT}/api/health")
  case "$VERSION_JSON" in
    *"\"version\":\"$TAG\""*) echo "    version reported: $TAG" ;;
    *) echo "    FAILURE: the image does not report version $TAG ($VERSION_JSON)" >&2; exit 1 ;;
  esac

  CAPS=$(curl -fsS "http://127.0.0.1:${TEST_PORT}/api/capabilities")
  for ENGINE in poppler magick chrome sharp tesseract mutool; do
    case "$CAPS" in
      *"\"$ENGINE\":{\"available\":true"*) echo "    $ENGINE available" ;;
      *) echo "    FAILURE: $ENGINE is not available in the image" >&2; echo "    $CAPS" >&2; exit 1 ;;
    esac
  done

  echo "    running the in-container conversion self-test"
  docker exec "$CID" python scripts/selftest.py --require-chrome
  cleanup_test
  trap - EXIT INT TERM
  echo "    local container test passed"
fi

banner "4/6 Exporting the image"
mkdir -p dist
docker save "$IMAGE" -o "dist/$ARCHIVE"
ls -lh "dist/$ARCHIVE" | sed 's/^/    /'

banner "5/6 Sending to $PROXMOX_HOST:$REMOTE_DIR"
"$SSH_BIN" -p "$SSH_PORT" "$PROXMOX_HOST" "mkdir -p '$REMOTE_DIR'"
FILES="dist/$ARCHIVE deploy/docker-compose-prod.yml deploy/deploy-lxc.sh deploy/deploy-inside-lxc.sh"
# shellcheck disable=SC2086
"$SCP_BIN" -P "$SSH_PORT" $FILES "$PROXMOX_HOST:$REMOTE_DIR/"

banner "6/6 pct push into LXC $LXC_ID, docker load and restart"
"$SSH_BIN" -p "$SSH_PORT" "$PROXMOX_HOST" \
  "LXC_ID='$LXC_ID' REMOTE_DIR='$REMOTE_DIR' TAG='$TAG' APP_PORT='$APP_PORT' ARCHIVE='$ARCHIVE' sh '$REMOTE_DIR/deploy-lxc.sh'"

cat <<FIN

    image          : $IMAGE
    archive        : dist/$ARCHIVE
    LXC container  : $LXC_ID  (directory $REMOTE_DIR)
    published port : $APP_PORT → 8080 in the LXC
    public URL     : https://$SUBDOMAIN.$DOMAIN

    ONE-TIME ROUTING (if not done yet):
      1. Cloudflare · Zero Trust → Networks → Tunnels → Proxmox-Server
         → Add route → Published application
             Subdomain : $SUBDOMAIN
             Domain    : $DOMAIN
             Service   : http://10.10.10.7:80        (like every other route)
      2. Nginx Proxy Manager (10.10.10.7:81)
         → Hosts → Proxy Hosts → Add Proxy Host
             Domain Names          : $SUBDOMAIN.$DOMAIN
             Scheme                : http
             Forward Hostname / IP : 10.10.10.$LXC_ID
             Forward Port          : $APP_PORT
             Block Common Exploits : on
             Websockets Support    : off
         Advanced tab: paste deploy/nginx/advanced.conf (client_max_body_size 300m)
         SSL tab: Request a new certificate, Force SSL, HTTP/2, Save.

    logs / stop:
      pct enter $LXC_ID
      cd $REMOTE_DIR
      docker compose -f docker-compose-prod.yml logs -f web
      docker compose -f docker-compose-prod.yml down
FIN
