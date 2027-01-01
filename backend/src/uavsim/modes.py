"""Controller modes: names, the accepted spellings, and their resolution.

This is the single source for the WebSocket server and the offline runner. The
two entry points accept different spellings: the command line also takes a few
short forms that the WebSocket contract does not.
"""
from __future__ import annotations

from typing import Final, Literal

ControllerMode = Literal["fixed_matlab_autopilot", "online_q_learning", "sharq_hjb"]

FIXED_CONTROLLER_MODE: Final = "fixed_matlab_autopilot"
Q_LEARNING_CONTROLLER_MODE: Final = "online_q_learning"
SHARQ_HJB_CONTROLLER_MODE: Final = "sharq_hjb"

CONTROLLER_MODES: tuple[ControllerMode, ...] = (
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    SHARQ_HJB_CONTROLLER_MODE,
)
RESIDUAL_CONTROLLER_MODES: frozenset[ControllerMode] = frozenset(
    {Q_LEARNING_CONTROLLER_MODE, SHARQ_HJB_CONTROLLER_MODE}
)

WEBSOCKET_CONTROLLER_ALIASES: dict[str, ControllerMode] = {
    FIXED_CONTROLLER_MODE: FIXED_CONTROLLER_MODE,
    "fixed_matlab_baseline": FIXED_CONTROLLER_MODE,
    "baseline": FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE: Q_LEARNING_CONTROLLER_MODE,
    "baseline_q": Q_LEARNING_CONTROLLER_MODE,
    "baseline+q": Q_LEARNING_CONTROLLER_MODE,
    SHARQ_HJB_CONTROLLER_MODE: SHARQ_HJB_CONTROLLER_MODE,
    "baseline_sharq_hjb": SHARQ_HJB_CONTROLLER_MODE,
    "baseline+sharq-hjb": SHARQ_HJB_CONTROLLER_MODE,
}
CLI_CONTROLLER_ALIASES: dict[str, ControllerMode] = {
    **WEBSOCKET_CONTROLLER_ALIASES,
    "fixed": FIXED_CONTROLLER_MODE,
    "q": Q_LEARNING_CONTROLLER_MODE,
    "sharq": SHARQ_HJB_CONTROLLER_MODE,
    "sharq-hjb": SHARQ_HJB_CONTROLLER_MODE,
}


def resolve_websocket_controller(label: str) -> ControllerMode:
    """Return the mode for a WebSocket controller label.

    Raises
    ------
    ValueError
        If the label is not part of the WebSocket contract.
    """
    if label not in WEBSOCKET_CONTROLLER_ALIASES:
        raise ValueError(f"Unsupported controller label: {label}")
    return WEBSOCKET_CONTROLLER_ALIASES[label]


def resolve_cli_controller(value: str) -> ControllerMode:
    """Return the mode for a command-line controller name.

    Raises
    ------
    ValueError
        If the name is not one of the command-line spellings.
    """
    if value not in CLI_CONTROLLER_ALIASES:
        raise ValueError(f"Unsupported controller mode: {value}")
    return CLI_CONTROLLER_ALIASES[value]
