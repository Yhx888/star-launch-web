export interface Vector2 {
  x: number;
  y: number;
}

export interface RocketStageConfig {
  name: string;
  wetMass: number;
  thrust: number;
  dragCoefficient: number;
  referenceArea: number;
  color: string;
}

export interface RocketConfig {
  name: string;
  payloadMass: number;
  stages: RocketStageConfig[];
}

export interface OrbitalElements {
  apoapsis: number;
  periapsis: number;
  eccentricity: number;
  semiMajorAxis: number;
  stable: boolean;
}

export interface FlightState {
  position: Vector2;
  velocity: Vector2;
  angle: number;
  angularVelocity: number;
  throttle: number;
  currentStage: number;
  mass: number;
  initialMass: number;
  ignited: boolean;
  crashed: boolean;
  landed: boolean;
  elapsed: number;
  altitude: number;
  acceleration: number;
  dynamicPressure: number;
  orbit: OrbitalElements;
  prevRadialVel: number;
}

export interface ControlInput {
  turnLeft: boolean;
  turnRight: boolean;
  throttleUp: boolean;
  throttleDown: boolean;
  autopilot: boolean;
}

export type FlightPhase =
  | "READY"
  | "ASCENT"
  | "MAX_Q"
  | "STAGE_1"
  | "SPACE"
  | "INSERTION"
  | "ORBIT"
  | "FREE_FLIGHT";

export interface CheckpointSnapshot {
  phase: FlightPhase;
  flight: FlightState;
}
