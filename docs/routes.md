# Routes

These routes are fixed on the ground. The aircraft takes off, climbs to the height where the route starts, joins it and flies it lap after lap. All three controllers fly all of them.

| Profile | What it is | One lap | Height |
| --- | --- | --- | --- |
| `route_circle` | circle of 300 m diameter | 0.9 km | 200 m |
| `route_figure_eight` | two loops with opposite turns that cross in the middle | 2.0 km | 200 m |
| `route_racetrack` | two 500 m straights joined by half circles | 1.9 km | 200 m |
| `route_square` | 600 m square with rounded corners | 2.1 km | 200 m |
| `route_survey` | four parallel lines 300 m apart, then back to the first | 4.5 km | 200 m |
| `route_spiral` | two turns up and two turns down | 3.8 km | 150 to 300 m |
| `route_custom` | your own waypoints | yours | 80 to 400 m |

The aircraft flies them at 28 m/s and never turns tighter than a radius of 150 m. Even with a 10 m/s wind from behind, the strongest the simulator accepts, such a turn needs less than the 45 degrees of bank that the autopilot may command.

!!! note
    The published benchmark and the [fair comparison](fair-comparison.md) do not use these routes. The older profiles, such as `loiter_orbit`, `figure_eight` and `racetrack`, still exist and behave as before. In spite of their names, all of them except `fight_mode` fly the same mission: climb to 200 m, 200 m straight, then a circle of 200 m diameter that starts where the aircraft is.

## Choosing a route

**On the page:** open the route list in either view. **Draw your own** opens a map with the runway: click to add points, drag to move them, then press **Fly it**.

### On the command line

```bash
uavsim fly --profile route_figure_eight --wind-e 4 --duration 120
```

The path error in the summary counts from the moment the aircraft has joined the route, about 45 s after the start. `uavsim fly --help` lists all routes.

### Over the WebSocket

Send the name in `profile`.

```json
{"command": "start", "profile": "route_survey"}
```

## Your own waypoints

A waypoint is `[north, east]` or `[north, east, height]` in metres, measured from the start of the runway. The runway points north and is 1700 m long. Without a height the waypoint is at 200 m.

```json
{
  "command": "start",
  "profile": "route_custom",
  "waypoints": [[1500, 0], [2200, 0, 260], [2500, 500, 260], [1900, 700, 150], [1400, 500, 150]]
}
```

```bash
uavsim fly --profile route_custom --duration 150 \
  --waypoints "1500,0 2200,0,260 2500,500,260 1900,700,150 1400,500,150"
```

- 3 to 24 waypoints; north -500 to 4000, east -2000 to 2000, height 80 to 400. Two waypoints in a row must not be at the same place.
- The route leads through every waypoint and then back to the first. `"closed": false`, or `--open` on the command line, ends it at the last one; the aircraft then circles there.
- Corners are rounded to the turn radius. Waypoints closer together than about 300 m can therefore need a full turn between them.
- Height changes by at most 10 m in 100 m. Where two waypoints ask for more, the route stays above the lower one.
- A command that breaks these rules is rejected as a whole: the flight goes on unchanged, and the server logs the reason.
- To change the wind or to pause, leave `waypoints` out or send the same ones again. Different waypoints start a new flight.

## The route message

When a flight along one of these routes starts, the server sends one extra message before the first frame of that flight. This happens after a command that selects another route and after `reset`.

```json
{
  "type": "route",
  "schema_version": 1,
  "profile": "route_circle",
  "closed": true,
  "points": [[1500.0, 0.0, 200.0], [1502.36, 0.02, 200.0]]
}
```

`points` holds up to 400 places along the route, each `[north, east, height]` in metres; the example shows the first two. The last point of a closed route equals the first. An open route ends with its circle. The way from the climb to the route is not included.

The frames keep their format. On these routes `reference_position_n`, `reference_position_e` and `reference_altitude` are the point of the path next to the aircraft, and `cross_track_error_m` is the sideways distance to it, positive to the right. Until the climb ends there is no path yet, and the reference follows the aircraft.
