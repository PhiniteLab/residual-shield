"""Reference benchmark: the scenario record and the stored 20-scenario set."""
from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from ..missions import MissionConfig


@dataclass(frozen=True)
class BenchmarkScenario:
    """One challenging reference/wind condition for controller comparisons."""

    name: str
    profile: str
    description: str
    effects: Mapping[str, float]
    mission_config: MissionConfig | None = None
    duration_s: float = 45.0
    seed: int = 4101
    straight_length_m: float = 200.0
    lookahead_m: float = 80.0

    def to_dict(self) -> dict[str, float | int | str | dict[str, float] | None]:
        """Return the JSON form stored in ``scenario_catalog.json``."""
        target_altitude_m = None
        circle_diameter_m = None
        circle_airspeed_mps = None
        circle_direction = None
        if self.mission_config is not None:
            target_altitude_m, circle_diameter_m, circle_airspeed_mps, circle_direction = self.mission_config
        return {
            "name": self.name,
            "profile": self.profile,
            "description": self.description,
            "target_altitude_m": target_altitude_m,
            "circle_diameter_m": circle_diameter_m,
            "circle_airspeed_mps": circle_airspeed_mps,
            "circle_direction": circle_direction,
            "duration_s": self.duration_s,
            "seed": self.seed,
            "straight_length_m": self.straight_length_m,
            "lookahead_m": self.lookahead_m,
            "effects": dict(self.effects),
        }


