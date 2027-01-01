import { Suspense } from 'react';
import { useSimulationStore } from '../../state/simulationStore';
import { AircraftVisualAttitude } from './aircraft/AircraftVisualAttitude';
import { FlyingWing } from './aircraft/FlyingWing';
import { FlightTraces } from './FlightTraces';
import { ViewPoseDriver } from './viewPose';
import { FlightSimWorld } from './world/FlightSimWorld';
import { useWorldStatus } from './world/files';
import { EveningSky } from './world/Sky';
import { FlightStart, WorldPart } from './world/WorldStatus';

export function SceneContents() {
  const started = useWorldStatus(state => state.started);
  const latest = useSimulationStore(state => state.latestTelemetry);
  return (
    <>
      <ViewPoseDriver />
      <WorldPart name="sky"><Suspense fallback={null}><EveningSky /></Suspense></WorldPart>
      {!started && <FlightStart />}
      {/* Cool light from the side of the chase camera, or the aircraft would be a silhouette against the sun. */}
      <directionalLight position={[-3, 5, -7]} intensity={0.9} color="#bcd0ff" />
      <FlightSimWorld><FlightTraces /></FlightSimWorld>
      <AircraftVisualAttitude latest={latest}><FlyingWing /></AircraftVisualAttitude>
    </>
  );
}
