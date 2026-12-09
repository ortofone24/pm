# Local development

Docker and the project-root `.env` file are required. The start script builds the Next.js static export and backend image, passes `.env` to the container at runtime, and mounts `data/` for persistent SQLite storage. FastAPI serves the exported frontend at `/`.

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

From `frontend/`, run the browser tests against the production static frontend served locally by FastAPI:

```sh
npx playwright install chromium
npm run test:e2e
```

The browser install is needed once per development environment.

To run them against an already-started Docker app instead:

```sh
PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 npm run test:e2e
```

In Windows PowerShell:

```powershell
$env:PLAYWRIGHT_BASE_URL = "http://127.0.0.1:8000"
npm run test:e2e
Remove-Item Env:\PLAYWRIGHT_BASE_URL
```
