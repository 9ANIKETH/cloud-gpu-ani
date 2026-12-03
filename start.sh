#!/usr/bin/env bash
# Build and run the whole Cloud-GPU stack with one command.
#
#   ./start.sh                 # auto: Kubernetes if reachable, else Docker Compose
#   ./start.sh --target k8s    # Kubernetes only
#   ./start.sh --target compose
#   ./start.sh --runtime all   # also build CPU/GPU/CUDA sandbox images
#   ./start.sh --down
#
# Kubernetes here runs inside Docker (Docker Desktop single-node cluster or
# kind/k3d), which is why the locally built images are reused without a registry.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

NAMESPACE="cloud-gpu"
SECRET_NAME="cloud-gpu-secrets"
CREDENTIALS_FILE="$ROOT/infrastructure/k8s/.admin-credentials"

TARGET="auto"
RUNTIME="auto"
SKIP_BUILD=0
RECREATE=0
DOWN=0

usage() {
  sed -n '2,13p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target|-t) TARGET="${2:?}"; shift 2 ;;
    --runtime|-r) RUNTIME="${2:?}"; shift 2 ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --recreate) RECREATE=1; shift ;;
    --down) DOWN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

case "$TARGET" in auto|compose|k8s) ;; *) echo "--target must be auto|compose|k8s" >&2; exit 2 ;; esac
case "$RUNTIME" in auto|none|cpu|gpu|cuda|all) ;; *) echo "--runtime must be auto|none|cpu|gpu|cuda|all" >&2; exit 2 ;; esac

step() { printf '\n\033[36m==> %s\033[0m\n' "$1"; }
ok() { printf '    \033[32m%s\033[0m\n' "$1"; }
warn() { printf '    \033[33m%s\033[0m\n' "$1"; }
die() { printf '\n\033[31mERROR: %s\033[0m\n' "$1" >&2; exit 1; }

random_string() {
  LC_ALL=C tr -dc 'a-zA-Z0-9' < /dev/urandom | head -c "$1"
}

check_docker() {
  step "Checking Docker"
  command -v docker >/dev/null 2>&1 || die "docker is not on PATH."
  docker version --format '{{.Server.Version}}' >/dev/null 2>&1 \
    || die "Docker daemon is not reachable. Start Docker Desktop / dockerd."
  ok "Docker daemon is up."
}

init_env_file() {
  [[ -f .env ]] && return 0
  step "Creating .env from .env.example"
  local secret password
  secret="$(random_string 64)"
  password="Admin-$(random_string 18)!9"
  sed -e "s|^LGC_SECRET_KEY=.*$|LGC_SECRET_KEY=${secret}|" \
      -e "s|^LGC_ADMIN_PASSWORD=.*$|LGC_ADMIN_PASSWORD=${password}|" \
      .env.example > .env
  ok ".env created with generated LGC_SECRET_KEY and LGC_ADMIN_PASSWORD."
}

image_exists() {
  docker image inspect "$1" >/dev/null 2>&1
}

build_images() {
  if [[ "$SKIP_BUILD" -eq 1 ]]; then
    step "Skipping image build (--skip-build)"
    return 0
  fi
  step "Building backend image"
  docker build -t cloud-gpu-backend:local -t lucas-gpu-cloud-backend:latest -f backend/Dockerfile .
  step "Building frontend image"
  docker build -t cloud-gpu-frontend:local -t lucas-gpu-cloud-frontend:latest -f frontend/Dockerfile .

  local targets=()
  case "$RUNTIME" in
    none) ;;
    auto) image_exists lgc-runtime-cpu:latest || targets=(cpu) ;;
    cpu) targets=(cpu) ;;
    gpu) targets=(gpu) ;;
    cuda) targets=(cuda) ;;
    all) targets=(cpu gpu cuda) ;;
  esac
  local name
  for name in "${targets[@]}"; do
    step "Building sandbox runtime lgc-runtime-${name}:latest (may download a lot)"
    docker build -t "lgc-runtime-${name}:latest" -f "gpu-runtime/docker/Dockerfile.${name}" gpu-runtime
  done
}

k8s_available() {
  command -v kubectl >/dev/null 2>&1 || return 1
  kubectl cluster-info --request-timeout=8s >/dev/null 2>&1
}

