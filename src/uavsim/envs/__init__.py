"""Gymnasium environments; importing this package registers them. Needs the extra ``rl``."""
from __future__ import annotations

import gymnasium

from .path_follow import PathFollowEnv, reward

ENV_ID = "uavsim/PathFollow-v0"

gymnasium.register(id=ENV_ID, entry_point="uavsim.envs.path_follow:PathFollowEnv")

__all__ = ["ENV_ID", "PathFollowEnv", "reward"]
