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

To manually verify the temporary OpenRouter connectivity endpoint, sign in and send a `2+2` request:

```powershell
$session = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/auth/login" -Method Post -ContentType "application/json" -Body '{"username":"user","password":"password"}'
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/ai/connectivity" -Method Post -Headers @{ Authorization = "Bearer $($session.access_token)" }
```

The endpoint should return `answer: 4`. It requires the backend `OPENROUTER_API_KEY` from the project-root `.env` and is a temporary smoke test for Part 8.

Sign in with username `user` and password `password`. The token lasts for the current tab session and expires when the backend restarts or the user signs out. Board changes are saved in SQLite and survive sign-out, closing the tab, and restarting the container.

On first sign-in, a board saved by the old frontend in the same tab's `sessionStorage` is imported if the server board has not been changed. If it cannot be imported, the old tab data is kept and a message is shown. See [DATABASE.md](./DATABASE.md) for details.

From `frontend/`, run the browser tests against the production static frontend served locally by FastAPI:

```sh
npx playwright install chromium
npm run test:e2e
```

The browser install is needed once per development environment.

To run them against an already-started Docker app instead:

Use an isolated test instance: the browser tests modify its board.

```sh
PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 npm run test:e2e
```

In Windows PowerShell:

```powershell
$env:PLAYWRIGHT_BASE_URL = "http://127.0.0.1:8000"
npm run test:e2e
Remove-Item Env:\PLAYWRIGHT_BASE_URL
```
