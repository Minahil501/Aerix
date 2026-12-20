## Training run `train-20261220T2117Z` (reason: manual)

Validation window: 2026-08-31 12:00 to 2026-12-19 21:00 UTC (2650 hours).

| Target | Best family | RMSE | Naive RMSE | Skill vs naive | Climatology RMSE | Skill vs climatology | P10-P90 coverage | Decision |
|---|---|---|---|---|---|---|---|---|
| aqi | random_forest | 35.386 | 37.883 | +6.6% | 75.979 | +53.4% | 79% | champion v1 kept: RMSE 35.3999 vs challenger 35.3859 |
| temperature_c | lightgbm | 1.222 | 1.370 | +10.8% | 5.965 | +79.5% | 84% | champion v1 kept: RMSE 1.2197 vs challenger 1.2218 |
| precipitation_mm | lstm | 0.313 | 0.437 | +28.3% | 0.318 | +1.6% | 95% | champion v2 kept: RMSE 0.3122 vs challenger 0.3130 |
| rain | lightgbm | 0.233 | 0.310 | +24.8% | 0.241 | +3.3% |  | champion v1 kept: RMSE 0.2328 vs challenger 0.2331 |
| humidity_pct | lightgbm | 6.503 | 7.317 | +11.1% | 11.412 | +43.0% | 84% | champion v1 kept: RMSE 6.4608 vs challenger 6.5031 |
| uv_index | random_forest | 0.305 | 0.365 | +16.4% | 0.873 | +65.1% | 87% | promoted: RMSE 0.3047 < champion v1 0.3061 |
| wind_speed_kmh | ridge | 2.401 | 3.131 | +23.3% | 2.832 | +15.2% | 81% | champion v1 kept: RMSE 2.4017 vs challenger 2.4013 |
| wind_direction_deg | ridge | 71.612 | 77.566 | +7.7% | 86.662 | +17.4% |  | champion v1 kept: RMSE 71.6419 vs challenger 71.6117 |

Naive = the value 24 hours earlier; climatology = the training average for that hour of day. RMSE for wind direction is in degrees; rain is a probability (RMSE = √Brier).
