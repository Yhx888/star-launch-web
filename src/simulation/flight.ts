import { orbitalElements, mapOrbit } from "./orbit";
import { EARTH, moonVelocity } from "./physics";
import { advanceMotion } from "./dynamics";
import { relativeMotion, traceStep } from "./world";
import { trajectory, type Trajectory } from "./transfer";
import type { FlightState, Motion, RocketConfig, Vector2 } from "./types";

// 月面软着陆阈值：相对月球速度低于此值视为成功着陆而非坠毁
export const MOON_LANDING_SPEED_LIMIT = 18;

export function massForStage(config: RocketConfig, stageIndex: number): number {
  return config.payloadMass + config.stages.slice(stageIndex).reduce((sum, stage) => sum + stage.wetMass, 0);
}

export function createInitialFlightState(config: RocketConfig, gravityModel: FlightState["gravityModel"] = "perturbed"): FlightState {
  const position = { x: 0, y: EARTH.radius };
  const velocity = { x: 0, y: 0 };
  const mass = massForStage(config, 0);
  return {
    gravityModel,
    position,
    velocity,
    angle: Math.PI / 2,
    angularVelocity: 0,
    throttle: 0,
    currentStage: 0,
    mass,
    initialMass: mass,
    ignited: false,
    crashed: false,
    landed: false,
    elapsed: 0,
    altitude: 0,
    acceleration: 0,
    dynamicPressure: 0,
    orbit: orbitalElements({ position, velocity }),
    prevRadialVel: 0
  };
}

export function separateStage(state: FlightState, config: RocketConfig): FlightState {
  if (state.currentStage >= config.stages.length - 1) return state;
  const currentStage = state.currentStage + 1;
  return {
    ...state,
    currentStage,
    mass: massForStage(config, currentStage),
    ignited: false
  };
}

export function stepFlight(state: FlightState, config: RocketConfig, dt: number): FlightState {
  const stage = config.stages[state.currentStage];
  if (!stage || state.crashed || state.landed || dt <= 0) return state;
  const at = (offset: number) => advanceMotion(state, stage, offset);
  const next = at(dt);
  if (![next.altitude, next.velocity.x, next.velocity.y, next.elapsed].every(Number.isFinite)) {
    return { ...state, crashed: true, impact: "invalid", ignited: false, throttle: 0, angularVelocity: 0 };
  }
  if (next.altitude === 0 && next.velocity.x === 0 && next.velocity.y === 0) return { ...state, ...next };
  const { sample, impact } = traceStep(state, next, at);
  const resolved = { ...state, ...sample, orbit: orbitalElements(sample) };
  if (!impact) return resolved;
  const stopped = { ...resolved, impact, ignited: false, throttle: 0, angularVelocity: 0 };
  if (impact === "earth" || relativeMotion(sample, "moon").speed > MOON_LANDING_SPEED_LIMIT) {
    return { ...stopped, crashed: true };
  }
  const velocity = moonVelocity(sample.elapsed);
  return { ...stopped, velocity, landed: true, acceleration: 0, dynamicPressure: 0,
    orbit: orbitalElements({ position: sample.position, velocity }), prevRadialVel: 0 };
}

/** 画面只外推一次短点火，让当前弹道和点火后的落点都能看清。 */
export function burnPreviewSeconds(altitude: number, lowAltitudeSeconds = Math.min(6, 1 + Math.sqrt(Math.max(0, altitude) / 400))): number {
  const t = Math.max(0, Math.min(1, (altitude - 35_000) / 85_000));
  return lowAltitudeSeconds - (lowAltitudeSeconds - 2) * t * t * (3 - 2 * t);
}

export function predictFlightPath(state: FlightState, config: RocketConfig, horizon: number, dt: number): Vector2[] {
  // 仿真接口允许请求长达一分钟的低空连续点火，不受画面取景限制。
  return forecastFlight(state, config, horizon, dt, burnPreviewSeconds(state.altitude, 60)).points;
}

export function coastOrbit(state: FlightState, config: RocketConfig) {
  return mapOrbit(state, { mass: state.mass, stage: config.stages[state.currentStage]! });
}

export function forecastFlight(
  state: FlightState, config: RocketConfig, horizon: number, dt: number, burnSeconds = burnPreviewSeconds(state.altitude)
): Trajectory {
  if (state.landed || state.crashed) return trajectory([], "inactive");
  if (!(dt > 0 && horizon > 0 && burnSeconds >= 0 && Number.isFinite(dt + horizon + burnSeconds))) {
    return trajectory([], "invalid");
  }
  const thrusting = state.ignited && state.throttle > 0;
  const duration = thrusting ? Math.min(horizon, burnSeconds) : 0;
  const samples: Motion[] = [state];
  let current = state;
  const steps = Math.max(1, Math.ceil(duration / Math.min(0.25, dt)));
  if (steps > 10_000) return trajectory(samples, "budget");
  const interval = duration / steps;
  for (let i = 0; i < steps && duration > 0; i++) {
    const next = stepFlight(current, config, interval);
    if (next.crashed || next.landed) {
      samples.push(next);
      if (next.impact === "moon") return trajectory(samples, "moon-impact", { kind: "impact", sample: next, altitude: 0 });
      return trajectory(samples, next.impact === "earth" ? "earth-impact" : "invalid");
    }
    current = next;
    samples.push(current);
  }
  if (duration >= horizon) return trajectory(samples, "time");
  const coast = coastOrbit({ ...current, orbit: orbitalElements(current) }, config);
  if (!thrusting) return coast;
  return trajectory(samples.concat(coast.samples.slice(1)), coast.end, coast.approach);
}
