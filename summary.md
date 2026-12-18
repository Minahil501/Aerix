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

## Phase 3 (next)

- **Train 5 kinds of models** for every metric: Ridge, Random Forest, LightGBM, SARIMAX and an LSTM neural network.
- **Compare them all against the baseline** on the same test period, and save the results table.
- **Add uncertainty ranges:** each forecast gets a likely low and high value (an 80% range).
- **Keep the best model for each metric** in the Hopsworks Model Registry. A new model replaces the current one only if it scores better on the same test hours.
- **Explain the forecasts** with SHAP: which inputs matter most overall, and for each forecast.
- **Retrain automatically every day** on GitHub, and on demand when drift is detected (Phase 5).
