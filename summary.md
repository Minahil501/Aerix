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

## Phase 2 (done)

- **Data downloaded for analysis:** 2 years of hourly data from Hopsworks, 17,640 rows with no missing hours.
- **Notebook with 14 charts** (`notebooks/eda.ipynb`), each saved as an image and a data file for the website.
- **Data quality:** only the pollution data had gaps (4.5% of hours filled in); the weather data is complete.
- **Smog season (Nov–Jan):** median AQI is 276, against 133 the rest of the year, and almost half of winter hours are "hazardous". In winter, calm air holds about 7× more PM2.5 than windy air.
- **Daily patterns:** temperature, UV and humidity repeat almost exactly every day. AQI builds overnight, peaks at 10:00–11:00 and is lowest around 15:00.
- **Rain is rare:** only 8% of hours are wet, mostly in the July–August monsoon.
- **Baseline built:** "the value 24 hours from now = the value now". It's already good for temperature, UV, humidity and AQI. It fails for rain and wind, which is where the Phase 3 models must do better.
- **Fair testing set up:** the last 15% of the timeline is kept aside for testing, with a 24-hour gap so the models can't "peek".
- **"Heavy rain" alert amount set to 7 mm in 3 hours** from the real data.
- **Found alert rules that don't fit Lahore:** strong wind (≥ 40 km/h) and humid heat (≥ 80% humidity at ≥ 35 °C) never happened in 2 years, and the AQI ≥ 101 rule is true 79% of the time. To decide before Phase 4.
- **Tests added** for the testing split, the scoring and the baseline (73 tests pass).

## Phase 3 (done)

- **Trained 5 kinds of models** (Ridge, Random Forest, LightGBM, SARIMAX and an LSTM neural network) for 8 forecasts: AQI, temperature, rain amount, chance of rain, humidity, UV, wind speed and wind direction.
- **Every forecast beats the baseline** on the test period. The biggest gains are for rain (+25–28%) and wind speed (+23%); AQI gains least (+7.6%).
- **Different metrics have different winners:** Random Forest for AQI, UV and wind direction; LightGBM for temperature, humidity and chance of rain; Ridge for wind speed; the LSTM for rain amount.
- **Uncertainty ranges added:** each forecast has a likely low and high value. They catch the real value 79–95% of the time (aim: 80%).
- **Best models saved in the Hopsworks Model Registry** (version 1 of all 8). A rerun with no improvement keeps the current model; this is tested and was checked on Hopsworks (third run: nothing replaced).
- **Explanations saved:** for each metric, which inputs matter most overall and for the latest forecast (`artifacts/shap/`).
- **Daily retraining set up** on GitHub (`train.yml`); it can also be started by hand or by drift (Phase 5).
- **Found and fixed a bug:** the LSTM gave slightly different results each run, so one rerun replaced a model by luck. It is now fully repeatable, with a test.
- **Tests:** 110 pass.

## Phase 4 (done)

