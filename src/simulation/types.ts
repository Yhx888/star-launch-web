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

export type GravityModel = "patched" | "perturbed";

export interface Motion {
  /** 早期记录没有此字段，按地月摄动模型回放。 */
  gravityModel?: GravityModel;
  position: Vector2;
  velocity: Vector2;
  elapsed: number;
}

export interface FlightState extends Motion {
  angle: number;
  angularVelocity: number;
  throttle: number;
  currentStage: number;
  mass: number;
  initialMass: number;
  ignited: boolean;
  crashed: boolean;
  landed: boolean;
  impact?: "earth" | "moon" | "invalid";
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

export const FLIGHT_PHASES = ["READY", "ASCENT", "MAX_Q", "STAGE_1", "SPACE", "INSERTION", "ORBIT", "FREE_FLIGHT"] as const;
export type FlightPhase = typeof FLIGHT_PHASES[number];

export interface CheckpointSnapshot {
  phase: FlightPhase;
  flight: FlightState;
}
