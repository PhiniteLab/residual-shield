# Fair comparison: results

## Verdicts

A claim is supported only if every condition holds in both campaigns.

**P1: NOT SUPPORTED**

| Condition | Required | Main | Holds | Lookahead | Holds |
|---|---|---|---|---|---|
| 1 median path reduction | >= 0.10 | 0.0079217 | no | 0.010486 | no |
| 2 sign-flip p, Holm | < 0.05 | 0.01058 | yes | 5.9999e-05 | yes |
| 3 scenarios with HJB better | >= 16 | 19 | yes | 19 | yes |
| 4a extra failures of HJB | <= 0 | 0 | yes | 0 | yes |
| 4b median altitude RMS ratio | <= 1.10 | 1.0843 | yes | 1.0789 | yes |
| 4c median airspeed RMS ratio | <= 1.10 | 1.0246 | yes | 1.0239 | yes |

**P2: NOT SUPPORTED**

| Condition | Required | Main | Holds | Lookahead | Holds |
|---|---|---|---|---|---|
| 1 median path reduction | >= 0.10 | -0.0018659 | no | -0.00040951 | no |
| 2 sign-flip p, Holm | < 0.05 | 0.19284 | no | 0.12176 | no |
| 3 scenarios with HJB better | >= 16 | 7 | no | 8 | no |
| 4a extra failures of HJB | <= 0 | 0 | yes | 0 | yes |
| 4b median altitude RMS ratio | <= 1.10 | 1.0148 | yes | 1.0253 | yes |
| 4c median airspeed RMS ratio | <= 1.10 | 0.95749 | yes | 0.95827 | yes |

## Campaign `main`

### Contrasts (ratio first / second; below 1 favours the first)

| Contrast | Path median | Path worst | Better | Altitude median / worst | Airspeed median / worst | Failed |
|---|---|---|---|---|---|---|
| P1: hjb+tecs / none+tecs | 0.992 | 1.031 (s02) | 19 of 24 | 1.084 / 1.775 | 1.025 / 1.914 | 0 / 0 |
| P2: hjb+tecs / q+tecs | 1.002 | 1.109 (s22) | 7 of 24 | 1.015 / 1.096 | 0.957 / 1.018 | 0 / 0 |
| P1 without TECS: hjb / none | 1.000 | 1.070 (s19) | 16 of 24 | 3.549 / 16.835 | 1.378 / 3.282 | 0 / 0 |
| P2 without TECS: hjb / q | 1.001 | 1.236 (s10) | 9 of 24 | 0.995 / 1.342 | 0.987 / 1.149 | 0 / 0 |
| TECS alone: none+tecs / none | 0.997 | 1.158 (s03) | 13 of 24 | 17.533 / 41.019 | 5.858 / 9.526 | 0 / 0 |
| HJB against course: hjb / course | 3.977 | 13.600 (s15) | 0 of 24 | 3.443 / 17.251 | 1.395 / 3.358 | 0 / 0 |
| HJB with TECS against course: hjb+tecs / course | 3.861 | 13.497 (s15) | 0 of 24 | 23.750 / 45.009 | 5.933 / 10.909 | 0 / 0 |

### Arms (median / worst over scenarios)

