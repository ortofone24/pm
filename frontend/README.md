# Kanban Studio

## Run locally

The frontend is exported as static files and served by FastAPI. Use the
repository's Docker scripts to run the complete app; starting Next.js directly
does not provide the `/api` endpoints.

## Tests

```bash
npm run test:unit
npm run test:e2e
```

`npm run build` creates the static export. It does not need network access for
fonts.
