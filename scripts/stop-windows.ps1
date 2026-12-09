$ErrorActionPreference = "Stop"

docker container inspect pm-kanban *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Output "pm-kanban is not running."
  exit 0
}

docker stop pm-kanban
if ($LASTEXITCODE -ne 0) {
  throw "Docker container failed to stop."
}
