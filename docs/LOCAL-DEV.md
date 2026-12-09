# Local development

Docker and the project-root `.env` file are required. The start script builds the image, passes `.env` to the container at runtime, and mounts `data/` for persistent SQLite storage.

On macOS or Linux:

```sh
sh scripts/start-unix.sh
sh scripts/stop-unix.sh
```

On Windows PowerShell:

```powershell
.\scripts\start-windows.ps1
.\scripts\stop-windows.ps1
```

The app is available at <http://127.0.0.1:8000/>. The temporary health endpoint is <http://127.0.0.1:8000/api/health>.
