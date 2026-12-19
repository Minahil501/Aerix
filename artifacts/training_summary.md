## Training run `train-20261219T0009Z` (reason: manual)

Validation window: 2026-08-29 17:00 to 2026-12-17 19:00 UTC (2643 hours).

| Target | Best family | RMSE | Naive RMSE | Skill | P10-P90 coverage | Decision |
|---|---|---|---|---|---|---|
| aqi | random_forest | 34.960 | 37.854 | +7.6% | 79% | champion v1 kept: RMSE 34.9596 vs challenger 34.9596 |
| temperature_c | lightgbm | 1.207 | 1.355 | +10.9% | 86% | champion v1 kept: RMSE 1.2071 vs challenger 1.2071 |
| precipitation_mm | lstm | 0.315 | 0.437 | +28.1% | 95% | champion v2 kept: RMSE 0.3137 vs challenger 0.3146 |
| rain | lightgbm | 0.234 | 0.312 | +25.0% |  | champion v1 kept: RMSE 0.2344 vs challenger 0.2344 |
| humidity_pct | lightgbm | 6.446 | 7.318 | +11.9% | 86% | champion v1 kept: RMSE 6.4456 vs challenger 6.4456 |
| uv_index | random_forest | 0.307 | 0.367 | +16.2% | 87% | champion v1 kept: RMSE 0.3074 vs challenger 0.3074 |
| wind_speed_kmh | ridge | 2.398 | 3.119 | +23.1% | 82% | champion v1 kept: RMSE 2.3978 vs challenger 2.3978 |
| wind_direction_deg | random_forest | 70.461 | 76.525 | +7.9% |  | champion v1 kept: RMSE 70.4608 vs challenger 70.4608 |

RMSE for wind direction is in degrees; rain is a probability (RMSE = √Brier).