REFERENCE_BENCHMARK_SCENARIOS: tuple[BenchmarkScenario, ...] = (
    BenchmarkScenario(
        name="orbit_crosswind_turbulence_low_alt",
        profile="loiter_orbit",
        description="Low-altitude 200 m orbit with maximum crosswind and turbulence.",
        mission_config=MissionConfig(180.0, 200.0, 30.0, 1),
        effects={"steady_wind_e": 10.0, "gust_body_v": 3.0, "turbulence_std": 2.0},
        duration_s=45.0,
        seed=4101,
        straight_length_m=160.0,
    ),
    BenchmarkScenario(
        name="tight_orbit_tailwind_gust",
        profile="high_speed_climb_s_turn_200",
        description="Tighter orbit and tailwind/gust stress after climb-out.",
        mission_config=MissionConfig(210.0, 160.0, 34.0, 1),
        effects={"steady_wind_n": 10.0, "gust_body_v": 4.0, "turbulence_std": 1.4},
        duration_s=45.0,
        seed=4102,
        straight_length_m=150.0,
    ),
    BenchmarkScenario(
        name="wide_orbit_headwind_energy",
        profile="racetrack",
        description="Wide faster orbit under strong headwind to stress total-energy recovery.",
        mission_config=MissionConfig(240.0, 320.0, 45.0, 1),
        effects={"steady_wind_n": -10.0, "gust_body_u": -3.5, "turbulence_std": 1.5},
        duration_s=50.0,
        seed=4103,
        straight_length_m=240.0,
    ),
    BenchmarkScenario(
        name="reverse_orbit_shear",
        profile="figure_eight",
        description="Reverse-turn orbit with vertical wind component and lateral shear proxy.",
        mission_config=MissionConfig(200.0, 220.0, 32.0, -1),
        effects={"steady_wind_e": -10.0, "steady_wind_d": 3.0, "gust_body_v": -4.0, "turbulence_std": 1.2},
        duration_s=45.0,
        seed=4104,
        straight_length_m=180.0,
    ),
    BenchmarkScenario(
        name="high_altitude_headwind_climb",
        profile="straight_climb_altitude_hold",
        description="Higher target altitude and headwind during climb/straight/orbit transition.",
        mission_config=MissionConfig(300.0, 260.0, 40.0, 1),
        effects={"steady_wind_n": -8.0, "gust_body_u": -4.0, "gust_body_w": 2.5, "turbulence_std": 1.8},
        duration_s=55.0,
        seed=4105,
        straight_length_m=220.0,
    ),
    BenchmarkScenario(
        name="low_alt_vertical_gust_recovery",
        profile="takeoff_climbout_200",
        description="Lower-altitude reference with maximum vertical gust and turbulence.",
        mission_config=MissionConfig(140.0, 180.0, 28.0, 1),
        effects={"gust_body_w": 4.0, "gust_body_u": -2.0, "turbulence_std": 2.0},
        duration_s=45.0,
        seed=4106,
        straight_length_m=130.0,
    ),
    BenchmarkScenario(
        name="fast_circle_mixed_crosswind",
        profile="runway_takeoff_accel_200",
        description="Fast 300 m circle with diagonal wind and gust coupling.",
        mission_config=MissionConfig(250.0, 300.0, 55.0, 1),
        effects={
            "steady_wind_n": 8.0,
            "steady_wind_e": -8.0,
            "gust_body_u": 3.0,
            "gust_body_v": -3.0,
            "turbulence_std": 1.6,
        },
        duration_s=50.0,
        seed=4107,
        straight_length_m=230.0,
    ),
    BenchmarkScenario(
        name="small_radius_crosswind_orbit",
        profile="loiter_orbit",
        description="Small-radius orbit under lateral gusts; intentionally lateral-error dominated.",
        mission_config=MissionConfig(200.0, 140.0, 32.0, -1),
        effects={"steady_wind_e": 10.0, "gust_body_v": -4.0, "turbulence_std": 1.9},
        duration_s=45.0,
        seed=4108,
        straight_length_m=140.0,
    ),
    BenchmarkScenario(
        name="fight_vertical_gust",
        profile="fight_mode",
        description="Cinematic fight-mode S-turn with vertical gusts and headwind.",
        mission_config=MissionConfig(240.0, 480.0, 112.0, 1),
        effects={"steady_wind_n": -9.0, "gust_body_w": 4.0, "turbulence_std": 1.6},
        duration_s=55.0,
        seed=4109,
    ),
    BenchmarkScenario(
        name="fight_crosswind_turbulence",
        profile="fight_mode",
        description="Fight-mode S-turn with maximum crosswind/turbulence and mixed gusts.",
        mission_config=MissionConfig(240.0, 480.0, 112.0, 1),
        effects={"steady_wind_e": -10.0, "gust_body_u": -3.0, "gust_body_v": 4.0, "turbulence_std": 2.0},
        duration_s=55.0,
        seed=4110,
    ),
    BenchmarkScenario(
        name="oblique_takeoff_crosswind",
        profile="runway_takeoff_accel_200",
        description="Runway takeoff with diagonal crosswind and mild vertical gust before orbit capture.",
        mission_config=MissionConfig(170.0, 240.0, 34.0, 1),
        effects={"steady_wind_n": 6.0, "steady_wind_e": 9.0, "gust_body_w": 2.5, "turbulence_std": 1.4},
        duration_s=45.0,
        seed=4111,
        straight_length_m=170.0,
    ),
    BenchmarkScenario(
        name="steep_climb_headwind_turbulence",
        profile="takeoff_climbout_200",
        description="Higher climb target under headwind/turbulence to stress energy allocation.",
        mission_config=MissionConfig(340.0, 280.0, 42.0, 1),
        effects={"steady_wind_n": -10.0, "gust_body_u": -4.0, "gust_body_w": 3.0, "turbulence_std": 2.0},
        duration_s=60.0,
        seed=4112,
        straight_length_m=260.0,
    ),
    BenchmarkScenario(
        name="long_straight_crosswind_rejoin",
        profile="straight_climb_altitude_hold",
        description="Long straight leg before orbit entry with sustained crosswind rejoin demand.",
        mission_config=MissionConfig(220.0, 260.0, 38.0, 1),
        effects={"steady_wind_e": 10.0, "gust_body_v": 3.5, "turbulence_std": 1.3},
        duration_s=55.0,
        seed=4113,
        straight_length_m=360.0,
        lookahead_m=120.0,
    ),
    BenchmarkScenario(
        name="reverse_fast_orbit_tailwind",
        profile="racetrack",
        description="Reverse fast orbit with tailwind and lateral gust forcing.",
        mission_config=MissionConfig(230.0, 260.0, 52.0, -1),
        effects={"steady_wind_n": 9.0, "gust_body_v": -4.0, "turbulence_std": 1.5},
        duration_s=50.0,
        seed=4114,
        straight_length_m=220.0,
    ),
    BenchmarkScenario(
        name="low_speed_vertical_shear_hold",
        profile="loiter_orbit",
        description="Lower-speed orbit with vertical shear proxy and high turbulence.",
        mission_config=MissionConfig(190.0, 220.0, 24.0, 1),
        effects={"steady_wind_d": -4.0, "gust_body_w": 4.0, "turbulence_std": 2.0},
        duration_s=45.0,
        seed=4115,
        straight_length_m=180.0,
    ),
    BenchmarkScenario(
        name="compact_circle_windshift",
        profile="figure_eight",
        description="Compact circle under mixed north/east wind and opposing body gusts.",
        mission_config=MissionConfig(210.0, 150.0, 30.0, 1),
        effects={
            "steady_wind_n": -7.0,
            "steady_wind_e": 7.0,
            "gust_body_u": 4.0,
            "gust_body_v": -4.0,
            "turbulence_std": 1.7,
        },
        duration_s=45.0,
        seed=4116,
        straight_length_m=150.0,
    ),
    BenchmarkScenario(
        name="high_speed_climb_crosswind",
        profile="high_speed_climb_s_turn_200",
        description="Fast climb/orbit entry with strong crosswind and positive vertical gust.",
        mission_config=MissionConfig(280.0, 300.0, 58.0, 1),
        effects={"steady_wind_e": -10.0, "gust_body_w": -3.5, "gust_body_v": 3.0, "turbulence_std": 1.6},
        duration_s=55.0,
        seed=4117,
        straight_length_m=250.0,
    ),
    BenchmarkScenario(
        name="fight_tailwind_lateral_gust",
        profile="fight_mode",
        description="Fight-mode S-turn with tailwind and alternating lateral gust stress.",
        mission_config=MissionConfig(240.0, 480.0, 112.0, 1),
        effects={"steady_wind_n": 10.0, "gust_body_v": -4.0, "gust_body_w": 2.5, "turbulence_std": 1.5},
        duration_s=55.0,
        seed=4118,
    ),
    BenchmarkScenario(
        name="fight_diagonal_max_turbulence",
        profile="fight_mode",
        description="Fight-mode S-turn with diagonal wind, mixed gusts, and maximum turbulence.",
        mission_config=MissionConfig(240.0, 480.0, 112.0, 1),
        effects={
            "steady_wind_n": -8.0,
            "steady_wind_e": 8.0,
            "gust_body_u": -4.0,
            "gust_body_v": 4.0,
            "gust_body_w": 4.0,
            "turbulence_std": 2.0,
        },
        duration_s=55.0,
        seed=4119,
    ),
    BenchmarkScenario(
        name="racetrack_reverse_vertical_mixed",
        profile="racetrack",
        description="Reverse-turn racetrack-like orbit with vertical wind and mixed gusts.",
        mission_config=MissionConfig(260.0, 240.0, 44.0, -1),
        effects={
            "steady_wind_n": -6.0,
            "steady_wind_e": -6.0,
            "steady_wind_d": 4.0,
            "gust_body_u": 3.0,
            "gust_body_w": -3.0,
            "turbulence_std": 1.8,
        },
        duration_s=50.0,
        seed=4120,
        straight_length_m=240.0,
    ),
)
