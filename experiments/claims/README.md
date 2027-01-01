# Claims

This file states the repository claims in code-facing language and links each claim to the implementation and result surfaces. The claims are intentionally limited to simulation behavior.

## Claim 1: residual supervision keeps the fixed autopilot in the loop

The residual supervisors do not command actuators directly. Their own output is only a clipped residual on:

```text
[Va_c, h_c, chi_c]
```

The fixed/gain-scheduled autopilot stays in the loop in every mode. In the published benchmark the residual modes also run an [energy-allocation helper](../../README.md#energy-allocation-helper) that acts on pitch, throttle, and elevator, so there they differ from the baseline by more than the command. It is off by default.

Code links:

- `backend/src/uavsim/runtime.py`
- `backend/src/uavsim/autopilot.py`
- `backend/src/uavsim/tecs.py`
- `backend/src/uavsim/q_learning.py`
- `backend/src/uavsim/sharq_hjb.py`

## Claim 2: the residual action space is finite and bounded

The residual action set contains no-op plus small airspeed, altitude, and heading command changes:

```text
no-op
+/- 2 m/s airspeed command
+/- 10 m altitude command
+/- 3 deg heading command
```

The adjusted command is clipped before it reaches the autopilot.

Code links:

- `backend/src/uavsim/q_learning.py`
- `backend/src/uavsim/sharq_hjb.py`

## Claim 3: the three controller modes share the same plant

The baseline, tabular Q residual mode, and HJB residual mode run through the same backend runtime, wind model, actuator model, autopilot code, force/moment model, integrator, and 12-state dynamics. In the published benchmark only the two residual modes run the [helper](../../README.md#energy-allocation-helper).

Code links:

- `backend/src/uavsim/runtime.py`
- `backend/src/uavsim/benchmark/`
- `backend/src/uavsim/dynamics.py`
- `backend/src/uavsim/forces_moments.py`

## Claim 4: HJB residual mode adds inspectable value and risk-filter diagnostics

The HJB residual supervisor scores finite candidate residuals with normalized tracking/stress features, a semi-discrete Bellman/HJB value surrogate, Hamiltonian-style advantage, and a CLF/CBF-style finite-action risk filter. Telemetry records the selected action and diagnostics.

Code links:

- `backend/src/uavsim/sharq_hjb.py`
- `docs/api-websocket.md`

Result links:

- `experiments/results/data/`
- `experiments/results/tables/`
- `experiments/results/figures/`

## Claim 5: result metrics are simulator diagnostics

The stored results report simulator metrics such as reference error, altitude error, airspeed error, actuator-command activity, saturation fraction, load factor, residual activity, and HJB residual diagnostics.

Boundaries:

- `control_energy_integral` is an actuator-command activity index, not physical fuel or battery energy.
- `safety_time_fraction` is an empirical simulator threshold fraction, not certification evidence.
- The HJB residual supervisor uses a finite residual-action abstraction; it is not a continuous high-dimensional HJB PDE solver.

## Claim 6: the HJB supervisor does not improve path tracking on equal terms

On 24 flyable routes with 10 seeds each, the HJB supervisor changes the median path error by about 1% against no supervisor and by about 0% against tabular Q. The margin fixed in advance was 10%. Correcting the heading by the crab angle is better than HJB on all 24 routes. This holds for the supervisor as published, in this simulator, on these routes.

The stored benchmark (`experiments/results/`) is no evidence for better path tracking: in 14 of 20 scenarios the Q and HJB flights never start the path, and the reference error is near zero until then.

Links:

- `experiments/fair-comparison/` (protocol, runs, results)
- `backend/src/uavsim/fair_comparison/`
