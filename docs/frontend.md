# Frontend

The frontend is a Vite + React + TypeScript + Three.js application. It visualizes backend telemetry and provides operator controls for the mission profile, the controller and the wind preset; controller and wind are chosen independently.

## Main files

Paths are relative to `src/`.

| File | Responsibility |
| --- | --- |
| `components/scene/SimpleFlightScene.tsx` | Composition root: mounts the backend bridge, the top bar, the 3D canvas and the panels of the active UI mode. |
| `components/scene/SceneContents.tsx` | Sky, lights and the 3D objects. |
| `components/scene/constants.ts`, `components/scene/coordinates.ts` | World-to-scene scales, pose mapping and pose smoothing. |
| `components/scene/aircraft/` | Gripen STL parts and model (`gripenParts.ts`, `GripenModel.tsx`) and aircraft attitude (`AircraftVisualAttitude.tsx`). |
| `components/scene/world/` | Ground and world pose (`FlightSimWorld.tsx`), runway, scenery and generated textures. |
| `components/scene/FlightTraces.tsx` | Reference and actual path traces. |
| `components/scene/CinematicCameraRig.tsx` | Camera of both UI modes. |
| `components/operator/` | Top bar, flight instruments, mission, controller and effect panels (`options.ts` holds their labels), telemetry summary, diagnostics and charts. |
| `components/operator/TrajectoryCharts.tsx` | Downsampled telemetry charts, loaded lazily by `ChartStrip.tsx`. |
| `components/cinematic/` | Cinematic HUD overlay and mission-phase label. |
| `simulation/backend/BackendTelemetryBridge.ts` | WebSocket connection, command sending and frame sampling. |
| `simulation/backend/commands.ts` | `backendCommandForEffect`: the command built from an effect preset, a profile and a controller. |
| `simulation/backend/frameMapper.ts` | `mapBackendFrameToTelemetry`: backend frame to UI telemetry. |
| `simulation/backend/useBackendLifecycle.ts` | Start/stop/status of the local backend process. |
| `simulation/math/angles.ts` | Angle wrapping and heading error. |
| `state/simulationStore.ts` | Zustand store for telemetry history, backend state, and UI mode. |
| `simulation/contracts/backendMessages.ts` | TypeScript representation of backend command/frame messages. |
| `simulation/contracts/telemetryTypes.ts` | UI telemetry data shape. |
| `../vite.config.ts` | Vite config and local backend lifecycle plugin. |

## UI modes

### Operator

Operator mode shows controls and diagnostics:

- mission profile selection (Fight Mode or the 200 m circle),
- controller selection (fixed autopilot, Q-learning, SHARQ-HJB),
- wind/gust/turbulence presets, independent of the controller,
- flight instruments,
- mission/reference telemetry,
- system/backend status,
- bounded telemetry charts.

Use this mode when inspecting the algorithm and frame diagnostics.

### Cinematic

Cinematic mode emphasizes the 3D scene:

- larger visual view,
- compact HUD that names the active controller,
- guided chase camera,
- reduced side-panel clutter.

Use this mode when visually checking whether the simulated aircraft, reference trace, and camera remain stable.

## 3D scene components

| Component | Role |
| --- | --- |
| `FlightSimWorld` | Ground, runway, terrain, clouds, trees, and world pose mapping. |
| `GripenModel` | Visual-only STL aircraft shell and control-surface animation. |
| `GripenLoadingPlaceholder` | Simple fallback aircraft if STL loading fails. |
| `AircraftVisualAttitude` | Quaternion-smoothed aircraft attitude. |
| `ReferencePathTrace` | Reference and actual path traces. |
| `StableTraceLine` | Persistent `BufferGeometry` trace renderer. |
| `CinematicCameraRig` | Guided camera in cinematic mode. |

`BackendTelemetryBridge` is not a 3D component: it renders nothing and is mounted next to the canvas.

## Telemetry mapping

The frontend receives backend `simulation_frame` messages and converts them into `TelemetryPoint` values for rendering and charts. The backend remains the source of truth. Frontend smoothing does not feed back into the simulator.

Main mapped quantities:

- position and altitude,
- roll/pitch/yaw,
- target and reference positions,
- target airspeed/altitude/heading,
- actuator commands and throttle,
- wind/gust/turbulence diagnostics,
- the `rl_metrics.reward` value.

## Residual method display

The UI does not display residual diagnostics. Of `rl_metrics`, it maps only `reward` into its telemetry data. To inspect the residual supervisor during a live run, read the `rl_metrics` object in the WebSocket frames (see [api-websocket.md](api-websocket.md#residual-supervisor-diagnostics)).

## Fight Mode visualization

`fight_mode` uses backend reference data plus frontend visual smoothing:

- bank direction is derived from target-heading error,
- climb/dive visual pitch is derived from altitude-command error,
- aircraft attitude uses quaternion slerp,
- the camera follows faster than in normal profiles but remains smoothed,
- world and trace pose are smoothed to avoid 10 Hz telemetry snapping.

The extra visual effects do not change the physics model or controller decisions.

## Performance rules

The scene is designed for bounded memory use:

- keep telemetry history bounded,
- keep chart data downsampled,
- avoid unbounded arrays in render loops,
- reuse `BufferGeometry` and typed arrays where possible,
- dispose Three.js resources when replacing them,
- prefer `InstancedMesh` for repeated terrain/cloud/tree elements.

Run:

```bash
npm run lint
npm run build
```
