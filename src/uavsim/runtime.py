"""Closed-loop simulation runtime shared by the live server and the offline runner."""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from math import atan2, cos, degrees, pi, sqrt
from typing import Any, Literal, get_args, get_type_hints

import numpy as np

from .actuators import ActuatorState
from .atmosphere import sample_atmosphere
from .autopilot import Autopilot
from .disturbance import WindConfig
from .dynamics import mav_derivatives, mav_derivatives_from_forces, rk4_step
from .forces_moments import air_data, forces_moments
from .gain_schedule import GainSchedule, build_gain_schedule
from .guidance import wrap_deg
from .missions import (
    CRUISE_AIRSPEED_MPS,
    CRUISE_ALTITUDE_M,
    FIGHT_MODE_PROFILE,
    FIGHT_MODE_THROTTLE_FLOOR,
    RUNWAY_START_PROFILES,
    FixedPath,
    FixedPathMission,
    Lookahead,
    MissionGuidance,
    RouteMission,
)
from .modes import (
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    RESIDUAL_CONTROLLER_MODES,
    SHARQ_HJB_CONTROLLER_MODE,
    ControllerMode,
)
from .parameters import UAVParameters, build_default_parameters
from .q_learning import QLearningMetrics, TabularQLearningSupervisor
from .rotations import R_b_to_v
from .routes import ROUTES, Waypoint, build_route
from .sharq_hjb import SHARQHJBResidualSupervisor
from .tecs import TECSController, TECSState
from .wind import DrydenWind

AIR_START_AIRSPEED_MPS = 35.0


@dataclass(frozen=True)
class RuntimeOptions:
    """Behaviour switches of a runtime; :data:`PUBLISHED_OPTIONS` holds the published behaviour.

    Attributes
    ----------
    slip_feedback
        Lateral velocity the rudder loop drives to zero: relative to the
        ``ground`` or to the ``air``.
    tecs_policy
        ``residual_modes``: only Q and HJB run the TECS helper, when their
        residual acts or the disturbance is strong. ``off``: never.
        ``disturbance``: every mode, when the disturbance is strong.
    turbulence_scaling
        ``legacy`` is about ten times weaker than its label; ``white_noise``
        scales the discrete noise by ``1/sqrt(Ts)`` so that it matches.
        Supervisors and the TECS trigger always see the label.
    heading_reference
        ``heading`` tracks the guidance angle with the nose, ``course`` with
        the ground track, by adding the measured crab angle.
    load_factor
        ``specific_force``: minus the body z force without gravity, over
        ``m g``. ``acceleration``: ``1 - wdot/g``, which misses the load of a
        steady turn.
    """

    slip_feedback: Literal["ground", "air"] = "air"
    tecs_policy: Literal["residual_modes", "off", "disturbance"] = "off"
    turbulence_scaling: Literal["legacy", "white_noise"] = "white_noise"
    heading_reference: Literal["heading", "course"] = "course"
    load_factor: Literal["specific_force", "acceleration"] = "specific_force"

    def __post_init__(self) -> None:
        for name, annotation in get_type_hints(type(self)).items():
            if getattr(self, name) not in get_args(annotation):
                raise ValueError(f"{name} must be one of {get_args(annotation)}, not {getattr(self, name)!r}")


PUBLISHED_OPTIONS = RuntimeOptions(
    slip_feedback="ground",
    tecs_policy="residual_modes",
    turbulence_scaling="legacy",
    heading_reference="heading",
    load_factor="acceleration",
)
"""Behaviour of the published benchmark; its stored results reproduce only with these."""


