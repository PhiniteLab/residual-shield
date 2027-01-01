import { ExperimentCommandMessage } from '../contracts/backendMessages';
import { BackendController, BackendEffectMode, BackendTrajectoryProfile, useSimulationStore } from '../../state/simulationStore';

export function backendCommandForEffect(mode: BackendEffectMode, command: ExperimentCommandMessage['command'] = 'configure', profile: BackendTrajectoryProfile = useSimulationStore.getState().backendTrajectoryProfile, controller: BackendController = useSimulationStore.getState().backendController): ExperimentCommandMessage {
  const presets: Record<BackendEffectMode, Required<NonNullable<ExperimentCommandMessage['effects']>>> = {
    calm: { steady_wind_n: 0, steady_wind_e: 0, steady_wind_d: 0, gust_body_u: 0, gust_body_v: 0, gust_body_w: 0, turbulence_std: 0 },
    headwind: { steady_wind_n: -4, steady_wind_e: 0, steady_wind_d: 0, gust_body_u: 0, gust_body_v: 0, gust_body_w: 0, turbulence_std: 0 },
    tailwind: { steady_wind_n: 2, steady_wind_e: 0, steady_wind_d: 0, gust_body_u: 0, gust_body_v: 0, gust_body_w: 0, turbulence_std: 0 },
    crosswind: { steady_wind_n: 0, steady_wind_e: 4, steady_wind_d: 0, gust_body_u: 0, gust_body_v: 0, gust_body_w: 0, turbulence_std: 0 },
    turbulence: { steady_wind_n: 0, steady_wind_e: 0, steady_wind_d: 0, gust_body_u: 0, gust_body_v: 0, gust_body_w: 0, turbulence_std: 0.22 },
    gust: { steady_wind_n: 0, steady_wind_e: 0, steady_wind_d: 0, gust_body_u: 0, gust_body_v: 0, gust_body_w: -0.2, turbulence_std: 0.05 },
  };
  const { drawnRoute } = useSimulationStore.getState();
  return {
    command,
    scenario: profile,
    profile,
    controller,
    effects: presets[mode],
    ...(profile === 'route_custom' && drawnRoute ? { waypoints: drawnRoute.points.map(([north, east]): [number, number, number] => [north, east, drawnRoute.height]) } : {}),
  };
}
