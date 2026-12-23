# AgentWeather dashboard (`web/`)

Next.js 16 (App Router) + TypeScript + Tailwind CSS 4 + shadcn/ui + Recharts. It reads everything from the AgentWeather API.

| Page | Shows |
|---|---|
| `/` Today | current conditions, active alert, six 24h forecast cards with P10–P90 bands, the AI weather report |
| `/alerts` | active alerts per audience (public, sensitive groups, outdoor workers), 7-day alert history, the alert rules |
| `/insights` | models vs naive/climatology baselines, SHAP drivers per metric, EDA charts |
| `/system` | pipeline health, forecast vs actual, PSI / MAE-ratio drift scores and events, failed AI calls |
| `/about` | how the system works, data sources, stack |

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

## How data is loaded

- All API calls run on the server (`lib/api.ts`). Each is cached with `"use cache"`: a good answer is kept for 10 minutes and refreshed in the background, so pages stay instant while the free API host sleeps. A failed call is cached for seconds only.
- Each section streams in its own `<Suspense>` boundary and shows a friendly message if its call failed.
- The Today page falls back to the hourly `latest.json` on the repo's `data` branch when the API is unavailable.

## Docker

`output: "standalone"` keeps the image small. From the repo root: `docker compose up --build` runs the API on :8000 and this dashboard on :3000.
