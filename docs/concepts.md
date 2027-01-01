# Concepts

## The loop

![Route, supervisor, autopilot and aircraft in one loop](../assets/architecture-light.svg#gh-light-mode-only)
![Route, supervisor, autopilot and aircraft in one loop](../assets/architecture-dark.svg#gh-dark-mode-only)

| Word | Meaning |
| --- | --- |
| Command | What the autopilot is asked to hold: airspeed `Va_c`, altitude `h_c` and heading `chi_c`, written `r = [Va_c, h_c, chi_c]` |
| Route, profile | Where to fly. It gives the command at every moment. |
| Supervisor | Code that may add a small shift, the *residual*, to the command: `r + Δr`. The sum is limited before the autopilot sees it. |
| Autopilot | Turns the command into elevator, aileron, rudder and throttle |
| Path error | Horizontal distance between the aircraft and its path |
| Crab angle | Angle between the nose and the track over the ground. In crosswind an aircraft must point into the wind to stay on its path. |

The supervisor never commands an actuator. Whatever it learns or decides, the autopilot keeps flying the aircraft.

## One simulation step

`Runtime.step()` in `src/uavsim/runtime.py` does this every 0.01 s:

1. The route gives airspeed, altitude and heading.
2. The wind model gives steady wind and the next gust.
3. The supervisor, if there is one, picks its residual. The command is limited.
4. The [energy helper](controllers.md#energy-allocation-helper) runs if it is switched on. It is off by default.
5. The autopilot computes the actuator commands.
6. The actuators apply their limits and their lag.
7. Forces and moments move the 12 states forward with a fourth-order Runge-Kutta step.
8. A learning supervisor sees the result and updates itself.

The live server sends the state to its clients about ten times per second. The 3D view draws between these samples; what it smooths never flows back into the simulation.

## State and axes

```text
x = [pn, pe, pd,  u, v, w,  phi, theta, psi,  p, q, r]
```

Position is north, east, down in metres, so the altitude is `-pd`. Velocities and rates are in body axes: forward, right, down. Angles are roll, pitch and yaw in radians.

Wind components say where the air moves **to**: `--wind-e 8` is air moving east at 8 m/s, which pilots call a westerly wind.

## Routes

| Route | Shape |
| --- | --- |
| `loiter_orbit`, `runway_takeoff_accel_200` | Take-off from rest on the runway, climb to 200 m, a straight leg of 200 m, then a circle of 200 m diameter |
| `route_circle`, `route_figure_eight`, `route_racetrack`, `route_square`, `route_survey`, `route_spiral`, `route_custom` | Take-off and climb, then a [path fixed on the ground](routes.md), lap after lap |
| `fight_mode` | Take-off, climb to 240 m, then fast S-turns with climbs and dives |
| `FixedPath` in Python | Starts in the air: 300 m straight north, then a circle of your radius, side and airspeed. The fair comparison and the Gymnasium environment use it. |

`takeoff_climbout_200`, `high_speed_climb_s_turn_200`, `straight_climb_altitude_hold`, `figure_eight` and `racetrack` are accepted too, but fly the same mission as `loiter_orbit`. They are kept because the stored benchmark of the paper uses the names.

In `fight_mode` the point to follow moves with the aircraft and stays ahead of it, so that a slow or disturbed aircraft does not lose it. A path error is therefore not defined there.

## Speed range

The autopilot has a set of gains for each of nine airspeeds: 25, 35, 50, 75, 100, 125, 150, 175 and 200 m/s. Between them it interpolates. In the standard mission the commanded airspeed rises from 25 to 90 m/s in the climb, is about 70 m/s on the straight leg and about 25 m/s on the circle.

## Simulator and web page

```text
web page  --- command (JSON) --->  uavsim serve  (one simulation per connection)
          <-- state, 10 per second --
```

Any program can take the place of the web page; see the [WebSocket API](api-websocket.md).

## Limits

- The aircraft is rigid: 1.56 kg, 1.42 m wing span (`src/uavsim/configs/aircraft/small_mav.yaml`). There is no landing.
- The measurements have no sensor noise.
- The aircraft in the 3D view is a drawing. Its shape has no influence on the flight.
- `fight_mode` is a stress test for the code and the view, not air combat.