compose_env() {
  # The Docker daemon resolves job bind mounts on the host, so the scheduler
  # needs the host path of ./storage. Exported values override .env without
  # rewriting the user's secrets.
  local storage="$ROOT/storage"
  # Under Git Bash / MSYS the daemon wants "C:/..." rather than "/c/...".
  if command -v cygpath >/dev/null 2>&1; then
    storage="$(cygpath -m "$storage")"
  fi
  export LGC_HOST_STORAGE_DIR="$storage"
  if [[ -S /var/run/docker.sock ]]; then
    export DOCKER_GID="$(stat -c '%g' /var/run/docker.sock 2>/dev/null || echo 999)"
  fi
}

wait_container() {
  local name="$1" deadline=$((SECONDS + 300)) state
  while (( SECONDS < deadline )); do
    state="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$name" 2>/dev/null || true)"
    case "$state" in
      healthy|running) return 0 ;;
      unhealthy|exited|dead) return 1 ;;
    esac
    sleep 3
  done
  return 1
}

assert_port_available() {
  local port="$1" service="$2" pid=""
  command -v netstat >/dev/null 2>&1 || return 0
  pid="$(netstat -ano 2>/dev/null | awk -v p=":$port" '$1 == "TCP" && $2 ~ p"$" && $4 == "LISTENING" { print $5; exit }')"
  [[ -z "$pid" ]] && return 0
  local name=""
  if command -v powershell >/dev/null 2>&1; then
    name="$(powershell -NoProfile -Command "(Get-Process -Id $pid -ErrorAction SilentlyContinue).ProcessName" 2>/dev/null | tr -d '\r')"
  fi
  case "$name" in
    docker*|com.docker*|vpnkit*) return 0 ;;
  esac
  die "Port $port (needed by $service) is already in use by PID $pid $name.
Stop that process and re-run, e.g.  kill $pid  (or Stop-Process -Id $pid on Windows)."
}

deploy_compose() {
  assert_port_available 8000 "the backend API"
  assert_port_available 8080 "the dashboard"
  compose_env
  step "Starting Docker Compose stack"
  if [[ "$RECREATE" -eq 1 ]]; then
    docker compose up -d --build --force-recreate
  else
    docker compose up -d --build
  fi

  step "Waiting for services to become healthy"
  if ! wait_container lgc-backend; then
    local logs
    logs="$(docker compose logs --tail 80 backend 2>&1 || true)"
    if grep -q 'disk I/O error' <<<"$logs"; then
      warn "SQLite could not take a WAL lock on storage/lucas.db."
      warn "A host-native backend (python -m uvicorn app.main:app ...) is probably still"
      warn "running against the same file. Stop it, then re-run: ./start.sh"
    fi
    printf '%s\n' "$logs"
    die "Backend did not become healthy."
  fi
  ok "backend healthy"
  wait_container lgc-frontend || { docker compose logs --tail 60 frontend; die "Frontend did not become healthy."; }
  ok "frontend healthy"

  step "Stack is running"
  docker compose ps
  printf '\n    \033[32mDashboard: http://127.0.0.1:8080/login\033[0m\n'
  printf '    \033[32mAPI docs:  http://127.0.0.1:8000/docs\033[0m\n'
  printf '    Logs:      docker compose logs -f\n'
  printf '    Stop:      ./start.sh --down\n\n'
  [[ -f .env ]] && warn "Admin credentials are in .env (LGC_ADMIN_EMAIL / LGC_ADMIN_PASSWORD)."
}

ensure_k8s_secret() {
  if kubectl -n "$NAMESPACE" get secret "$SECRET_NAME" >/dev/null 2>&1; then
    ok "Reusing existing secret $SECRET_NAME."
    return 0
  fi
  step "Creating Kubernetes secret $SECRET_NAME"
  local email="admin@lucasgpu.cloud"
  local password="Admin-$(random_string 18)!9"
  local secret_key
  secret_key="$(random_string 64)"
  kubectl -n "$NAMESPACE" create secret generic "$SECRET_NAME" \
    --from-literal=LGC_SECRET_KEY="$secret_key" \
    --from-literal=LGC_ADMIN_EMAIL="$email" \
    --from-literal=LGC_ADMIN_PASSWORD="$password" \
    --dry-run=client -o yaml | kubectl apply -f -
  printf 'LGC_ADMIN_EMAIL=%s\nLGC_ADMIN_PASSWORD=%s\n' "$email" "$password" > "$CREDENTIALS_FILE"
  ok "Credentials saved to infrastructure/k8s/.admin-credentials (not for commit)."
}

