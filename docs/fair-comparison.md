# Fair comparison

Does a supervisor on top of the autopilot keep the aircraft closer to its path? This page gives the answer for the controllers in this repository, and the recipe for testing yours.

## Result

![Path error of four controllers on 24 routes](../assets/path-error-light.svg#gh-light-mode-only)
![Path error of four controllers on 24 routes](../assets/path-error-dark.svg#gh-dark-mode-only)

- **The HJB supervisor gives no meaningful gain.** At best it lowers the median path error by about 1% against no supervisor, and not at all against Q-learning. The goal fixed before the flights was 10%.
- **Correcting the heading by the crab angle does.** This textbook remedy cuts the median error from 10.9 m to 2.7 m, and it beats the HJB supervisor on all 24 routes.
- **The energy helper of the paper raises the altitude error**, in the median from 0.4 m to 7.2 m. It does not improve path tracking.

None of the 2,400 flights failed. The crab-angle correction is now the default of the simulator, and the energy helper is off.

The chart shows the controllers without the energy helper. The verdict itself was reached with the helper in every controller, as the paper uses it; the numbers are in [RESULTS.md](../experiments/fair-comparison/RESULTS.md).

## Why it is fair

- **Same conditions.** Each controller flies the same 24 routes with the same wind and, for each of 10 seeds, the same gusts.
- **Same equipment.** Every controller gets the energy helper, or none does. In the benchmark of the paper only the supervisors had it.
- **Rule first.** Question, routes, measures and the rule for success were written down before the decisive flights: [PROTOCOL.md](../experiments/fair-comparison/PROTOCOL.md).
- **No hiding of crashes.** After a failure the rest of the flight counts with an error of 500 m.
- **Costs count too.** A gain on the path must not be paid with altitude, airspeed or crashes.

## Test your controller

```python
from uavsim.fair_comparison.design import ARMS, SEEDS, draw_scenarios
from uavsim.fair_comparison.flight import fly
from uavsim.policy import fly_policy

def controller(observation):
    return [0.0, 0.0, 15.0 * observation[3]]    # turn the nose into the wind

for route in draw_scenarios()[:2]:              # all 24 for a real answer
    for seed in SEEDS[:1]:                      # and all ten seeds
        alone = fly(route, ARMS["none"], seed)
        yours = fly_policy(route, controller, seed, base="none")
        print(route.name, round(alone.path_rms_m, 1), round(yours.path_rms_m, 1))
```

Develop on other routes (`draw_scenario` with a random generator of your own) and keep these 24 for the final test. Compare with `ARMS["course"]` as well: beating an autopilot that drifts in the wind is easy, beating one that corrects for it is not.

## What it does not say

The result holds for these controllers, in this simulator, on these routes. It says nothing about a real aircraft, and it is no verdict on learning in general. All claims with their limits are in [CLAIMS.md](../experiments/CLAIMS.md).
