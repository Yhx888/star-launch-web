import { orbitalElements, mapOrbit, type FlightPath } from "./orbit";
import { EARTH, MOON, ANGULAR_DAMPING, atmosphericDensity, combinedAcceleration, distanceToMoonSurface, dragAcceleration, moonInfluenceWeight, moonPosition, moonVelocity, totalGravityAcceleration } from "./physics";
import type { FlightState, RocketConfig, Vector2 } from "./types";
import { dot, magnitude, normalize } from "./vector";

// 月面软着陆阈值：相对月球速度低于此值视为成功着陆而非坠毁
export const MOON_LANDING_SPEED_LIMIT = 18;

export function massForStage(config: RocketConfig, stageIndex: number): number {
  return config.payloadMass + config.stages.slice(stageIndex).reduce((sum, stage) => sum + stage.wetMass, 0);
}

export function createInitialFlightState(config: RocketConfig): FlightState {
  const position = { x: 0, y: EARTH.radius };
  const velocity = { x: 0, y: 0 };
  const mass = massForStage(config, 0);
  return {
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
  if (state.crashed || state.landed || dt <= 0) return state;
  const stage = config.stages[state.currentStage];
  if (!stage) return state;

  const onPad = state.altitude <= 0.001 && state.velocity.x === 0 && state.velocity.y === 0;
  if (onPad && (!state.ignited || state.throttle === 0)) {
    // 静止分支不推进姿态，同时清零角速度，避免发射台上长按方向键累积的角速度在点火瞬间猛烈释放
    return { ...state, elapsed: state.elapsed + dt, velocity: { x: 0, y: 0 }, angularVelocity: 0 };
  }

  const angularVelocity = state.angularVelocity * Math.exp(-ANGULAR_DAMPING * dt);
  const angle = state.angle + (state.angularVelocity - angularVelocity) / ANGULAR_DAMPING;
  const thrust = state.ignited ? stage.thrust * state.throttle / state.mass : 0;
  const accelerationAt = (p: Vector2, v: Vector2, h: number, t: number, attitude: number) =>
    combinedAcceleration([
      totalGravityAcceleration(p, t),
      dragAcceleration(v, h, state.mass, stage.dragCoefficient, stage.referenceArea),
      { x: Math.cos(attitude) * thrust, y: Math.sin(attitude) * thrust }
    ]);
  const accelerationVector = accelerationAt(state.position, state.velocity, state.altitude, state.elapsed, state.angle);
  if (onPad && dot(accelerationVector, normalize(state.position)) <= 0) {
    return {
      ...state,
      velocity: { x: 0, y: 0 },
      elapsed: state.elapsed + dt,
      angularVelocity,
      angle,
      acceleration: 0,
      dynamicPressure: 0
    };
  }
  // 速度 Verlet。阻力依赖速度，末端先用预测速度求阻力，再校正速度。
  const estimate = {
    x: state.velocity.x + accelerationVector.x * dt,
    y: state.velocity.y + accelerationVector.y * dt
  };
  const position = {
    x: state.position.x + (state.velocity.x + estimate.x) * dt / 2,
    y: state.position.y + (state.velocity.y + estimate.y) * dt / 2
  };
  const altitude = magnitude(position) - EARTH.radius;
  const elapsed = state.elapsed + dt;
  const finalAcceleration = accelerationAt(position, estimate, altitude, elapsed, angle);
  const velocity = {
    x: state.velocity.x + (accelerationVector.x + finalAcceleration.x) * dt / 2,
    y: state.velocity.y + (accelerationVector.y + finalAcceleration.y) * dt / 2
  };
  const speed = magnitude(velocity);
  const moonSurfaceGap = distanceToMoonSurface(position, elapsed);

  // 月面接触：相对月球速度决定软着陆还是坠毁（月球在公转，必须用相对速度）
  if (moonSurfaceGap < 0) {
    const moonV = moonVelocity(elapsed);
    const relSpeed = magnitude({ x: velocity.x - moonV.x, y: velocity.y - moonV.y });
    if (relSpeed <= MOON_LANDING_SPEED_LIMIT && Number.isFinite(relSpeed)) {
      // 软着陆：把箭体吸附到月面并随月球一起运动，不再积分
      const moon = moonPosition(elapsed);
      const outward = normalize({ x: position.x - moon.x, y: position.y - moon.y });
      const surfacePosition = { x: moon.x + outward.x * MOON.radius, y: moon.y + outward.y * MOON.radius };
      return {
        ...state,
        position: surfacePosition,
        velocity: { ...moonV },
        landed: true,
        ignited: false,
        throttle: 0,
        angularVelocity: 0,
        altitude: magnitude(surfacePosition) - EARTH.radius,
        elapsed,
        acceleration: 0,
        dynamicPressure: 0,
        orbit: orbitalElements({ position: surfacePosition, velocity: moonV }),
        prevRadialVel: 0
      };
    }
  }

  const crashed = altitude < 0
    || moonSurfaceGap < 0
    || !Number.isFinite(altitude)
    || !Number.isFinite(speed);

  if (crashed) {
    return { ...state, crashed: true, ignited: false, throttle: 0, angularVelocity: 0 };
  }

  const radialVel = (position.x * velocity.x + position.y * velocity.y) / magnitude(position);

  return {
    ...state,
    position,
    velocity,
    angularVelocity,
    angle,
    altitude,
    elapsed,
    acceleration: magnitude(finalAcceleration),
    dynamicPressure: 0.5 * atmosphericDensity(altitude) * speed * speed,
    orbit: orbitalElements({ position, velocity }),
    prevRadialVel: radialVel
  };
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

export function forecastFlight(
  state: FlightState, config: RocketConfig, horizon: number, dt: number, burnSeconds = burnPreviewSeconds(state.altitude)
): FlightPath {
  if (state.landed || state.crashed) return { points: [] };
  const thrusting = state.ignited && state.throttle > 0;
  const duration = thrusting ? Math.min(horizon, burnSeconds) : 0;
  const points = [state.position];
  const moon = moonPosition(state.elapsed);
  // 积分使用运动中的月球，显示时把近月点换回当前月心参考系。
  const displayPosition = (sample: FlightState) => {
    const center = moonPosition(sample.elapsed);
    const weight = moonInfluenceWeight(Math.hypot(sample.position.x - center.x, sample.position.y - center.y));
    return {
      x: sample.position.x + weight * (moon.x - center.x),
      y: sample.position.y + weight * (moon.y - center.y)
    };
  };
  let current = state;
  const steps = Math.max(1, Math.ceil(duration / Math.min(0.25, dt)));
  const interval = duration / steps;
  for (let i = 0; i < steps && duration > 0; i++) {
    const next = stepFlight(current, config, interval);
    if (next.crashed || next.landed) {
      let low = 0;
      let high = interval;
      for (let n = 0; n < 24; n++) {
        const mid = (low + high) / 2;
        const sample = stepFlight(current, config, mid);
        if (sample.crashed || sample.landed) high = mid;
        else low = mid;
      }
      points.push(displayPosition(stepFlight(current, config, low)));
      return { points };
    }
    current = next;
    points.push(displayPosition(current));
  }
  if (duration >= horizon) return { points };
  // 直接用关机瞬间的速度，避免末两点差分带来的半步推力误差。
  const coast = mapOrbit({ ...current, orbit: orbitalElements(current) });
  if (!thrusting) return coast;
  const offsetX = points.at(-1)!.x - current.position.x;
  const offsetY = points.at(-1)!.y - current.position.y;
  for (const point of coast.points.slice(1)) points.push({ x: point.x + offsetX, y: point.y + offsetY });
  return { points, encounterTime: coast.encounterTime };
}
