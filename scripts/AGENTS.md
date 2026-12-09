# Scripts

`start-unix.sh` and `stop-unix.sh` are portable shell scripts for macOS and Linux. `start-windows.ps1` and `stop-windows.ps1` are for Windows PowerShell. The start scripts build and run the Docker image from the repository root; the stop scripts stop the named `pm-kanban` container.

The scripts load environment variables from the project-root `.env` file and mount the repository's ignored `data/` directory at `/app/data` in the container.