- **Fixed the hourly data job:** OpenWeather stopped giving out pollution history older than about 3 days, so the job now asks only for the last 2 days.
- **Made the model scores honest:** besides "same as 24 hours ago", every model is now compared with "a typical day at this hour". Temperature, UV, AQI and humidity beat it by a lot; rain only barely, which the final report will say.
- **Forecast agent:** every hour it loads the newest data and the best saved models and forecasts all six metrics for the next 24 hours, with likely low and high values.
- **Alert agent:** fixed rules decide when there is a danger (bad air, UV, heat, cold, humid heat, heavy rain, strong gusts). The AI only writes the message, for the public, sensitive groups and outdoor workers.
- **Not too many alerts:** an alert goes out when it starts or gets worse, and as a reminder every 6 hours while it lasts.
- **Report agent:** writes a short news-style weather report when there is a new alert and every morning at 06:00 PKT.
- **Safety nets:** if the AI fails or writes a wrong number, a backup AI model and then a ready-made template are used, so an alert and a report are always published. Tested with a fake key.
- **Everything is logged in Hopsworks:** every forecast, every AI call (including failures) and the result of every run.
- **Snapshot for the website:** each run saves `latest.json` (forecast, alerts, report), which the website can use when Hopsworks is down.
- **New alert rules (your choices):** strong wind now means gusts of 40 km/h or more, and humid heat means a "feels like" temperature (heat index) of 41 °C or more. The old rules never happened in Lahore.
- **Tested for real:** one run with a fake AI key wrote all 216 forecast values (9 series × 24 hours) to Hopsworks, and the alert and report still came out from templates. A run with the real key had the AI write them, with every number correct.
- **Running on GitHub:** the agents now run right after the hourly data job (Actions → Ingest → "agents" box), and publish `latest.json` to a small `data` branch.
- **Truly hourly now:** GitHub only ran the "hourly" job every 4–7 hours, so a free cron-job.org account starts it every hour at :05, in the cloud. It uses a GitHub token that can only start workflows in this repo.
- **Problems found and fixed:** the OpenWeather outage (hourly job failing since 16 Dec); API keys showing up in error messages; a test run overwriting the official results; alert times sounding continuous when they weren't; the token first being read-only (fixed by choosing "Only select repositories").
- **Live check on GitHub (21 Dec):** run #32 passed both jobs (data in about 4 minutes, agents in about 3). It produced all 9 forecast series with no errors, and the AI (`gpt-oss-120b`) wrote the 6-hour AQI reminder. The daily training run also passed.
- **Two hiccups on the hourly trigger, both sorted:**
  - GitHub left one triggered run (#28) waiting for about 20 hours before running it. Nothing in our code caused it, and the run passed in the end.
  - The cron-job.org job had been saved as "every day at 1:05" instead of "every hour at :05". It is now set to every hour at minute 5 (cron `5 * * * *`). GitHub's own schedule stays on as a backup.
- **The cron-job.org token expires on 18 Feb 2027**, which is after the submission date.
- **Tests:** 136 pass.

## Phase 5 (done)

- **New token set up:** `GH_DISPATCH_TOKEN` can only start workflows and open issues in this repo. It's saved in GitHub Secrets and `.env`, and the key check shows ✅.
- **Data drift check:** every hour, the last 7 days of 10 key inputs (AQI, pollutants, temperature, humidity, rain, wind, UV) are compared with the same weeks of earlier years in the training data, using PSI. A score above 0.2 counts as drift.
- **Why "same weeks" (your choice):** compared with the whole year, every winter week looks like drift. Temperature scored 5.7 against the whole year, but only 0.8 against the same weeks.
- **Model drift check:** forecasts whose time has passed are compared with what really happened. If the last 7 days' error is more than 1.5 times the error measured in training, that counts as drift. It needs at least 48 checked forecasts per metric; until then it skips with a note.
- **What happens on drift:**
  - It's written to the new `drift_log` table in Hopsworks.
  - Retraining is started on GitHub (`train.yml`, reason "drift").
  - A GitHub issue is opened, which emails you.
  - This happens at most once a day; within those 24 hours, drift is only logged.
- **Safe by design:** retraining only replaces a model if the new one is better. If GitHub can't be reached, the drift is still logged and the run carries on.
- **First real check (dry run, 21 Dec):** AQI and all pollutants show strong drift: this December is much cleaner than last December (median AQI about 210–285 vs 414). Temperature, wind, UV and rain are normal. Model drift was skipped because only 22 forecasts had matured so far.
- **Tests:**
  - A fake 2σ jump in one input is caught, logged, and starts retraining.
  - Forecasts at twice the normal error are caught.
  - A second trigger within 24h is only logged.
  - Too little data skips cleanly.
  - A missing token or a GitHub failure is handled.
  - 150 tests pass.
- **Checked for real on GitHub (21 Dec, 20:05 UTC):** the first hourly run with the drift code found drift in AQI, the four pollutants and humidity. It saved 6 rows to `drift_log`, started retraining (Train #5, reason "drift") and opened issue #14. It also proved the cron-job.org hourly trigger now works.
- **Your choice:** drift keeps starting retraining by itself (option A), at most once a day.
- **Why one report used the template:** it was left over from the fake-key test run. Reports are only written on a new alert or at 06:00 PKT, and until 21 Dec no run happened at 06:00 PKT. Nothing was broken.

## Phase 6 (done)

- **The API is ready:** a FastAPI service the dashboard will read from, with ready-made docs at `/docs`.
- **It covers every dashboard panel:**
  - the 24h forecasts and current conditions
  - the report
  - active alerts and alert history
  - forecast vs what actually happened
  - drift events and scores
  - the AI call log, including failures
  - model scores vs the baselines
  - SHAP explanations
  - the EDA charts
  - pipeline health (data age, runs in the last day, AI success rate)
- **Fast:** answers are kept in memory for 10 minutes. A repeat answer takes about 0.01 seconds; the first read from Hopsworks takes 3–20 seconds. After 10 minutes, the old answer is still given at once while a fresh one loads in the background.
- **Keeps working when Hopsworks is down:** the forecast, report and alerts come from the hourly `latest.json` instead. Tested with a container that had no Hopsworks keys at all.
- **Says where each answer came from:** every answer says whether it came from Hopsworks, `latest.json` or the files bundled with the API, and when.
- **Container:** `docker compose up api` works locally. It uses about 160 MB of memory, which fits Render's free 512 MB.
- **Hosting:** on Render (your choice), which redeploys by itself on every push to `main`.
- **Tests:** 17 API tests, 167 in total.
- **Live on the internet:** https://aerix-api-ndng.onrender.com (docs at `/docs`). All 14 endpoints answer with real data from Hopsworks.
- **Speed online:** a repeat answer reaches Lahore in about a quarter of a second, and most of that is the trip to Frankfurt. After sleeping, the free server takes about 15–60 seconds to wake up.
- **Problem found and fixed:** the name `aerix-api` was already taken on Render, so our address got `-ndng` at the end. We first kept testing the other person's address, which never answered.
- **Deploys itself:** every merge to `main` updates the API automatically (`render.yaml`).

## Fixes after the lessons (25 Dec)

- **The Today page showed old forecasts (up to 6 hours old).**
  - Hopsworks makes new rows readable only every few hours, but the API trusted it anyway.
  - Now the API compares Hopsworks with the hourly `latest.json` and shows whichever is newer.
- **Ongoing alerts showed old numbers** (e.g. "AQI 318" when the forecast said 331).
  - Now an ongoing alert gets new AI wording whenever its peak, timing or level changes.
  - It is still not re-published: no new notification and no extra report.
- **Most hourly runs were being cancelled** (about 2 in 3 since 23 Dec).
  - The agents themselves took 2 minutes.
  - Then each save to Hopsworks took ~10 minutes, because every save also started a copy job on Hopsworks' busy free servers. Four saves didn't fit in the 25-minute limit.
  - Now the saves only send the data, and Hopsworks runs the copy job by itself once an hour (at :35). A run should take about 8–10 minutes again.
- **Tests:** 5 new tests, 172 in total, all passing.

## Phase 7 (done)

- **The dashboard is built:** a website in `web/` that shows everything the system does, in light and dark mode, on phones and computers.
- **Five pages:**
  - **Today:**
    - Lahore right now: the AQI with its colour and category, plus temperature, humidity, wind, UV and the pollutants.
    - The most serious active alert.
    - Six forecast cards with 24-hour charts, where the shaded area is where the value should land 8 times out of 10.
    - The AI-written weather report.
  - **Alerts:**
    - Active alerts, worded for the public, sensitive groups and outdoor workers.
    - The last 7 days of alerts.
    - The rules that decide them.
  - **Insights:**
    - How each model beats the "same as yesterday" baseline.
    - What drives each forecast (SHAP).
    - Charts from the data analysis: daily and seasonal cycles, a month × hour AQI heatmap and the winter smog season.
  - **System:**
    - Pipeline health: data age, hourly runs and AI success rate.
    - Forecast vs what actually happened.
    - Drift scores against their thresholds, and drift events.
    - AI calls that failed or fell back to templates.
  - **About:** how it works and where the data comes from.
- **Fast even when the API sleeps:** the website keeps the last good answer for 10 minutes and refreshes it in the background. If the API is down, the Today page uses the hourly `latest.json` snapshot.
- **One slow part can't break a page:** each section loads on its own and shows a short "try again in a moment" message if its data didn't arrive.
- **Container:**
  - `web/Dockerfile` added.
  - `docker compose up --build` runs the API and the dashboard together.
  - CI now lints, type-checks and builds the website and its image.
- **Checked:** lint, type check and production build pass, and every page loads in 20–70 ms from the built server. Screenshots were checked on desktop, on a phone-sized screen and in dark mode.
- **Simpler for everyone (25 Dec):**
  - **Fewer words:** the public pages lost most of their paragraphs. Each agent page now shows its job as 3 animated steps with arrows (for example: reads fresh data → predicts 24 hours → shows you). The detailed text moved to a console page, "How it works".
  - **Landing page:** the site now opens on a full-screen animated sky over a Lahore skyline. Clouds drift towards you, the sun sets behind the city, and the view tilts gently with the mouse. It shows today's air quality, temperature, rain chance and wind, with a "Get started" button.
  - **Still fast:** the landing page scores 88–94 for performance in Google Lighthouse (the target is 80 or more).
  - **New logo:** a glowing sun with a ring of moving air around it, like a small planet (chosen from four designs).
  - **Agents you can see working:** each AI agent is a glowing, spinning core in its own colour, with beams of data flowing in and out. The cores turn slowly while waiting and speed up when the hourly run is actually happening.
  - **Key numbers first:** each page starts with its most important numbers (for example the day's peak air quality, or how many warnings were sent this week). Pages now use the full screen width.
  - **Workflow diagram:** a new console page shows the whole system as one moving picture, from the data sources to people's screens. Each part lights up while it is actually running.
- **Live (26 Dec):** the website is at https://web-six-eta-91.vercel.app. All 18 pages load in under a second with real data. The API on Render now also serves the agent run log.
- **Speed score:** Google's PageSpeed Insights gives the live landing page **82** on mobile (the target is 80 or more).
- **Containers checked (26 Dec):** after moving Docker's storage to drive D:, `docker compose` runs the API and the website together on the laptop. The API container reads live data from Hopsworks, and the website gets its data from it.

## Phase 8 (done)

- **The project report is written** (`REPORT.md`). It explains:
  - where the data comes from and how it is cleaned
  - which models were tried and how each one did against two simple baselines
  - how the four agents work and how they performed in their first week
  - the 19 problems we hit and how each was fixed
  - what still doesn't work well
  Every number comes from the live system.
- **The honest results:** every metric beats "same as yesterday". Rain barely beats "a typical day at this hour", and the report says so. In the first week, all 35 real AI calls succeeded on the main model, at under a second each. 17 health alerts and 6 reports went out, and the drift agent started retraining once a day while the air was much cleaner than in past Decembers.
- **A small script** (`scripts/report_stats.py`) recomputes the agent numbers from the live API, so anyone can check them.
- **The README is now for the public.** It explains what Aerix is, with links and screenshots, and how to run it at four levels: just the website, the website plus API in Docker (no keys needed), the tests, or the full pipelines. It also explains how to deploy your own copy for free.
- **No video:** I decided a demo video is not part of the project.
- **Fresh-clone test:** a clean copy of the project was set up using only the README, and every level worked.
- **Found along the way:** the "nearest live AQICN station" to Lahore is now in Delhi, not Amritsar. It doesn't affect the forecasts, because that value isn't used by the models.

## The models: what each one predicts (27 Dec)

- **How every model works:** a model takes one row of data for hour *t*, with 188 numbers describing the recent past in Lahore, and predicts one value for hour *t + 24*. Running the 24 newest rows through it gives a forecast for each of the next 24 hours.
- **The 188 numbers:**
  - **The 12 series:** AQI, temperature, humidity, rain, wind speed, wind direction (as sin and cos), UV, PM2.5, PM10, NO₂ and O₃.
  - **For each series:** the current value, its values 1, 3, 6, 24 and 48 hours ago, how much it changed in the last 1 and 24 hours, and its 3-, 6- and 24-hour average and spread.
  - **Calendar:** hour of day, day of week and month, encoded as sine/cosine so 23:00 sits next to 00:00.
  - **Gap flags:** a flag for every value that was gap-filled.
- **The LSTM is different:** instead of these summaries, it reads the last 72 hours of the raw series in order.
- **The likely range (P10–P90)** for each metric comes from two extra small LightGBM models.
- **Wind gusts** come straight from Open-Meteo's forecast; they're not one of my models.

| Metric | What it predicts | Model now | What it leans on most (SHAP) |
|---|---|---|---|
| **AQI** | US AQI for each of the next 24 hours | Random Forest v3 (since 27 Dec) | current AQI, AQI over the last 3 h, PM2.5 over the last 3 h |
| **Temperature** | °C | LightGBM v2 | current temperature, temperature 48 h ago, month |
| **Rain amount** | mm in that hour | LSTM v2 | time of day, PM2.5, NO₂ |
| **Rain chance** | probability of at least 0.1 mm (a classifier, not a regression) | LightGBM v2 | how much temperature swung in 24 h, PM10 and O₃ over 24 h |
| **Humidity** | % | LightGBM v2 | current humidity, humidity 48 h ago, the 3 h average |
| **UV index** | UV | Random Forest v5 | current UV, UV 48 h and 24 h ago |
| **Wind speed** | km/h | Ridge v1 | hour of day, month, recent temperature |
| **Wind direction** | sin and cos of the angle, turned back into degrees | Ridge v4 (since 25 Dec) | UV and temperature over the last 24 h |

- **What this shows:**
  - **Temperature, humidity, UV and AQI** mostly learn "what it is now, what it was at this time yesterday or the day before, and how that usually changes". That's why they're the most accurate.
  - **Rain and wind direction** have no weather forecast to look at, so the models use clues to the current weather pattern. A big temperature swing, or pollution being washed out, hints that the air mass is changing. Sunny days with steady temperatures point to the usual wind pattern.
  - That's also why rain only just beats "a typical day at this hour". The biggest improvement would be to give the models Open-Meteo's own forecast as an input.
- **These change over time:** daily training replaces a model whenever a new one does better, so the live list is on the console's Model Insights page.

## Model Insights updates by itself (27 Dec)

- **The problem:** the console's Model Insights page kept showing 20 Dec results, even after newer training runs. It also said wind direction was a Random Forest, when the live model was Ridge.
- **Why:**
  - The model comparison and SHAP files were copied into the API's image on 20 Dec, and the API only ever read that copy.
  - The API worked out the model type from that old file instead of from the registry.
- **The fix:**
  - **The model type now comes from the registry.** Each registered version's description starts with its type ("ridge 24h-ahead forecast of …"), so the API reads it from there.
  - **A new `training` branch.** After every successful training run, `train.yml` pushes the comparison table, baseline scores, training summary and the SHAP files for all 8 targets to a `training` branch. It's a single commit, replaced each time, just like the `data` branch for `latest.json`.
  - **The API reads that branch first.** It falls back to the copy inside its image if GitHub can't be reached, and keeps what it read for 10 minutes.
  - **The console's pipeline diagram** shows the new "Publish the results" step.
- **What stays a snapshot:** the EDA charts and `REPORT.md`. They describe the data and results at the time they were written.
- **First run (Train #19, 27 Dec):**
  - It created the `training` branch, and the live API switched to it: `/models` now shows run `train-20261227T1344Z`, not 20 Dec.
  - **AQI was promoted to Random Forest v3:** RMSE 40.07 → 39.92, +13.8% vs naive.
  - The other 7 models were kept. Wind direction's new model was only 0.05% better, under the 0.1% minimum, so the current one stayed.
- **From now on:** every daily run at 06:30 PKT, and every retraining after drift, updates the page with no manual steps.
- **Tests:** 3 new tests, 182 in total, all passing.

## How training works and how changes go live (30 Dec)

### Training: a Python program, not a notebook

- **Where it runs:** the training code is a normal Python program in `src/training/` (`run.py` is the main file). GitHub Actions runs it on one of its free Linux servers, following the steps in `.github/workflows/train.yml`. The only notebook is `notebooks/eda.ipynb`, which I used for exploring the data; the pipeline never uses it.
- **When it runs:**
  1. **Daily** at 06:30 PKT (`cron: "30 1 * * *"`).
  2. **On drift:** the drift agent uses `GH_DISPATCH_TOKEN` to start Train with the reason `drift`.
  3. **By hand:** "Run workflow" on the Actions tab.
- **What one run does** (about 9 minutes):
  1. **Setup:** GitHub starts a fresh Linux machine, downloads the repo and installs the Python packages with `uv`.
  2. **Loads the data** from the Hopsworks feature view `weather_training_view`: every hour of history, with 188 input columns and the answer 24 hours later.
  3. **Splits by time:** the oldest 85% of hours for learning, the newest 15% held back for testing, with a 24-hour gap between them so nothing leaks from the test period into training.
  4. **Trains every model type for every metric:** Ridge, Random Forest, LightGBM, SARIMAX and LSTM.
  5. **Scores them** on the held-back hours, next to the two simple baselines ("same as yesterday" and "a typical day at this hour").
  6. **Champion vs challenger:** for each metric, the best new model is compared with the production model in the Hopsworks Model Registry, on the same test hours. It replaces it only if it is at least 0.1% better.
  7. **Builds the uncertainty bands:** extra LightGBM models give the P10–P90 range around each forecast.
  8. **Explains the models:** SHAP works out which inputs each production model relies on most.
  9. **Publishes the results:** winning models go into the Model Registry; the comparison table and SHAP files go to the `training` branch, which the Model Insights page reads.
- **How new models get used:** the hourly agents job in `ingest.yml` loads the current production model for each metric from the registry. A model promoted in the morning makes the forecasts from the next hourly run onwards, with nothing to deploy.

### How a commit reaches Render and Vercel

- **Render (the API): `render.yaml`.** Render calls it a Blueprint. It tells Render to watch `main`, build the API from `api/Dockerfile`, check `/health` before switching over, and use the free plan. I connected Render to the repo once in Phase 6. Since then, Render's GitHub connection sees every new commit on `main`, builds the Docker image and switches traffic to the new version. No GitHub Actions workflow is involved.
- **Vercel (the website): no YAML file.** The settings are in the Vercel dashboard (root directory `web`, the `NEXT_PUBLIC_API_URL` variable). Vercel's GitHub connection works the same way: a commit on `main` gives a live deployment, a pull request gives a preview URL, and the `data` and `training` branches are skipped.
- **Data doesn't need a deployment:** hourly forecasts go to the `data` branch (`latest.json`), training results to the `training` branch, and forecasts, alerts and logs to Hopsworks. The API reads all of these while it runs, so only code changes trigger a rebuild.
- **`ci.yml` only checks, it doesn't deploy:** ruff, pytest, web lint and the Docker builds run on every PR and on every push to `main`. Render and Vercel deploy whatever lands on `main` without waiting for CI, so I merge only after CI passes.

```
I merge a PR into main
   ├─► GitHub Actions: ci.yml checks it (tests, lint, Docker builds)
   ├─► Render sees the commit (render.yaml) → builds api/Dockerfile → new API live
   └─► Vercel sees the commit → builds web/ → new website live

Every hour:  cron-job.org → ingest.yml → new data + forecasts → Hopsworks + data branch
Every day:   train.yml → new models → Model Registry + training branch
On drift:    drift agent → starts train.yml
```
