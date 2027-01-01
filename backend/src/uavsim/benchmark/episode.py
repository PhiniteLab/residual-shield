"""One offline episode: runtime preparation, checkpoints and the episode loop."""
from __future__ import annotations

import logging
from collections.abc import Mapping
from pathlib import Path
from typing import Literal

import numpy as np

from ..disturbance import apply_effects
from ..modes import (
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    RESIDUAL_CONTROLLER_MODES,
    SHARQ_HJB_CONTROLLER_MODE,
    ControllerMode,
)
from ..q_learning import TabularQLearningSupervisor
from ..runtime import PUBLISHED_OPTIONS, Runtime, RuntimeOptions, is_divergence
from ..sharq_hjb import SHARQHJBResidualSupervisor
from ..wind import DrydenWind
from .records import EpisodeRecorder, EpisodeSummary, StepRecord
from .reporting import write_step_jsonl

logger = logging.getLogger(__name__)

CheckpointFormat = Literal["json", "npz"]


def load_checkpoint(
    path: str | Path, controller_mode: ControllerMode = Q_LEARNING_CONTROLLER_MODE
) -> TabularQLearningSupervisor:
    """Load the supervisor of a residual mode; the file suffix selects NPZ or JSON."""
    checkpoint = Path(path)
    supervisor = (
        SHARQHJBResidualSupervisor if controller_mode == SHARQ_HJB_CONTROLLER_MODE else TabularQLearningSupervisor
    )
    if checkpoint.suffix.lower() == ".npz":
        return supervisor.load_npz(checkpoint)
    return supervisor.load_json(checkpoint)


def save_checkpoint(
    learner: TabularQLearningSupervisor, path: str | Path, fmt: CheckpointFormat | None = None
) -> None:
    """Save a supervisor; without ``fmt`` the file suffix selects NPZ or JSON."""
    checkpoint = Path(path)
    checkpoint.parent.mkdir(parents=True, exist_ok=True)
    chosen = fmt or ("npz" if checkpoint.suffix.lower() == ".npz" else "json")
    if chosen == "npz":
        learner.save_npz(checkpoint)
    else:
        learner.save_json(checkpoint)


def _install_checkpoint(rt: Runtime, path: str | Path) -> None:
    """Replace the active supervisor by a stored one."""
    learner = load_checkpoint(path, rt.controller_mode)
    if isinstance(learner, SHARQHJBResidualSupervisor):
        rt.sharq_hjb_learner = learner
    else:
        rt.q_learner = learner


def prepare_runtime(
    *,
    profile: str,
    controller_mode: ControllerMode,
    seed: int,
    checkpoint_in: str | Path | None,
    training_enabled: bool,
    effects: Mapping[str, float] | None = None,
    mission_config: tuple[float, float, float, int] | None = None,
    straight_length_m: float | None = None,
    lookahead_m: float | None = None,
    substeps: int | None = None,
    sample_time_s: float | None = None,
    options: RuntimeOptions = PUBLISHED_OPTIONS,
) -> Runtime:
    """Build a runtime that is ready for its first step.

    Parameters
    ----------
    profile, controller_mode
        Mission profile and supervisor to fly.
    seed
        Seed of both the turbulence and the supervisor's exploration.
    checkpoint_in
        Supervisor checkpoint to start from; ignored by the fixed autopilot.
    training_enabled
        False freezes the supervisor for evaluation.
    effects
        Wind and gust settings, see :func:`uavsim.disturbance.apply_effects`.
    mission_config
        Envelope ``(altitude m, circle diameter m, circle airspeed m/s,
        direction)`` used instead of the profile's own one.
    straight_length_m, lookahead_m
        Length of the straight leg and its waypoint lookahead.
    substeps, sample_time_s
        RK4 steps per sample and the autopilot sample time in seconds.
    options
        Behaviour switches of the runtime.

    Raises
    ------
    ValueError
        If ``sample_time_s`` is outside [0.001, 0.02].
    """
    rt = Runtime.create(profile=profile, options=options)
    rt.controller_mode = controller_mode
    if sample_time_s is not None:
        sample_time = float(sample_time_s)
        if not 0.001 <= sample_time <= 0.02:
            raise ValueError("sample_time_s must be in [0.001, 0.02] for bounded benchmark stability")
        rt.P.Ts = sample_time
        # The published options keep the filters built for 0.01 s, because the stored coarse sweep used them.
        if options != PUBLISHED_OPTIONS:
            rt.wind.dryden = DrydenWind(rt.P)
    if substeps is not None:
        rt.substeps = max(1, int(substeps))
    if effects:
        apply_effects(rt.wind, effects)
    if mission_config is not None:
        rt.mission.config_override = mission_config
    if straight_length_m is not None:
        rt.mission.straight_length_m = max(float(straight_length_m), 1.0)
    if lookahead_m is not None:
        rt.mission.waypoint_lookahead_m = max(float(lookahead_m), 1.0)
    if rt.wind.dryden is not None:
        rt.wind.dryden.seed = int(seed)
        rt.wind.dryden.reset()
    if checkpoint_in is not None and rt.active_supervisor is not None:
        _install_checkpoint(rt, checkpoint_in)
    supervisor = rt.active_supervisor
    if supervisor is not None:
        supervisor.seed = int(seed)
        supervisor.rng = np.random.default_rng(int(seed))
        supervisor.training_enabled = bool(training_enabled)
        if not training_enabled:
            supervisor.freeze_for_evaluation()
        supervisor.reset()
    return rt


