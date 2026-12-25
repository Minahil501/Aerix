# Aerix dashboard (`web/`)

Next.js 16 (App Router) + TypeScript + Tailwind CSS 4 + shadcn/ui + Recharts. It reads everything from the Aerix API.

| Route | Page |
|---|---|
| `/` | landing page: WebGL sky, Lahore skyline, live readings |
| `/today` | current conditions, metric cards with 7-day sparklines, tips for the day, agent cards |
| `/forecast` | next 24 hours: hourly strip and charts with P10–P90 bands |
| `/alerts` | active alerts per audience (public, sensitive groups, outdoor workers), 7-day history, rules |
| `/reports` | AI weather reports |
| `/patterns` | EDA charts (smog season, daily cycles, rain, wind) |
| `/about` | how it works, data sources |
| `/admin/system` | console: pipeline health, failed AI calls |
| `/admin/workflow` | console: live diagram of the whole system |
| `/admin/pipeline` | console: GitHub Actions jobs |
| `/admin/agents`, `/admin/agents/{forecast,alert,report,drift}` | console: agent activity and one page per agent |
| `/admin/models` | console: model comparison vs baselines, SHAP |
| `/admin/data` | console: Feature Store contents |
| `/admin/how-it-works` | console: the longer technical explanation |

## Run locally

```bash
npm ci
npm run dev                  # http://localhost:3000, reads the live API
npm run lint && npx tsc --noEmit && npm run build
```

| Variable | Used by | Default |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | links shown in the browser, and server fetches when `API_URL_INTERNAL` is unset | `https://aerix-api-ndng.onrender.com` |
| `API_URL_INTERNAL` | server-side fetches only (docker compose: `http://api:8000`) | – |
| `GH_STATUS_TOKEN` | server-only, optional: read-only GitHub token for the live pipeline status (60 → 5,000 calls/hour) | – |

## How data is loaded

- All API calls run on the server (`lib/api.ts`). Each is cached with `"use cache"`: a good answer is kept for 10 minutes and refreshed in the background, so pages stay instant while the free API host sleeps. A failed call is cached for seconds only.
- Each section streams in its own `<Suspense>` boundary and shows a friendly message if its call failed.
- The Today page falls back to the hourly `latest.json` on the repo's `data` branch when the API is unavailable.

## Docker

`output: "standalone"` keeps the image small. From the repo root: `docker compose up --build` runs the API on :8000 and this dashboard on :3000.
