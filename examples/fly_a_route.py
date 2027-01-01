"""Fly one route in crosswind and gusts, and print where the aircraft is every ten seconds."""
from __future__ import annotations

from uavsim.missions import FixedPath
from uavsim.runtime import Runtime, RuntimeOptions

path = FixedPath(radius_m=250.0, turn=1, airspeed_mps=30.0)  # 300 m north, then a circle to the right
rt = Runtime.create_airborne(path, RuntimeOptions())
rt.wind.steady_e = 8.0  # m/s, towards east
rt.wind.turbulence_std = 1.0

print("time     north      east  altitude  path error")
for second in range(1, 61):
    for _ in range(round(1.0 / rt.P.Ts)):
        rt.step()
    if second % 10 == 0:
        north, east, down = rt.x[:3]  # the state is north-east-down
        error = path.error_m(north, east, on_circle=rt.mission.circle_started)
        print(f"{second:3d} s  {round(north):6d} m  {round(east):6d} m  {round(-down):6d} m  {error:7.1f} m")
