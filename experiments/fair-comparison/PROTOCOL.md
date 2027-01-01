# Fair comparison of the command supervisors: protocol

Status: fixed on 2027-01-01, before any decisive run. Simulation only.

## 1. Question

At equal equipment, on routes the aircraft can fly, does the HJB residual supervisor follow the path better than
(P1) the same autopilot without a residual and (P2) the tabular-Q supervisor?

## 2. Why the stored benchmark cannot answer it

| # | Problem | Evidence | Change here |
|---|---|---|---|
| 1 | The reference is the aircraft's own position until it nears target altitude; Q and HJB never start the path in 14 of 20 cases | `missions.py` `MissionGuidance._climb_command`; stored `steps.jsonl` | Air start on the path; path scored from t = 0 |
| 2 | Each path is anchored where that aircraft happens to be | `missions.py` `MissionGuidance._compact_mission_command`, `_orbit_command` | One path per scenario, fixed in advance |
| 3 | The TECS helper runs only in residual modes | `runtime.py` `Runtime._run_energy_helper` | TECS is a switch crossed with the supervisor |
| 4 | Errors are taken against the shifted command | `benchmark/records.py` `EpisodeRecorder.observe` | Errors against the nominal command |
| 5 | The rudder loop regulates ground-relative lateral velocity, so in wind it holds the nose along the ground track and creates sideslip | `autopilot.py` `coordinated_turn_hold`; section 7 | Air-relative lateral velocity |
| 6 | 14 of 16 circle scenarios need more than the 45 deg roll limit when flying downwind | `atan((V+W)^2/(gR))` from the scenario table | Routes need at most 35 deg |
| 7 | Turbulence is about 10 times weaker than its label | measured std 0.09-0.10 for label 1 | White noise scaled by `1/sqrt(Ts)` |
| 8 | One seed per scenario; the scenario set may have shaped the method | `benchmark/scenarios.py` `REFERENCE_BENCHMARK_SCENARIOS` | 24 new scenarios, 10 seeds each |

## 3. What would convince a reader who knows the field

The same path, start, wind and seeds for every arm; an autopilot that tracks when unassisted; the supervisor's effect
separated from TECS; a simple classical remedy as a competitor; uncertainty over scenarios; losses shown beside gains.

The first design that comes to mind, rescoring the stored logs after path start, fails here: only six scenarios remain,
their paths differ between arms, and the autopilot underneath diverges in wind.

## 4. Design

Arms (7): {no residual, Q, HJB} x {TECS off, TECS on}, plus `course`: no residual, TECS off, with the heading command
corrected by the measured crab angle (course minus heading), the textbook remedy for wind.
With TECS on, its trigger is `||wind|| + 2 sigma >= 4` in every arm. Supervisors are used as published: empty table,
online learning, unchanged rewards and constants. They receive the labelled sigma.

Scenarios (24), drawn once with `numpy.random.default_rng(20270101)` and stored before any run:
airspeed V in [25, 38] m/s, wind speed W in [4, 10] m/s with uniform direction, vertical wind in [-1, 1] m/s,
turbulence sigma in [0.5, 2.0] m/s, turn direction +/-1, radius R set so that `atan((V+W)^2/(gR))` is uniform in
[20, 35] deg. Path: 300 m straight north, then the tangent circle, at 200 m altitude, for 90 s.
Start: wings-level 35 m/s trim state on the path, identical in all arms.
Seeds: 9001-9010, the same turbulence sequence in every arm. 7 x 24 x 10 = 1680 episodes.

Left out: constant body-frame gusts (a wind that turns with the aircraft is not physical), take-off and climb, and
`fight_mode` (not a circle; its feasibility was not assessed). Nothing is claimed about them.

## 5. Measures

- Primary: path RMS over the whole run, using geometric distance to the fixed path, capped at 500 m.
- Cost: altitude RMS and airspeed RMS against the nominal command; actuator activity; time above 0.98 saturation.
- Failure: non-finite state, altitude below 50 m, or path distance above 500 m. Failed runs stay in with the cap.

## 6. What counts as success (fixed before the run)

Unit: scenario, after averaging its 10 seeds. Each of P1 and P2, both with TECS on, is SUPPORTED only if all hold:

1. median relative reduction of path RMS over the 24 scenarios is at least 10%;
2. two-sided sign-flip permutation test over scenarios, Holm-corrected for P1 and P2, p < 0.05;
3. HJB is better in at least 16 of 24 scenarios;
4. HJB has no more failures, and its median altitude RMS and airspeed RMS are at most 10% worse.