@dataclass
class Runtime:
    """One simulated flight: plant, mission, autopilot, supervisors and wind.

    Build it with :meth:`create`, then call :meth:`step` once per autopilot
    sample period.

    Attributes
    ----------
    P
        Aircraft parameters; ``P.Ts`` is the autopilot sample time in seconds.
    x
        12-state vector: NED position, body velocity, Euler angles, body rates.
    mission
        Outer guidance loop; owns the profile and all mission state.
    controller_mode
        Selects the supervisor that may modify the nominal command.
    substeps
        Number of RK4 steps per autopilot sample.
    options
        Behaviour switches.
    air_start
        State and actuator positions that :meth:`reset` restores instead of the
        profile's own start.
    resets
        Number of restarts so far.
    """

    P: UAVParameters
    autopilot: Autopilot
    wind: WindConfig
    x: np.ndarray
    gain_schedule: GainSchedule
    mission: MissionGuidance
    actuators: ActuatorState = field(default_factory=ActuatorState)
    tecs: TECSController = field(default_factory=TECSController)
    q_learner: TabularQLearningSupervisor = field(default_factory=TabularQLearningSupervisor)
    sharq_hjb_learner: SHARQHJBResidualSupervisor = field(default_factory=SHARQHJBResidualSupervisor)
    t: float = 0.0
    controller_mode: ControllerMode = FIXED_CONTROLLER_MODE
    substeps: int = 5
    initial_altitude_m: float = CRUISE_ALTITUDE_M
    previous_load_factor_nz: float = 1.0
    options: RuntimeOptions = field(default_factory=RuntimeOptions)
    air_start: tuple[np.ndarray, np.ndarray] | None = None
    resets: int = 0

    @classmethod
    def create(cls, profile: str = "loiter_orbit", options: RuntimeOptions | None = None) -> Runtime:
        """Build a runtime at the start of a profile; an unknown name falls back to ``loiter_orbit``."""
        active_profile = profile if profile in RUNWAY_START_PROFILES else "loiter_orbit"
        P = build_default_parameters(compute_trim_and_gains=True, exact_source=True, Va=CRUISE_AIRSPEED_MPS)
        schedule = build_gain_schedule()
        x0 = P.initial_state().copy()
        x0[2] = -CRUISE_ALTITUDE_M
        if active_profile in RUNWAY_START_PROFILES:
            x0[:] = 0.0
            x0[2] = 0.0
        return cls(
            P=P,
            autopilot=Autopilot(P),
            wind=WindConfig(dryden=DrydenWind(P, enabled=True)),
            x=x0,
            gain_schedule=schedule,
            mission=_mission(active_profile),
            initial_altitude_m=0.0 if active_profile in RUNWAY_START_PROFILES else CRUISE_ALTITUDE_M,
            options=options if options is not None else RuntimeOptions(),
        )

    @classmethod
    def create_airborne(
        cls, path: FixedPath, options: RuntimeOptions, lookahead: Lookahead = "shrinking"
    ) -> Runtime:
        """Build a runtime at the start of a fixed path, in the wings-level 35 m/s trim."""
        trim = build_default_parameters(compute_trim_and_gains=True, exact_source=True, Va=AIR_START_AIRSPEED_MPS)
        start = trim.initial_state().copy()
        start[:3] = 0.0, 0.0, -path.altitude_m
        rt = cls.create(options=options)
        rt.mission = FixedPathMission(path, lookahead)
        rt.air_start = (start, trim.u_trim.copy())
        rt.reset()
        return rt

    @property
    def profile(self) -> str:
        """Name of the active trajectory profile, held by :attr:`mission`."""
        return self.mission.profile

    @profile.setter
    def profile(self, value: str) -> None:
        if value != self.profile:
            self.select_profile(value)

    def select_profile(self, profile: str, waypoints: Sequence[Waypoint] | None = None, *, closed: bool = True) -> None:
        """Change the profile; call :meth:`reset` afterwards to start its flight.

        ``waypoints`` and ``closed`` belong to ``route_custom``, see
        :func:`uavsim.routes.build_route`.
        """
        if profile in ROUTES or isinstance(self.mission, RouteMission):
            self.mission = _mission(profile, waypoints, closed=closed)
        else:
            self.mission.profile = profile

    @property
    def active_supervisor(self) -> TabularQLearningSupervisor | None:
        """Residual supervisor of the current controller mode, ``None`` for the fixed autopilot."""
        if self.controller_mode == Q_LEARNING_CONTROLLER_MODE:
            return self.q_learner
        if self.controller_mode == SHARQ_HJB_CONTROLLER_MODE:
            return self.sharq_hjb_learner
        return None

    @property
    def turbulence_gain(self) -> float:
        """Factor on the discrete turbulence noise, see :attr:`RuntimeOptions.turbulence_scaling`."""
        return 1.0 / sqrt(self.P.Ts) if self.options.turbulence_scaling == "white_noise" else 1.0

    def reset(self) -> None:
        """Restart the current profile; wind settings and learned tables are kept."""
        self.autopilot.reset()
        self.actuators.reset(self.air_start[1] if self.air_start is not None else None)
        self.tecs.reset()
        self.q_learner.reset()
        self.sharq_hjb_learner.reset()
        if self.air_start is not None:
            self.x = self.air_start[0].copy()
        elif self.profile in RUNWAY_START_PROFILES:
            self.x = np.zeros(12, dtype=float)
            self.x[2] = 0.0
        else:
            self.x = self.P.initial_state().copy()
            self.x[2] = -self.initial_altitude_m
        self.t = 0.0
        self.resets += 1
        self.mission.reset()
        self.previous_load_factor_nz = 1.0
        if self.wind.dryden is not None:
            self.wind.dryden.reset()

    def step(self) -> dict[str, Any]:
        """Advance the autopilot + dynamics by one autopilot sample period.

        Returns
        -------
        dict
            Commands, actuator values, post-step air data, loads and
            diagnostics of this sample.

        Raises
        ------
        FloatingPointError
            If the integration leaves the finite range; the state is then
            still the one before the step.
        """
        Ts = self.P.Ts
        nominal = self.nominal_command()
        wind_vec = self.wind.vector(self.turbulence_gain)
        Va, _, _, wind_body = air_data(self.x, wind_vec, self.P, exact_source=True)
        wind_speed = _wind_magnitude(wind_vec)

        commands, q_metrics = self._supervise(nominal, Va, wind_speed)
        self.gain_schedule.apply_to(self.P, max(Va, 25.0))
        energy = self._run_energy_helper(commands, Va, wind_speed, residual_active=bool(q_metrics.residual_active))
        delta_cmd, x_command = self._run_autopilot(commands, Va, energy, wind_body)
        delta = self.actuators.update(delta_cmd, Ts)

        self.x = self._integrate(delta, wind_vec)
        self.t += Ts
        self.mission.advance(Ts)

        sample = self._sample(delta, wind_vec)
        q_metrics = self._learn(commands, sample, wind_speed, q_metrics)
        self.previous_load_factor_nz = sample["load_factor_nz"]

        mission = self.mission
        guidance = mission.guidance
        altitude_state = self.autopilot.altitude_state
        reference_h = float(commands[1]) if mission.reference_h is None else mission.reference_h
        return {
            "commands": commands,
            "delta": delta,
            "delta_cmd": delta_cmd,
            "x_command": x_command,
            "wind": wind_vec,
            **sample,
            "tecs": energy if energy is not None else TECSState(),
            "q_learning": q_metrics,
            "guidance_cross_track_error_m": guidance.cross_track_error_m,
            "guidance_radial_error_m": guidance.radial_error_m,
            "guidance_lookahead_m": guidance.lookahead_m,
            "guidance_bearing_error_rad": guidance.bearing_error_rad,
            "guidance_lateral_accel_mps2": guidance.lateral_accel_mps2,
            "guidance_roll_command_rad": guidance.roll_command_rad,
            "altitude_state": int(altitude_state if altitude_state is not None else -1),
            "reference_position": np.array([mission.reference_n, mission.reference_e, reference_h], dtype=float),
        }

    def nominal_command(self) -> np.ndarray:
        """Advance the mission guidance and return its unsupervised command."""
        return self.mission.nominal_command(self.x, self.t, self.P.Ts)

    # -- phases of one step, in execution order --------------------------------

    def _supervise(self, nominal: np.ndarray, Va: float, wind_speed: float) -> tuple[np.ndarray, QLearningMetrics]:
        """Let the active residual supervisor modify the nominal command."""
        supervisor = self.active_supervisor
        if supervisor is None:
            return nominal, QLearningMetrics(enabled=False, method="fixed_baseline")
        altitude_m = -float(self.x[2])
        return supervisor.begin_step(
            nominal,
            airspeed_error=float(nominal[0]) - Va,
            altitude_error=float(nominal[1]) - altitude_m,
            reference_error=self.mission.reference_error_m(self.x),
            cross_track_error=self.mission.guidance.cross_track_error_m,
            radial_error=self.mission.guidance.radial_error_m,
            wind_speed=wind_speed,
            turbulence_std=self.wind.turbulence_std,
            saturation_ratio=self.actuators.saturation_ratio(),
            load_factor_nz=self.previous_load_factor_nz,
        )

    def _run_energy_helper(
        self, commands: np.ndarray, Va: float, wind_speed: float, *, residual_active: bool
    ) -> TECSState | None:
        """Run the TECS helper when :attr:`options` allows it; ``None`` when it stays off."""
        strong_disturbance = wind_speed + 2.0 * float(self.wind.turbulence_std) >= 4.0
        policy = self.options.tecs_policy
        if policy == "residual_modes":
            active = self.controller_mode in RESIDUAL_CONTROLLER_MODES and (residual_active or strong_disturbance)
        else:
            active = policy == "disturbance" and strong_disturbance
        if not active:
            return None
        return self.tecs.update(
            altitude_m=-float(self.x[2]),
            airspeed_mps=Va,
            target_altitude_m=float(commands[1]),
            target_airspeed_mps=float(commands[0]),
            trim_throttle=float(self.P.u_trim[3]),
            trim_pitch_rad=float(self.P.x_trim[7]),
        )

    def _run_autopilot(
        self, commands: np.ndarray, Va: float, energy: TECSState | None, wind_body: np.ndarray
    ) -> tuple[np.ndarray, np.ndarray]:
        """Return the surface/throttle command and the autopilot's commanded state."""
        if self.options.heading_reference == "course":
            heading_deg = wrap_deg(float(commands[2]) + degrees(_crab_angle_rad(self.x)))
            commands = np.array([commands[0], commands[1], heading_deg], dtype=float)
        air_slip = self.options.slip_feedback == "air"
        y_ap = self.autopilot.update(
            self.x,
            commands,
            self.t,
            measured_airspeed=Va,
            pitch_command_override_rad=energy.pitch_command_rad if energy is not None else None,
            lateral_velocity_mps=float(self.x[4] - wind_body[1]) if air_slip else None,
        )
        delta_cmd = y_ap[:4].copy()
        if energy is not None:
            delta_cmd[3] = max(float(delta_cmd[3]), energy.throttle_command)
            delta_cmd[0] = float(delta_cmd[0]) + energy.elevator_bias_rad
        if self.profile == FIGHT_MODE_PROFILE and self.mission.fight_mode_start_time_s is not None:
            # Preserve energy during cinematic vertical manoeuvres. The fixed
            # altitude/throttle state machine can otherwise cut throttle to
            # zero during commanded dives, causing visible speed collapses.
            delta_cmd[3] = max(float(delta_cmd[3]), FIGHT_MODE_THROTTLE_FLOOR)
        return delta_cmd, y_ap[4:16]

    def _integrate(self, delta: np.ndarray, wind_vec: np.ndarray) -> np.ndarray:
        """RK4 sub-step integration with zero-order-hold actuator/wind."""
        P = self.P
        substeps = max(1, int(self.substeps))
        dt = P.Ts / substeps

        def _f(_tt: float, xx: np.ndarray) -> np.ndarray:
            return mav_derivatives(xx, delta, wind_vec, P, exact_source=True)

        x_next = self.x.copy()
        for j in range(substeps):
            tj = self.t + j * dt
            x_next = rk4_step(_f, x_next, tj, dt)
            if not np.all(np.isfinite(x_next)):
                raise FloatingPointError(f"Non-finite state at t={tj:.3f}: {x_next}")
        if self.profile in RUNWAY_START_PROFILES and x_next[2] > 0.0 and x_next[3] < P.takeoff_liftoff_speed:
            # Simple runway contact model for the pre-rotation roll: keep the
            # aircraft on the runway and prevent the free 6-DOF body from
            # falling below ground before aerodynamic lift is available.
            x_next[2] = 0.0
            x_next[5] = min(0.0, x_next[5])
            x_next[6] = 0.0
            x_next[7] = max(0.0, min(x_next[7], 3.0 * pi / 180.0))
            x_next[9:12] = 0.0
        return x_next

    def _sample(self, delta: np.ndarray, wind_vec: np.ndarray) -> dict[str, Any]:
        """Evaluate air data, loads and atmosphere at the new state.

        Build frames from one coherent sample: after integration, recompute
        state-dependent air data / forces / derivatives using the held wind
        and actuator command that produced the new state. This avoids mixing
        post-step position/attitude with pre-step airspeed/AoA in WebSocket
        telemetry consumed by the UI and experiment logs.
        """
        P = self.P
        Va, alpha, beta, wind_body = air_data(self.x, wind_vec, P, exact_source=True)
        fm = forces_moments(self.x, delta, wind_vec, P, exact_source=True)
        dx = mav_derivatives_from_forces(self.x, fm[:3], fm[3:], P, exact_source=True)
        if self.options.load_factor == "specific_force":
            weight = P.mass * P.gravity
            load_factor = cos(self.x[7]) * cos(self.x[6]) - fm[2] / weight
        else:
            load_factor = 1.0 - dx[5] / P.gravity
        return {
            "forces_moments": fm,
            "derivatives": dx,
            "Va": float(Va),
            "alpha": float(alpha),
            "beta": float(beta),
            "wind_body": wind_body.astype(float),
            "load_factor_nz": float(np.clip(load_factor, -8.0, 8.0)),
            "atmosphere": sample_atmosphere(P.rho, -float(self.x[2]), Va),
        }

    def _learn(
        self, commands: np.ndarray, sample: dict[str, Any], wind_speed: float, metrics: QLearningMetrics
    ) -> QLearningMetrics:
        """Close the supervisor's step on the new state; pass ``metrics`` through without one."""
        supervisor = self.active_supervisor
        if supervisor is None:
            return metrics
        return supervisor.end_step(
            airspeed_error=float(commands[0]) - sample["Va"],
            altitude_error=float(commands[1]) + float(self.x[2]),
            reference_error=self.mission.reference_error_m(self.x),
            saturation_ratio=self.actuators.saturation_ratio(),
            load_factor_nz=sample["load_factor_nz"],
            cross_track_error=self.mission.guidance.cross_track_error_m,
            radial_error=self.mission.guidance.radial_error_m,
            wind_speed=wind_speed,
            turbulence_std=self.wind.turbulence_std,
            altitude_m=-float(self.x[2]),
            time_s=self.t,
        )


