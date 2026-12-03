#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Build and run the whole Cloud-GPU stack with one command.

.DESCRIPTION
    Builds the backend and frontend images, optionally the sandbox runtime
    images, then deploys the stack to Docker Compose or to a Kubernetes
    cluster (Docker Desktop's built-in cluster, kind, k3d, ...).

    Kubernetes on this host runs *inside* Docker: Docker Desktop provisions a
    single-node cluster that shares the Docker image store and the node Docker
    daemon. That is why the backend image can be reused without a registry.

.PARAMETER Target
    auto    (default) Kubernetes if a cluster answers, otherwise Docker Compose
    compose Docker Compose only
    k8s     Kubernetes only (fails if no cluster is reachable)

.PARAMETER Runtime
    auto (default) build the CPU sandbox only if missing
    none | cpu | gpu | cuda | all
    gpu/cuda download multi-GB CUDA images and can take a long time.

.PARAMETER SkipBuild
    Reuse the existing backend/frontend images instead of rebuilding.

.PARAMETER Recreate
    Force-recreate containers/pods after the build.

.PARAMETER Down
    Stop and remove the stack instead of starting it.

.EXAMPLE
    .\start.ps1
    .\start.ps1 -Target k8s
    .\start.ps1 -Runtime all
    .\start.ps1 -Down
#>
[CmdletBinding()]
param(
    [ValidateSet('auto', 'compose', 'k8s')][string]$Target = 'auto',
    [ValidateSet('auto', 'none', 'cpu', 'gpu', 'cuda', 'all')][string]$Runtime = 'auto',
    [switch]$SkipBuild,
    [switch]$Recreate,
    [switch]$Down
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Namespace = 'cloud-gpu'
$SecretName = 'cloud-gpu-secrets'
$CredentialsFile = Join-Path $Root 'infrastructure/k8s/.admin-credentials'

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Ok([string]$Message) { Write-Host "    $Message" -ForegroundColor Green }
function Write-Warn2([string]$Message) { Write-Host "    $Message" -ForegroundColor Yellow }

function Assert-Command([string]$Name) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "Required command '$Name' was not found on PATH."
    }
}

function New-RandomString([int]$Length) {
    $chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    -join (1..$Length | ForEach-Object { $chars[(Get-Random -Maximum $chars.Length)] })
}

function Assert-PortAvailable([int]$Port, [string]$Service) {
    $connection = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if (-not $connection) { return }
    $process = Get-Process -Id $connection.OwningProcess -ErrorAction SilentlyContinue
    # Published container ports are owned by Docker's proxy; that is not a conflict.
    if ($process -and $process.ProcessName -match 'docker|com\.docker|vpnkit') { return }
    $commandLine = (Get-CimInstance Win32_Process -Filter "ProcessId=$($connection.OwningProcess)" -ErrorAction SilentlyContinue).CommandLine
    throw @"
Port $Port (needed by $Service) is already in use by PID $($connection.OwningProcess) $(if ($process) { $process.ProcessName }).
    $commandLine
Stop that process and re-run, e.g.
    Stop-Process -Id $($connection.OwningProcess)
"@
}

function Test-Docker {
    Write-Step "Checking Docker"
    Assert-Command docker
    docker version --format '{{.Server.Version}}' | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Docker is installed but the daemon is not reachable. Start Docker Desktop."
    }
    Write-Ok "Docker daemon is up."
}

function Initialize-EnvFile {
    if (Test-Path (Join-Path $Root '.env')) { return }
    Write-Step "Creating .env from .env.example"
    $content = Get-Content -Raw (Join-Path $Root '.env.example')
    $secret = New-RandomString 64
    $password = 'Admin-' + (New-RandomString 18) + '!9'
    $content = $content -replace '(?m)^LGC_SECRET_KEY=.*$', "LGC_SECRET_KEY=$secret"
    $content = $content -replace '(?m)^LGC_ADMIN_PASSWORD=.*$', "LGC_ADMIN_PASSWORD=$password"
    Set-Content -Path (Join-Path $Root '.env') -Value $content -NoNewline
    Write-Ok ".env created with generated LGC_SECRET_KEY and LGC_ADMIN_PASSWORD."
}

function Invoke-Build {
    if ($SkipBuild) {
        Write-Step "Skipping image build (-SkipBuild)"
        return
    }
    Write-Step "Building backend image"
    docker build -t cloud-gpu-backend:local -t lucas-gpu-cloud-backend:latest `
        -f backend/Dockerfile .
    if ($LASTEXITCODE -ne 0) { throw "Backend image build failed." }

    Write-Step "Building frontend image"
    docker build -t cloud-gpu-frontend:local -t lucas-gpu-cloud-frontend:latest `
        -f frontend/Dockerfile .
    if ($LASTEXITCODE -ne 0) { throw "Frontend image build failed." }

    $runtimeTargets = @()
    switch ($Runtime) {
        'none' { }
        'auto' { if (-not (Test-ImageExists 'lgc-runtime-cpu:latest')) { $runtimeTargets = @('cpu') } }
        'cpu' { $runtimeTargets = @('cpu') }
        'gpu' { $runtimeTargets = @('gpu') }
        'cuda' { $runtimeTargets = @('cuda') }
        'all' { $runtimeTargets = @('cpu', 'gpu', 'cuda') }
    }
    foreach ($name in $runtimeTargets) {
        $dockerfile = Join-Path $Root "gpu-runtime/docker/Dockerfile.$name"
        Write-Step "Building sandbox runtime lgc-runtime-$name:latest (may download a lot)"
        docker build -t "lgc-runtime-$name`:latest" -f $dockerfile (Join-Path $Root 'gpu-runtime')
        if ($LASTEXITCODE -ne 0) { throw "Runtime image $name build failed." }
    }
}

