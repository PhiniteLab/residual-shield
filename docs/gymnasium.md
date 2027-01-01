# Gymnasium environment and your own controller

The simulator has one Gymnasium environment, `uavsim/PathFollow-v0`. A small fixed-wing aircraft flies 300 m straight north and then around a circle, in wind and gusts. An autopilot flies it. Your policy corrects the three commands the autopilot follows: airspeed, altitude and heading.

A policy trained here also flies in the plain simulator and in the fair comparison, without changes.

```bash
pip install 'gymnasium>=1.0'      # or install this package with its extra "rl"
```

```python
import gymnasium
import uavsim.envs                # registers the environment

env = gymnasium.make("uavsim/PathFollow-v0")
observation, info = env.reset(seed=1)
done = False
while not done:
    observation, reward, terminated, truncated, info = env.step(env.action_space.sample())
    done = terminated or truncated
```

`examples/gymnasium_policy.py` flies a random and a zero policy and prints both path errors.

## Episode

| | |
| --- | --- |
| One step | 0.1 s: one action, held for ten autopilot samples |
| Route and wind | Drawn at every `reset` from the distribution of the fair comparison: 25 to 38 m/s airspeed, 4 to 10 m/s wind, turbulence, left or right turn. `info` of `reset` holds the `scenario` and the `turbulence_seed`. |
| Truncated | After 90 s, which is 900 steps |
| Terminated | Below 50 m (`low_altitude`), more than 500 m off the path (`off_path`), or a diverged state (`non_finite`). `info["failure"]` names the reason. |
| Seed | `reset(seed=...)` fixes route, wind, gusts and so the whole flight |

Options of `gymnasium.make`:

| Option | Default | Meaning |
| --- | --- | --- |
| `scenario` | `None` | A `Scenario` to fly every time instead of a random one |
| `base` | `"course"` | The aircraft without your policy. `course` steers the ground track. `none` steers the nose, drifts in crosswind and leaves more to correct. `none+tecs` adds the energy helper to `none`. |
| `continuous` | `True` | `False` gives seven discrete actions |
| `duration_s` | `90.0` | Length of an episode |

## Action

`Box(-1, 1, (3,), float32)`. Values outside are clipped.

| Index | Shifts | At 1.0 |
| --- | --- | --- |
| 0 | commanded airspeed | +2 m/s |
| 1 | commanded altitude | +10 m |
| 2 | commanded heading | +3 degrees, to the right |

With `continuous=False` the action is `Discrete(7)`, the residuals of the published supervisors: 0 nothing, 1 and 2 airspeed +2 and -2 m/s, 3 and 4 altitude +10 and -10 m, 5 and 6 heading +3 and -3 degrees.

The zero action changes nothing. The flight is then bit for bit the flight of the autopilot alone.

## Observation

`Box(-1, 1, (16,), float32)`. Each entry is a value divided by its scale and clipped. Errors are "measured minus wanted". Right and up are positive.

| Index | Name | Value | Scale |
| --- | --- | --- | --- |
| 0 | `path_error` | distance to the right of the path | 25 m |
| 1, 2 | `track_angle_sin`, `track_angle_cos` | ground track against the path direction | 1 |
| 3 | `crab_angle` | nose against the ground track | 45 degrees |
| 4 | `tailwind` | ground speed minus airspeed | 20 m/s |
| 5 | `airspeed_error` | airspeed minus its command | 15 m/s |
| 6 | `altitude_error` | altitude minus its command | 20 m |
| 7 | `climb_rate` | vertical speed | 10 m/s |
| 8 | `roll` | roll angle | 90 degrees |
| 9 | `pitch` | pitch angle | 45 degrees |
| 10 | `roll_rate` | body rate p | 4 rad/s |
| 11 | `pitch_rate` | body rate q | 1 rad/s |
| 12 | `yaw_rate` | body rate r | 2 rad/s |
| 13 | `turn_curvature` | one over the circle radius, right turns positive | 0.01 1/m |
| 14 | `straight_left` | distance until the circle starts | 300 m |
| 15 | `actuator_use` | largest deflection as a fraction of its limit | 1 |

Not observed: the gusts to come, the integrators inside the autopilot and the lag of the actuators. The measurements have no sensor noise.

## Reward

```text
reward = 1 / (1 + path_error / 5 m) - 0.05 * mean(action²)
```

| Path error | Action | Reward |
| --- | --- | --- |
| 0 m | zero | 1.00 |
| 5 m | zero | 0.50 |
| 15 m | zero | 0.25 |
| 0 m | all three at a limit | 0.95 |

The path error is the horizontal distance to the path, as in the fair comparison. Without an action the reward is always positive, so ending an episode early never pays. Altitude and airspeed are not rewarded; the autopilot holds them, and `info` reports `altitude_error_m` and `airspeed_error_mps`. Both constants are at the top of `uavsim/envs/path_follow.py`.

## Your own controller

A controller is any callable that takes the observation and returns the three numbers of an action. It does not need Gymnasium.

```python
from uavsim.fair_comparison.design import ARMS, draw_scenarios
from uavsim.fair_comparison.flight import fly
from uavsim.policy import fly_policy

def controller(observation):
    return [0.0, 0.0, 15.0 * observation[3]]    # turn the nose into the wind

route = draw_scenarios()[0]
print(fly(route, ARMS["none"], seed=1).path_rms_m)                     # the autopilot alone
print(fly_policy(route, controller, seed=1, base="none").path_rms_m)   # with your controller
```

- `fly_policy(scenario, controller, seed, base=...)` flies and scores one run by the rules of the fair comparison. Route, wind and gusts equal those of `fly` with the same seed.
- `attach_policy(runtime, controller)` lets the controller supervise any `Runtime`; call `runtime.step()` as usual. The path entries of the observation mean something on a line and on a circle, not in a climb or in Fight Mode.
- For discrete actions return `DISCRETE_ACTIONS[index]`.
- A trained network fits the same way. With Stable-Baselines3, for example: `lambda observation: model.predict(observation, deterministic=True)[0]`.
- A controller with a memory of its own must be reset by you before each flight.
- The web interface offers the three built-in controllers only.

`examples/bring_your_own_controller.py` is a complete script.

## Good practice

- Train on random routes (the default). Keep the 24 routes of `draw_scenarios()` with the seeds 9001 to 9010 for the final test.
- Compare with the zero action on the same routes. Over the 24 routes of the fair comparison the autopilot alone has a path error of 1.3 to 6.0 m RMS with `base="course"` and of 5.8 to 18.1 m with `base="none"` (mean of ten seeds per route), so `course` leaves little to gain.
- Report `path_rms_m`. It counts the time after a failure with 500 m; a mean over the flown time alone would hide crashes.
- The simulator is plain Python. On a desktop processor one process made 50 to 90 environment steps per second, so an episode of 90 s takes 10 to 18 s. Use `gymnasium.make_vec(..., vectorization_mode="async")` to use more processor cores.