| Arm | Failures | path_rms_m | max_path_error_m | final_path_error_m | altitude_rms_m | airspeed_rms_mps | activity | saturation_fraction | tecs_active_fraction | residual_active_fraction |
|---|---|---|---|---|---|---|---|---|---|---|
| none | 0 | 10.9 / 18.1 | 21.9 / 34.4 | 9.8 / 23.8 | 0.403 / 1.09 | 0.492 / 0.928 | 0.0238 / 0.0328 | 0 / 0 | 0 / 0 | 0 / 0 |
| q | 0 | 10.7 / 18 | 22.8 / 35 | 9.39 / 23.7 | 1.68 / 3.95 | 1.05 / 2.01 | 0.0248 / 0.0343 | 0 / 0 | 0 / 0 | 0.292 / 0.857 |
| hjb | 0 | 11 / 18 | 22.8 / 33.1 | 9.69 / 23.6 | 1.47 / 3.76 | 0.806 / 1.35 | 0.0247 / 0.0344 | 0 / 0 | 0 / 0 | 0.133 / 0.413 |
| none+tecs | 0 | 11.3 / 17.5 | 22.9 / 34 | 8.35 / 24.3 | 7.15 / 11.5 | 2.9 / 4.5 | 0.0253 / 0.0342 | 0 / 0 | 1 / 1 | 0 / 0 |
| q+tecs | 0 | 10.9 / 17.7 | 23 / 35.1 | 7.58 / 23.7 | 8.43 / 11.7 | 3.37 / 4.94 | 0.0268 / 0.0361 | 0 / 0 | 1 / 1 | 0.71 / 0.958 |
| hjb+tecs | 0 | 11 / 17.7 | 23.1 / 34.6 | 7.22 / 23.6 | 8.69 / 12.5 | 3.12 / 4.39 | 0.0266 / 0.0358 | 0 / 0 | 1 / 1 | 0.537 / 0.947 |
| course | 0 | 2.75 / 6.03 | 8.73 / 23.5 | 1.32 / 3.68 | 0.42 / 0.76 | 0.496 / 0.915 | 0.0234 / 0.0328 | 0 / 0 | 0 / 0 | 0 / 0 |

### Path ratio per scenario

| Scenario | P1: hjb+tecs / none+tecs | P2: hjb+tecs / q+tecs | P1 without TECS: hjb / none | P2 without TECS: hjb / q | TECS alone: none+tecs / none | HJB against course: hjb / course | HJB with TECS against course: hjb+tecs / course |
|---|---|---|---|---|---|---|---|
| s01 | 1.000 | 1.000 | 1.000 | 1.000 | 0.995 | 2.189 | 2.177 |
| s02 | 1.031 | 1.011 | 0.984 | 1.000 | 1.078 | 3.221 | 3.639 |
| s03 | 0.992 | 0.998 | 0.998 | 1.024 | 1.158 | 1.414 | 1.628 |
| s04 | 0.965 | 1.005 | 1.022 | 1.044 | 0.980 | 5.549 | 5.136 |
| s05 | 0.972 | 0.993 | 0.991 | 0.998 | 0.965 | 9.058 | 8.572 |
| s06 | 1.019 | 1.084 | 1.000 | 1.016 | 1.023 | 3.208 | 3.345 |
| s07 | 0.916 | 1.017 | 0.979 | 0.975 | 0.984 | 6.446 | 5.936 |
| s08 | 0.980 | 1.001 | 0.995 | 0.997 | 0.978 | 3.946 | 3.806 |
| s09 | 0.973 | 0.993 | 0.972 | 1.011 | 0.949 | 2.966 | 2.816 |
| s10 | 0.991 | 0.985 | 1.069 | 1.236 | 1.115 | 1.947 | 2.013 |
| s11 | 0.992 | 1.033 | 1.000 | 1.067 | 1.042 | 1.945 | 2.011 |
| s12 | 1.000 | 1.001 | 1.000 | 1.000 | 0.897 | 7.144 | 6.406 |
| s13 | 0.976 | 1.003 | 0.991 | 1.008 | 1.005 | 6.903 | 6.826 |
| s14 | 0.957 | 1.005 | 0.984 | 1.000 | 0.986 | 7.031 | 6.736 |
| s15 | 1.013 | 1.000 | 0.999 | 1.001 | 0.979 | 13.600 | 13.497 |
| s16 | 0.974 | 1.003 | 0.996 | 1.000 | 1.073 | 3.733 | 3.916 |
| s17 | 1.000 | 1.000 | 1.000 | 1.000 | 0.980 | 3.261 | 3.196 |
| s18 | 0.998 | 0.998 | 1.004 | 1.001 | 1.007 | 2.514 | 2.517 |
| s19 | 0.978 | 0.961 | 1.070 | 1.043 | 1.114 | 2.289 | 2.329 |
| s20 | 0.994 | 1.009 | 0.981 | 1.007 | 0.999 | 4.403 | 4.460 |
| s21 | 1.000 | 1.005 | 1.000 | 1.000 | 0.991 | 4.007 | 3.970 |
| s22 | 0.993 | 1.109 | 1.000 | 1.057 | 0.883 | 4.269 | 3.743 |
| s23 | 0.965 | 0.987 | 1.023 | 1.015 | 1.012 | 4.275 | 4.079 |
| s24 | 0.996 | 1.012 | 1.005 | 0.992 | 1.032 | 4.100 | 4.192 |

