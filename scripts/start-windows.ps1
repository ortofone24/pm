$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $root

if (-not (Test-Path ".env")) {
  throw "Missing project-root .env file."
}

$running = docker ps --filter "name=^/pm-kanban$" --format "{{.Names}}"
if ($LASTEXITCODE -ne 0) {
  throw "Unable to check Docker containers."
}
if ($running -contains "pm-kanban") {
  Write-Output "pm-kanban is already running at http://127.0.0.1:8000"
  exit 0
}

docker build --tag pm-kanban .
if ($LASTEXITCODE -ne 0) {
  throw "Docker image build failed."
}

New-Item -ItemType Directory -Force -Path "data" | Out-Null
docker run --rm --detach `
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
  docker logs pm-kanban
  if ($healthError) {
    Write-Output "Last health-check error: $healthError"
  }
  docker stop pm-kanban | Out-Null
  throw "Docker app failed its startup health check."
}

Write-Output "pm-kanban started at http://127.0.0.1:8000"