Otherwise it is NOT SUPPORTED. The 10% margin is a judgement about what matters in practice, not a derived number.
Secondary, no verdict: the same contrasts with TECS off, the effect of TECS alone, and HJB against `course`.
Every table shows the worst scenario beside the median. All runs are reported.

## 7. Exploration already done (decides nothing)

- Unassisted autopilot, one seed, 70 s, last 40 s: ground-relative -> air-relative slip feedback changes mean path
  error from 582 to 12 m (V 35, R 400, wind 6 N / 6 E) and from 629 to 15 m (wind 10 E); in calm air both give 1.8 m.
  At wind 10 N headwind the error does not change (22 m).
- All six factorial arms survived one 60 s case. Only survival, minimum altitude and timing were printed for the
  supervised arms with the new setup; their path errors were not looked at.
- Known beforehand: the stored results, and an ablation on the old benchmark in which TECS gave most of the altitude gain.

## 8. Checks before the decisive run

1. Defaults unchanged: existing tests pass and six stored full-duration episodes reproduce within 0.3%.
2. Calm circle: path error at most 2 m in steady state. Measured turbulence std within 15% of its label.
3. A supervisor forced to no-op with TECS off equals the no-residual arm exactly.
4. All arms of a scenario share path, start state and turbulence sequence (hashes stored).
5. A reader who did not write the code reviews it.

If a check fails, the decisive run does not start. After it starts, no constant changes; any deviation is listed here.

## 9. Files and cost

New behaviour sits behind switches that default to the published behaviour. New results go to this folder; published
results are not touched. One 60 s episode took 5-10 s, so about 6 CPU-hours, or about 40 minutes on 10 processes.


## 10. Definitions fixed before the run (added with the implementation, no result seen)

- Path error: distance to the 300 m segment line until the along-track progress reaches 300 m, then `|distance to centre - R|`.
  The switch to the circle is one-way. The circle centre is `(300, turn * R)` in N/E, fixed per scenario.
- A failed run stops. Its remaining time enters the path RMS with the cap of 500 m; its altitude and airspeed RMS cover the
  flown time only, and the number of failures is shown beside them.
- Scenario value: mean over the 10 seeds of the per-run measure. Contrast per scenario: ratio HJB / other.
  Reduction = 1 - ratio. "Better" means ratio < 1. Condition 4 uses the median over scenarios of the altitude and airspeed ratios.
- Permutation test: statistic is the mean over scenarios of log(ratio); 100 000 random sign flips, generator seed 20270102,
  p = (1 + count(|T*| >= |T|)) / (1 + 100 000).
- `course` arm: heading command = guidance course + (psi - chi), with chi the ground-track angle from the inertial velocity.
- The slip feedback is air-relative and the turbulence is rescaled in all seven arms. The learner seed is the run seed.
- Supervisor inputs: nominal command errors as published, and the path error above as cross-track (segment) or radial (circle)
  error; the reference point is the closest point on the fixed path.


## 11. Two decisions taken after the code was built and before any decisive run

No path error of a Q or HJB arm had been seen. What was known: on four invented scenarios, unassisted arms only, the choice in
(a) changed path RMS mostly by under 5%, and once from 13.3 to 15.3 m.

- (a) Lookahead at the end of the segment. The published law shortens it to 1 m; a constant 80 m is the usual alternative. The main
  campaign keeps the published law, because section 2 lists every intended change and this is not one. The three TECS-on arms are
  also flown with the constant lookahead (3 x 24 x 10 = 720 runs, same scenarios and seeds). P1 or P2 is SUPPORTED only if all
  conditions of section 6 hold in both campaigns; holding in one only is reported as NOT SUPPORTED, sensitive to the lookahead.
- (b) The learner's random stream is separated from the turbulence stream: learner seed = run seed + 1 000 000. This replaces the
  last sentence on seeds in section 10. In the published code both start from the same seed.

## 12. Independent review before the run (section 8, item 5)

A separate automated review pass, which had not written the code, checked it against this protocol and found nothing that favours an
arm. Two defects were fixed before the run: a divergence that raises `math domain error` now counts as a failure instead of
stopping the campaign, and `analyse` refuses two tables flown with different source code. This is not an independent human review.

## 13. After the run

All 2,400 runs finished and none failed. Neither P1 nor P2 is supported; see [RESULTS.md](RESULTS.md). No rule above was changed after the
results were seen. Since then the corrected behaviour is the default of the simulator and the published one has a name
(`PUBLISHED_OPTIONS`), which reverses the first sentence of section 9; a sample of 20 stored runs reproduces exactly with that code.
The repository history was rewritten for publication, so the order of protocol and results cannot be checked from it.
