# Controllers

Every controller here flies the same aircraft with the same autopilot. They differ only in what they add to the command.

| Name in the code | In short | Adds to the command |
| --- | --- | --- |
| `fixed_matlab_autopilot` | autopilot alone | nothing |
| `online_q_learning` | learns a table while it flies | one of seven small steps |
| `sharq_hjb` | the supervisor of the [paper](https://arxiv.org/abs/2606.01397): scores and filters the same steps before it acts | one of seven small steps |
| your own | any Python callable | up to 2 m/s, 10 m and 3 degrees, [see here](gymnasium.md#your-own-controller) |

Do the two supervisors help? Measured on equal terms: [hardly](fair-comparison.md). They are examples to build on and to beat.

## The autopilot

A cascade of classical loops holds airspeed, altitude and heading. Its gains follow the airspeed. By default it steers the track over the ground instead of the nose, that is, it corrects for the crab angle. This is the largest single gain in the whole project, and it needs no learning. `RuntimeOptions(heading_reference="heading")` switches it off.

## The seven steps

Both built-in supervisors choose from the same list:

| Index | Step |
| --- | --- |
| 0 | nothing |
| 1, 2 | airspeed command +2, -2 m/s |
| 3, 4 | altitude command +10, -10 m |
| 5, 6 | heading command +3, -3 degrees |

The sum of command and step is limited to the allowed range. In easy conditions (small errors, little wind) only step 0 is allowed, and near the load or actuator limits only steps 0, 1 and 4. Step 0 is always allowed.

## Q-learning

`src/uavsim/q_learning.py`. At each step it

1. turns seven measurements into a discrete state: airspeed, altitude and reference error, distance to the straight leg and to the circle, wind stress, and a flag for low energy;
2. lists the allowed steps;
3. takes the best one in its table, or now and then a random one while it trains;
4. gets a reward that falls with the tracking error, actuator saturation, load and the size of the step;
5. updates the table with one-step temporal-difference learning.

## HJB supervisor

`src/uavsim/sharq_hjb.py`, built on the Q-learning class. For each allowed step it

1. builds seven normalised features: the tracking errors, wind stress, actuator saturation and load factor;
2. predicts the features a short time ahead;
3. rates them with a quadratic value and a small value table solved from a discrete Hamilton-Jacobi-Bellman (HJB) equation;
4. drops steps whose predicted value, load or saturation grows too much (the *risk filter*);
5. takes the best remaining step by Q-value, HJB advantage and cost.

In strong disturbance it can fall back to the Q-learning choice. It works on a finite list of steps and a coarse table. It does not solve the continuous HJB equation, and the risk filter is not a safety certificate.

What it decided, and why, is in every [WebSocket frame](api-websocket.md#residual-supervisor-diagnostics).

## Energy-allocation helper

The paper adds an energy controller in the style of TECS (total energy control system, `src/uavsim/tecs.py`) to its two supervisors. It is off by default here: it did not improve path tracking and raised the altitude error. When it runs, it takes the adjusted airspeed and altitude commands and, before the actuators,

- replaces the pitch command of the autopilot (-10 to +15 degrees), except during take-off;
- raises the throttle to its own value if that is larger;
- adds at most 2 degrees of elevator.

In the published benchmark only the two supervisors had it, when their step was not "nothing" or when wind speed plus twice the turbulence reached 4 m/s. So there they differ from the plain autopilot by more than the command. `control_state.tecs_*` in the frames shows its values; they are zero when it does not run.

## Switches

`RuntimeOptions` in `src/uavsim/runtime.py` holds every switch of behaviour. `PUBLISHED_OPTIONS` is the set with which the numbers of the paper reproduce.

| Switch | Default | `PUBLISHED_OPTIONS` |
| --- | --- | --- |
| `slip_feedback` | `air`: the rudder removes slip through the air | `ground`: it removes drift over the ground |
| `tecs_policy` | `off` | `residual_modes`: only the two supervisors have the energy helper |
| `turbulence_scaling` | `white_noise`: as strong as its label | `legacy`: about ten times weaker |
| `heading_reference` | `course`: the ground track follows the path | `heading`: the nose does, so wind pushes the aircraft off |
| `load_factor` | `specific_force`: minus the body z force without gravity, over `m g` | `acceleration`: `1 - wdot/g`, about 1 in any steady turn |
