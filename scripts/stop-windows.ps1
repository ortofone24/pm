$ErrorActionPreference = "Stop"

docker info *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker engine is unavailable."
}

docker container inspect pm-kanban *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Output "pm-kanban is not running."
  exit 0
}

docker stop pm-kanban
if ($LASTEXITCODE -ne 0) {
  throw "Docker container failed to stop."
}

docker rm pm-kanban
if ($LASTEXITCODE -ne 0) {
  throw "Docker container could not be removed."
}
