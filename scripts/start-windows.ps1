$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $root

if (-not (Test-Path ".env")) {
  throw "Missing project-root .env file."
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker engine is unavailable. Start Docker Desktop and wait for it to be ready."
}

$running = docker ps --filter "name=^/pm-kanban$" --format "{{.Names}}"
if ($LASTEXITCODE -ne 0) {
  throw "Unable to check Docker containers."
}
if ($running -contains "pm-kanban") {
  try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -TimeoutSec 2
    if ($health.status -eq "ok") {
      Write-Output "pm-kanban is already running at http://127.0.0.1:8000"
      exit 0
    }
  }
  catch {
    throw "pm-kanban is running but not ready."
  }
  throw "pm-kanban is running but not ready."
}

docker build --tag pm-kanban .
if ($LASTEXITCODE -ne 0) {
  throw "Docker image build failed."
}

New-Item -ItemType Directory -Force -Path "data" | Out-Null
# Docker Desktop presents existing Windows bind-mounted files as root-owned.
docker run --detach `
  --user "0:0" `
  --name pm-kanban `
  --publish "127.0.0.1:8000:8000" `
  --env-file "$root\.env" `
  --mount "type=bind,source=$root\data,target=/app/data" `
  pm-kanban
if ($LASTEXITCODE -ne 0) {
  throw "Docker container failed to start."
}

$ready = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  $containerRunning = docker inspect --format "{{.State.Running}}" pm-kanban
  if ($LASTEXITCODE -ne 0 -or $containerRunning -ne "true") {
    break
  }
  try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -TimeoutSec 2
    if ($health.status -eq "ok") {
      $ready = $true
      break
    }
  }
  catch {
    $healthError = $_.Exception.Message
  }
  Start-Sleep -Seconds 1
}

if (-not $ready) {
  Write-Output "The app did not become ready; container logs follow."
  docker logs pm-kanban 2>&1 | ForEach-Object { Write-Output "$_" }
  if ($healthError) {
    Write-Output "Last health-check error: $healthError"
  }
  docker rm --force pm-kanban | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Write-Output "Unable to remove the failed container."
  }
  throw "Docker app failed its startup health check."
}

Write-Output "pm-kanban started at http://127.0.0.1:8000"