function Test-ImageExists([string]$Reference) {
    docker image inspect $Reference 2>$null | Out-Null
    return $LASTEXITCODE -eq 0
}

function Test-Kubernetes {
    if (-not (Get-Command kubectl -ErrorAction SilentlyContinue)) { return $false }
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    kubectl cluster-info --request-timeout=8s 2>&1 | Out-Null
    $ok = $LASTEXITCODE -eq 0
    $ErrorActionPreference = $previous
    return $ok
}

function Set-ComposeEnv {
    # Compose resolves bind mounts on the Docker host, so the scheduler must be
    # told the host path of ./storage. Exporting it here overrides .env without
    # rewriting the user's secrets.
    $env:LGC_HOST_STORAGE_DIR = (Join-Path $Root 'storage').Replace('\', '/')
    $socket = '/var/run/docker.sock'
    if ((Get-Command stat -ErrorAction SilentlyContinue) -and (Test-Path $socket)) {
        $gid = (stat -c '%g' $socket 2>$null)
        if ($LASTEXITCODE -eq 0 -and $gid) { $env:DOCKER_GID = $gid }
    }
}

function Wait-ContainerHealthy([string]$Name) {
    $deadline = (Get-Date).AddMinutes(5)
    while ((Get-Date) -lt $deadline) {
        $state = docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' $Name 2>$null
        if ($state -eq 'healthy' -or $state -eq 'running') { return $true }
        if ($state -eq 'unhealthy' -or $state -eq 'exited' -or $state -eq 'dead') {
            return $false
        }
        Start-Sleep -Seconds 3
    }
    return $false
}

function Deploy-Compose {
    Assert-PortAvailable 8000 'the backend API'
    Assert-PortAvailable 8080 'the dashboard'
    Set-ComposeEnv
    Write-Step "Starting Docker Compose stack"
    if ($Recreate) {
        docker compose up -d --build --force-recreate
    }
    elseif ($SkipBuild) {
        docker compose up -d --no-build
    }
    else {
        docker compose up -d --build
    }
    if ($LASTEXITCODE -ne 0) { throw "docker compose up failed." }

    Write-Step "Waiting for services to become healthy"
    if (-not (Wait-ContainerHealthy 'lgc-backend')) {
        $logs = docker compose logs --tail 80 backend 2>&1 | Out-String
        if ($logs -match 'disk I/O error') {
            Write-Warn2 "SQLite could not take a WAL lock on storage/lucas.db."
            Write-Warn2 "A host-native backend (python -m uvicorn app.main:app ...) is probably still"
            Write-Warn2 "running against the same file. Stop it, then re-run: .\start.ps1"
            Write-Warn2 "Check with: Get-CimInstance Win32_Process -Filter \"Name='python.exe'\""
        }
        Write-Host $logs
        throw "Backend did not become healthy."
    }
    Write-Ok "backend healthy"
    if (-not (Wait-ContainerHealthy 'lgc-frontend')) {
        docker compose logs --tail 60 frontend
        throw "Frontend did not become healthy."
    }    Write-Ok "frontend healthy"

    Write-Step "Stack is running"
    docker compose ps
    Write-Host ""
    Write-Host "    Dashboard: http://127.0.0.1:8080/login" -ForegroundColor Green
    Write-Host "    API docs:  http://127.0.0.1:8000/docs" -ForegroundColor Green
    Write-Host "    Logs:      docker compose logs -f"
    Write-Host "    Stop:      .\start.ps1 -Down"
    Write-Host ""
    if (Test-Path (Join-Path $Root '.env')) {
        Write-Warn2 "Admin credentials are in .env (LGC_ADMIN_EMAIL / LGC_ADMIN_PASSWORD)."
    }
}

function Get-K8sCredentials {
    if (Test-Path $CredentialsFile) {
        $lines = Get-Content $CredentialsFile
        $email = ($lines | Where-Object { $_ -like 'LGC_ADMIN_EMAIL=*' }) -replace '^LGC_ADMIN_EMAIL=', ''
        $password = ($lines | Where-Object { $_ -like 'LGC_ADMIN_PASSWORD=*' }) -replace '^LGC_ADMIN_PASSWORD=', ''
        if ($email -and $password) { return @{ Email = $email; Password = $password } }
    }
    return $null
}

function Ensure-K8sSecret {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    kubectl -n $Namespace get secret $SecretName 2>&1 | Out-Null
    $exists = $LASTEXITCODE -eq 0
    $ErrorActionPreference = $previous
    if ($exists) {
        Write-Ok "Reusing existing secret $SecretName."
        return
    }

    Write-Step "Creating Kubernetes secret $SecretName"
    $email = 'admin@lucasgpu.cloud'
    $password = 'Admin-' + (New-RandomString 18) + '!9'
    $secretKey = New-RandomString 64
    kubectl -n $Namespace create secret generic $SecretName `
        --from-literal=LGC_SECRET_KEY="$secretKey" `
        --from-literal=LGC_ADMIN_EMAIL="$email" `
        --from-literal=LGC_ADMIN_PASSWORD="$password" `
        --dry-run=client -o yaml | kubectl apply -f -
    if ($LASTEXITCODE -ne 0) { throw "Could not create the Kubernetes secret." }

    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $CredentialsFile) | Out-Null
    @("LGC_ADMIN_EMAIL=$email", "LGC_ADMIN_PASSWORD=$password") |
        Set-Content -Path $CredentialsFile
    Write-Ok "Credentials saved to infrastructure/k8s/.admin-credentials (not for commit)."
}

