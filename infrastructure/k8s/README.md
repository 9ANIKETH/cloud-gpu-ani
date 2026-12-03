# Cloud-GPU on Kubernetes

Single-node Kubernetes deployment for the full stack:

- `redis` — queue index (the SQLite database remains the source of truth)
- `backend` — FastAPI control plane on `backend:8000`
- `frontend` — nginx serving the dashboard and proxying `/api` and `/ws` on NodePort `30080`

## Prerequisite: enable Kubernetes

This machine currently has Docker Desktop's Kubernetes cluster **disabled**.
No script can toggle it, so do this once:

1. Open **Docker Desktop → Settings → Kubernetes**.
2. Tick **Enable Kubernetes**, choose the `kind` provisioner, then **Apply & restart**.
3. Wait until Docker Desktop shows Kubernetes as running:

```powershell
kubectl cluster-info
kubectl get nodes
```

## One-command deploy

From the repository root, after the images are built (or letting the launcher
build them):

```powershell
.\start.ps1 -Target k8s      # Windows
./start.sh --target k8s      # Linux / macOS / WSL
```

The launcher creates the namespace and `cloud-gpu-secrets` (random secret key
and admin password, saved to `.admin-credentials`, which is gitignored), applies
the kustomisation, waits for all three rollouts and prints the dashboard URL and
admin credentials. `-SkipBuild` / `--skip-build` reuses existing images.

To do the steps manually instead, see below.

## Build the images

Build from the repository root. Both commands have already been run once in this
workspace; rerun after code changes.

```powershell
docker build -t cloud-gpu-backend:local -f backend/Dockerfile .
docker build -t cloud-gpu-frontend:local -f frontend/Dockerfile .
```

Docker Desktop Kubernetes reuses the local Docker image store. If your cluster is
kind/k3d instead, load the images:

```powershell
kind load docker-image cloud-gpu-backend:local cloud-gpu-frontend:local
# or
k3d image import cloud-gpu-backend:local cloud-gpu-frontend:local
```

## Create the runtime secret

The Deployment reads `LGC_SECRET_KEY` and `LGC_ADMIN_PASSWORD` from
`cloud-gpu-secrets`. Generate them locally; never commit them.

```powershell
$SECRET_KEY = -join ((48..57)+(65..90)+(97..122) | Get-Random -Count 64 | ForEach-Object {[char]$_})
$ADMIN_PASSWORD = "Admin-" + (-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 18 | ForEach-Object {[char]$_})) + "!9"

kubectl apply -f infrastructure/k8s/namespace.yaml
kubectl -n cloud-gpu create secret generic cloud-gpu-secrets `
  --from-literal=LGC_SECRET_KEY="$SECRET_KEY" `
  --from-literal=LGC_ADMIN_PASSWORD="$ADMIN_PASSWORD" `
  --dry-run=client -o yaml | kubectl apply -f -

Write-Host "Admin password: $ADMIN_PASSWORD"
```

## Deploy

```powershell
kubectl apply -k infrastructure/k8s

kubectl -n cloud-gpu rollout status deployment/redis
kubectl -n cloud-gpu rollout status deployment/backend
kubectl -n cloud-gpu rollout status deployment/frontend

kubectl -n cloud-gpu get pods,svc
```

Open **http://localhost:30080/login**.

Demo accounts (development config):

| Role | Email | Password |
| --- | --- | --- |
| Client | `client@lucas.internal` | `ClientPass123!` |
| Admin | `admin@lucas.internal` | `AdminPass123!` |

The bootstrap administrator is `admin@lucasgpu.cloud` with the password printed
above.

## What the manifests configure

- **Storage** — `hostPath: /var/lib/cloud-gpu/storage` mounted at `/storage`.
  `LGC_HOST_STORAGE_DIR` points at the same host path so sibling job containers
  can bind-mount it through the node Docker daemon.
- **Docker socket** — `hostPath: /var/run/docker.sock`, used by the scheduler to
  launch isolated job containers. An init container fixes the socket and storage
  permissions for uid `10001`.
- **Database** — SQLite at `/storage/lucas.db`; Redis is reachable at
  `redis://redis:6379/0`.
- **Frontend** — nginx proxies `/api` and `/ws` to the `backend` Service. The
  browser only talks to `http://localhost:30080`.
- **CORS** — `http://localhost:30080` and `http://127.0.0.1:30080`.

## GPU telemetry

The control plane reads NVML. A plain Kubernetes pod on Docker Desktop does not
automatically receive GPU devices, so the dashboard may show *No GPU* and GPU
jobs stay queued. The job runner itself still uses the node Docker socket, which
does have GPU access through Docker Desktop.

For GPU telemetry, install the NVIDIA device plugin and expose
`nvidia.com/gpu` to the cluster, then add this to the backend container:

```yaml
resources:
  limits:
    nvidia.com/gpu: 1
```

On WSL2, Docker Desktop exposes the GPU through `/dev/dxg` and
`/usr/lib/wsl/lib`. Mount those paths into the backend pod and set:

```yaml
env:
  - name: NVIDIA_VISIBLE_DEVICES
    value: all
  - name: LD_LIBRARY_PATH
    value: /usr/lib/wsl/lib
```

Treat the Docker socket mount as root-equivalent access to the node. Do not
expose this namespace to untrusted users.

## Operations

```powershell
kubectl -n cloud-gpu logs deploy/backend -f
kubectl -n cloud-gpu logs deploy/frontend -f
kubectl -n cloud-gpu describe pod -l app=cloud-gpu-backend
kubectl -n cloud-gpu port-forward svc/backend 8000:8000
```

Teardown:

```powershell
kubectl delete namespace cloud-gpu
```

The hostPath storage at `/var/lib/cloud-gpu/storage` is not removed by the
namespace deletion. Delete it from the Docker Desktop VM if you want a clean
slate.
