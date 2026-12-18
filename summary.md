# Summary

## Phase 1 (done)

- **Data from 3 free sources:** weather from Open-Meteo, air pollution from OpenWeather, and live AQI from AQICN.
- **Merged into one row per hour** for Lahore. AQI is calculated from pollution readings using the official US EPA method.
- **Missing values filled in:** short gaps are estimated from the hours around them, longer gaps from the same hour the day before or a seasonal average. Every filled value is marked.
- **Inputs for the models prepared:** time of day and season, past values (1h to 48h ago), recent trends and averages.
- **The answer for each row is the value 24 hours later.** That's what the models will learn to predict.
- **2 years of history loaded** into Hopsworks: about 17,500 hourly rows.
- **Automatic updates:** GitHub fetches new data on its own, and it has passed 13 times in a row.
- **Problem fixed:** a hidden newline in a saved key caused the first run to fail.
- **Tests confirm** the data is lined up correctly and the models can't "see the future".

## Phase 2 (next)

- **Explore the data in a notebook:** charts for each of the 6 metrics (AQI, temperature, rain, humidity, UV, wind).
- **Look for patterns:**
  - Day vs. night and season to season
  - How the metrics relate to each other
  - How today's value relates to yesterday's
  - Where data is missing
  - How AQI behaves in Lahore's winter smog season
- **Save the key charts** as images and data files for the website later.
- **Build a simple baseline:** "the value 24 hours from now will be the same as now". Score it with RMSE, MAE and R², saved to `artifacts/baseline_metrics.json`. The real models in Phase 3 must beat it.
- **Write down 3–5 key findings** in `docs/decisions.md`.
- **Set the "heavy rain" alert amount** from the real data; it's a placeholder for now.