deploy_k8s() {
  step "Deploying to Kubernetes"
  kubectl apply -f infrastructure/k8s/namespace.yaml >/dev/null
  ensure_k8s_secret
  kubectl apply -k infrastructure/k8s

  if [[ "$RECREATE" -eq 1 ]]; then
    kubectl -n "$NAMESPACE" rollout restart deployment/redis deployment/backend deployment/frontend >/dev/null
  fi

  step "Waiting for rollouts"
  local deployment
  for deployment in redis backend frontend; do
    kubectl -n "$NAMESPACE" rollout status "deployment/$deployment" --timeout=300s \
      || { kubectl -n "$NAMESPACE" describe pods -l "app=cloud-gpu-$deployment"; die "Deployment $deployment did not become ready."; }
  done

  step "Cluster state"
  kubectl -n "$NAMESPACE" get pods,svc

  local node_port
  node_port="$(kubectl -n "$NAMESPACE" get svc frontend -o jsonpath='{.spec.ports[0].nodePort}' 2>/dev/null || true)"
  [[ -n "$node_port" ]] || node_port=30080

  printf '\n    \033[32mDashboard: http://localhost:%s/login\033[0m\n' "$node_port"
  printf '    \033[32mAPI:       http://localhost:%s/api/health\033[0m\n' "$node_port"
  printf '    Logs:      kubectl -n %s logs deploy/backend -f\n' "$NAMESPACE"
  printf '    Stop:      ./start.sh --down\n'

  if [[ -f "$CREDENTIALS_FILE" ]]; then
    printf '\n    \033[32mBootstrap admin: %s / %s\033[0m\n' \
      "$(sed -n 's/^LGC_ADMIN_EMAIL=//p' "$CREDENTIALS_FILE")" \
      "$(sed -n 's/^LGC_ADMIN_PASSWORD=//p' "$CREDENTIALS_FILE")"
  else
    warn "Existing cluster secret reused; see the secret in $NAMESPACE for the password."
  fi
  printf '\n'
  warn "Kubernetes pods do not inherit the host GPU. Telemetry may show 'No GPU' and GPU"
  warn "jobs stay queued until the NVIDIA device plugin / /dev/dxg mounts are configured"
  warn "(see infrastructure/k8s/README.md). CPU jobs still run."
}

check_docker

if [[ "$DOWN" -eq 1 ]]; then
  if [[ "$TARGET" == "k8s" ]] || { [[ "$TARGET" == "auto" ]] && k8s_available; }; then
    step "Deleting namespace $NAMESPACE"
    kubectl delete namespace "$NAMESPACE" --ignore-not-found
    warn "hostPath storage at /var/lib/cloud-gpu/storage is left in place."
  fi
  if [[ "$TARGET" != "k8s" ]]; then
    step "Stopping Docker Compose stack"
    docker compose down
  fi
  exit 0
fi

init_env_file
build_images

USE_K8S=0
case "$TARGET" in
  k8s) USE_K8S=1 ;;
  compose) USE_K8S=0 ;;
  auto) k8s_available && USE_K8S=1 || USE_K8S=0 ;;
esac

if [[ "$USE_K8S" -eq 1 ]] && ! k8s_available; then
  if [[ "$TARGET" == "k8s" ]]; then
    die "Kubernetes is not reachable. Enable it once in Docker Desktop:
Settings -> Kubernetes -> Enable Kubernetes -> Apply & restart.
Then re-run: ./start.sh --target k8s"
  fi
  warn "No Kubernetes cluster found; using Docker Compose instead."
  USE_K8S=0
fi

if [[ "$USE_K8S" -eq 1 ]]; then
  ok "Kubernetes cluster is reachable."
  deploy_k8s
else
  deploy_compose
fi