function Deploy-Kubernetes {
    Write-Step "Deploying to Kubernetes"
    kubectl apply -f (Join-Path $Root 'infrastructure/k8s/namespace.yaml') | Out-Null
    Ensure-K8sSecret
    kubectl apply -k (Join-Path $Root 'infrastructure/k8s')
    if ($LASTEXITCODE -ne 0) { throw "kubectl apply failed." }

    if ($Recreate) {
        kubectl -n $Namespace rollout restart deployment/redis deployment/backend deployment/frontend | Out-Null
    }

    Write-Step "Waiting for rollouts"
    foreach ($deployment in @('redis', 'backend', 'frontend')) {
        kubectl -n $Namespace rollout status "deployment/$deployment" --timeout=300s
        if ($LASTEXITCODE -ne 0) {
            kubectl -n $Namespace describe pods -l "app=cloud-gpu-$deployment"
            throw "Deployment $deployment did not become ready."
        }
    }

    Write-Step "Cluster state"
    kubectl -n $Namespace get pods,svc

    $credentials = Get-K8sCredentials
    $nodePort = (kubectl -n $Namespace get svc frontend -o jsonpath='{.spec.ports[0].nodePort}' 2>$null)
    if (-not $nodePort) { $nodePort = '30080' }

    Write-Host ""
    Write-Host "    Dashboard: http://localhost:$nodePort/login" -ForegroundColor Green
    Write-Host "    API:       http://localhost:$nodePort/api/health" -ForegroundColor Green
    Write-Host "    Logs:      kubectl -n $Namespace logs deploy/backend -f"
    Write-Host "    Stop:      .\start.ps1 -Down"
    if ($credentials) {
        Write-Host ""
        Write-Host "    Bootstrap admin: $($credentials.Email) / $($credentials.Password)" -ForegroundColor Green
    }
    else {
        Write-Warn2 "Existing cluster secret reused; see the secret in $Namespace for the password."
    }
    Write-Host ""
    Write-Warn2 "Kubernetes pods do not inherit the host GPU. Telemetry may show 'No GPU' and GPU"
    Write-Warn2 "jobs stay queued until the NVIDIA device plugin / /dev/dxg mounts are configured"
    Write-Warn2 "(see infrastructure/k8s/README.md). CPU jobs still run."
}

function Stop-Compose {
    Write-Step "Stopping Docker Compose stack"
    docker compose down
}

function Stop-Kubernetes {
    Write-Step "Deleting namespace $Namespace"
    kubectl delete namespace $Namespace --ignore-not-found
    Write-Warn2 "hostPath storage at /var/lib/cloud-gpu/storage is left in place."
}

# ---------------------------------------------------------------------------

try {
    Test-Docker

    if ($Down) {
        if ($Target -eq 'k8s' -or ($Target -eq 'auto' -and (Test-Kubernetes))) {
            Stop-Kubernetes
        }
        if ($Target -ne 'k8s') { Stop-Compose }
        exit 0
    }

    Initialize-EnvFile
    Invoke-Build

    $useKubernetes = $false
    switch ($Target) {
        'k8s' { $useKubernetes = $true }
        'compose' { $useKubernetes = $false }
        'auto' { $useKubernetes = Test-Kubernetes }
    }

    if ($useKubernetes -and -not (Test-Kubernetes)) {
        if ($Target -eq 'k8s') {
            throw @"
Kubernetes is not reachable.

Enable it once in Docker Desktop: Settings -> Kubernetes -> Enable Kubernetes
-> Apply & restart. Then re-run: .\start.ps1 -Target k8s
"@
        }
        Write-Warn2 "No Kubernetes cluster found; using Docker Compose instead."
        $useKubernetes = $false
    }

    if ($useKubernetes) {
        Write-Ok "Kubernetes cluster is reachable."
        Deploy-Kubernetes
    }
    else {
        Deploy-Compose
    }
}
catch {
    Write-Host ""
    Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