def _mission(profile: str, waypoints: Sequence[Waypoint] | None = None, *, closed: bool = True) -> MissionGuidance:
    """Return the guidance of a live profile at the start of its flight."""
    if profile in ROUTES:
        return RouteMission(build_route(profile, waypoints, closed=closed))
    return MissionGuidance(profile)


def is_divergence(error: Exception) -> bool:
    """Tell a diverged state from a programming error; ``cos(inf)`` raises a plain ``ValueError``."""
    return not isinstance(error, ValueError) or any(
        text in str(error) for text in ("math domain error", "finite", "NaN")  # "finite": wording of Python 3.14
    )


def _crab_angle_rad(x: np.ndarray) -> float:
    """Nose heading minus ground-track angle, ``psi - chi``; not wrapped."""
    velocity_ned = R_b_to_v(x[6], x[7], x[8]) @ x[3:6]
    return float(x[8]) - atan2(float(velocity_ned[1]), float(velocity_ned[0]))


def _wind_magnitude(wind_vec: np.ndarray) -> float:
    """Norm over all six wind components: steady NED and body-frame gust together."""
    return sqrt(
        float(wind_vec[0]) ** 2
        + float(wind_vec[1]) ** 2
        + float(wind_vec[2]) ** 2
        + float(wind_vec[3]) ** 2
        + float(wind_vec[4]) ** 2
        + float(wind_vec[5]) ** 2
    )
