param(
    [ValidateSet("all", "cpu", "gpu", "cuda")]
    [string]$Target = "all"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Context = Join-Path $Root "gpu-runtime"

function Build-Image([string]$Name, [string]$Dockerfile) {
    Write-Host "==> Building $Name"
    docker build -t "${Name}:latest" -f (Join-Path $Context "docker\$Dockerfile") $Context
    if ($LASTEXITCODE -ne 0) { throw "Docker build failed for $Name" }
}

if ($Target -in @("all", "cpu")) { Build-Image "lgc-runtime-cpu" "Dockerfile.cpu" }
if ($Target -in @("all", "gpu")) { Build-Image "lgc-runtime-gpu" "Dockerfile.gpu" }
if ($Target -in @("all", "cuda")) { Build-Image "lgc-runtime-cuda" "Dockerfile.cuda" }

Write-Host "`nRuntime images:"
docker images --filter "reference=lgc-runtime-*"
