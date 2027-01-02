## Training run `train-20270102T0803Z` (reason: schedule)

Validation window: 2026-09-11 00:00 to 2027-01-01 06:00 UTC (2695 hours).

| Target | Best family | RMSE | Naive RMSE | Skill vs naive | Climatology RMSE | Skill vs climatology | P10-P90 coverage | Decision |
|---|---|---|---|---|---|---|---|---|
| aqi | lightgbm | 43.954 | 48.292 | +9.0% | 83.510 | +47.4% | 73% | champion v3 kept: RMSE 43.1719 vs challenger 43.9543 |
| temperature_c | lightgbm | 1.260 | 1.386 | +9.1% | 6.894 | +81.7% | 83% | champion v2 kept: RMSE 1.2568 vs challenger 1.2600 |
| precipitation_mm | lstm | 0.365 | 0.510 | +28.5% | 0.369 | +1.1% | 95% | champion v2 kept: RMSE 0.3629 vs challenger 0.3646 |
| rain | lightgbm | 0.234 | 0.312 | +25.2% | 0.239 | +2.3% |  | champion v3 kept: RMSE 0.2327 vs challenger 0.2338 |
| humidity_pct | lightgbm | 6.650 | 7.504 | +11.4% | 12.636 | +47.4% | 84% | champion v2 kept: RMSE 6.5977 vs challenger 6.6497 |
| uv_index | random_forest | 0.292 | 0.347 | +16.0% | 0.988 | +70.5% | 87% | champion v5 kept: RMSE 0.2881 vs challenger 0.2916 |
| wind_speed_kmh | ridge | 2.401 | 3.125 | +23.2% | 2.791 | +14.0% | 77% | champion v1 kept: RMSE 2.4031 vs challenger 2.4012 |
| wind_direction_deg | ridge | 72.552 | 78.692 | +7.8% | 88.120 | +17.7% |  | champion v4 kept: RMSE 72.5100 vs challenger 72.5515 |

Naive = the value 24 hours earlier; climatology = the training average for that hour of day. RMSE for wind direction is in degrees; rain is a probability (RMSE = √Brier).