def run_episode_records(
    *,
    profile: str = "loiter_orbit",
    controller_mode: ControllerMode = FIXED_CONTROLLER_MODE,
    duration_s: float = 60.0,
    seed: int = 23341,
    checkpoint_in: str | Path | None = None,
    checkpoint_out: str | Path | None = None,
    training_enabled: bool | None = None,
    scenario_name: str = "default",
    scenario_description: str = "",
    effects: Mapping[str, float] | None = None,
    mission_config: tuple[float, float, float, int] | None = None,
    straight_length_m: float | None = None,
    lookahead_m: float | None = None,
    step_log_stride: int = 1,
    substeps: int | None = None,
    sample_time_s: float | None = None,
) -> tuple[EpisodeSummary, list[StepRecord]]:
    """Run one offline episode and return scalar metrics plus sampled rows.

    The runtime arguments are those of :func:`prepare_runtime`.

    Parameters
    ----------
    duration_s
        Simulated time in seconds.
    checkpoint_out
        Where to save the supervisor afterwards; ignored by the fixed autopilot.
    training_enabled
        ``None`` trains in the residual modes and not in the fixed one.
    scenario_name, scenario_description
        Labels copied into the results.
    step_log_stride
        Keep every n-th step as a row; 0 keeps none.
    """
    train = bool(training_enabled) if training_enabled is not None else controller_mode in RESIDUAL_CONTROLLER_MODES
    rt = prepare_runtime(
        profile=profile,
        controller_mode=controller_mode,
        seed=seed,
        checkpoint_in=checkpoint_in,
        training_enabled=train,
        effects=effects,
        mission_config=mission_config,
        straight_length_m=straight_length_m,
        lookahead_m=lookahead_m,
        substeps=substeps,
        sample_time_s=sample_time_s,
    )
    recorder = EpisodeRecorder(
        controller_mode=controller_mode,
        seed=seed,
        scenario_name=scenario_name,
        step_log_stride=step_log_stride,
    )
    finite = True
    for _ in range(max(1, int(float(duration_s) / rt.P.Ts))):
        try:
            info = rt.step()
        except (FloatingPointError, OverflowError, ValueError) as error:
            if not is_divergence(error):
                raise
            logger.warning("diverged: scenario=%s seed=%d mode=%s: %s", scenario_name, seed, controller_mode, error)
            finite = False
            break
        recorder.observe(rt, info)

    if checkpoint_out is not None and rt.active_supervisor is not None:
        save_checkpoint(rt.active_supervisor, checkpoint_out)
    summary = recorder.summary(
        rt,
        duration_s=duration_s,
        scenario_description=scenario_description,
        finite=finite,
    )
    return summary, recorder.rows


def run_episode_summary(
    *,
    profile: str = "loiter_orbit",
    controller_mode: ControllerMode = FIXED_CONTROLLER_MODE,
    duration_s: float = 60.0,
    seed: int = 23341,
    checkpoint_in: str | Path | None = None,
    checkpoint_out: str | Path | None = None,
    training_enabled: bool | None = None,
    step_log_path: str | Path | None = None,
    scenario_name: str = "default",
    scenario_description: str = "",
    effects: Mapping[str, float] | None = None,
    mission_config: tuple[float, float, float, int] | None = None,
    straight_length_m: float | None = None,
    lookahead_m: float | None = None,
    step_log_stride: int = 1,
    substeps: int | None = None,
    sample_time_s: float | None = None,
) -> EpisodeSummary:
    """Run one offline episode and return scalar metrics.

    Takes the arguments of :func:`run_episode_records`; ``step_log_path`` also
    writes the sampled rows as JSONL.
    """
    summary, rows = run_episode_records(
        profile=profile,
        controller_mode=controller_mode,
        duration_s=duration_s,
        seed=seed,
        checkpoint_in=checkpoint_in,
        checkpoint_out=checkpoint_out,
        training_enabled=training_enabled,
        scenario_name=scenario_name,
        scenario_description=scenario_description,
        effects=effects,
        mission_config=mission_config,
        straight_length_m=straight_length_m,
        lookahead_m=lookahead_m,
        step_log_stride=step_log_stride,
        substeps=substeps,
        sample_time_s=sample_time_s,
    )
    if step_log_path is not None:
        write_step_jsonl(step_log_path, rows)
    return summary