## Campaign `lookahead`

### Contrasts (ratio first / second; below 1 favours the first)

| Contrast | Path median | Path worst | Better | Altitude median / worst | Airspeed median / worst | Failed |
|---|---|---|---|---|---|---|
| P1: hjb+tecs / none+tecs | 0.990 | 1.005 (s02) | 19 of 24 | 1.079 / 1.755 | 1.024 / 1.913 | 0 / 0 |
| P2: hjb+tecs / q+tecs | 1.000 | 1.112 (s22) | 8 of 24 | 1.025 / 1.116 | 0.958 / 1.010 | 0 / 0 |

### Arms (median / worst over scenarios)

| Arm | Failures | path_rms_m | max_path_error_m | final_path_error_m | altitude_rms_m | airspeed_rms_mps | activity | saturation_fraction | tecs_active_fraction | residual_active_fraction |
|---|---|---|---|---|---|---|---|---|---|---|
| none+tecs | 0 | 11.4 / 18.6 | 23.1 / 35.4 | 8.35 / 24.1 | 7.14 / 11.5 | 2.92 / 4.52 | 0.0246 / 0.0339 | 0 / 0 | 1 / 1 | 0 / 0 |
| q+tecs | 0 | 11.2 / 18.4 | 23.6 / 35.2 | 7.27 / 24 | 8.44 / 11.8 | 3.36 / 4.92 | 0.0262 / 0.0357 | 0 / 0 | 1 / 1 | 0.707 / 0.954 |
| hjb+tecs | 0 | 11.1 / 18.4 | 23.1 / 34.8 | 7.35 / 24 | 8.8 / 12.2 | 3.13 / 4.44 | 0.0259 / 0.0356 | 0 / 0 | 1 / 1 | 0.517 / 0.943 |

### Path ratio per scenario

| Scenario | P1: hjb+tecs / none+tecs | P2: hjb+tecs / q+tecs |
|---|---|---|
| s01 | 1.000 | 1.000 |
| s02 | 1.005 | 1.052 |
| s03 | 0.988 | 1.008 |
| s04 | 0.968 | 1.000 |
| s05 | 0.975 | 0.994 |
| s06 | 1.001 | 1.059 |
| s07 | 0.901 | 0.981 |
| s08 | 0.981 | 1.001 |
| s09 | 0.981 | 1.010 |
| s10 | 0.987 | 0.991 |
| s11 | 0.992 | 1.036 |
| s12 | 1.000 | 1.001 |
| s13 | 0.975 | 1.000 |
| s14 | 0.960 | 1.005 |
| s15 | 0.991 | 1.000 |
| s16 | 0.966 | 0.996 |
| s17 | 1.000 | 1.000 |
| s18 | 0.999 | 0.997 |
| s19 | 0.985 | 0.972 |
| s20 | 0.991 | 1.007 |
| s21 | 1.000 | 1.005 |
| s22 | 0.993 | 1.112 |
| s23 | 0.963 | 1.011 |
| s24 | 0.994 | 0.993 |
