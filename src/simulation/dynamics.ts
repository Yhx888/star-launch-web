import { EARTH, ANGULAR_DAMPING, atmosphericDensity, dragAcceleration } from "./physics";
import { coastGravity, primaryBody, sphereCrossing, type Body } from "./world";
import type { Motion, RocketStageConfig, Vector2 } from "./types";
import { dot, magnitude, normalize } from "./vector";

interface VehicleMotion extends Motion {
  angle: number;
  angularVelocity: number;
  mass: number;
  ignited: boolean;
  throttle: number;
}

/** 从同一初态可求任意步内时刻。轨道、接触判定与任务规则均在步外结算。 */
export function advanceMotion(state: VehicleMotion, stage: RocketStageConfig, dt: number) {
  if (state.gravityModel !== "patched") return advanceSegment(state, stage, dt);
  const body = primaryBody(state);
  const at = (offset: number) => advanceSegment(state, stage, offset, body);
  const next = at(dt);
  const edge = sphereCrossing(state, next, at, body);
  if (!edge) return next;
  return advanceSegment({ ...state, ...edge }, stage, next.elapsed - edge.elapsed, body === "moon" ? "earth" : "moon");
}

function advanceSegment(state: VehicleMotion, stage: RocketStageConfig, dt: number, body?: Body) {
  const altitudeAtStart = magnitude(state.position) - EARTH.radius;
  const onPad = altitudeAtStart <= 0.001 && state.velocity.x === 0 && state.velocity.y === 0;
  const supported = () => ({
    position: state.position, velocity: state.velocity, elapsed: state.elapsed + dt,
    angle: state.angle, angularVelocity: 0, altitude: altitudeAtStart,
    acceleration: 0, dynamicPressure: 0, prevRadialVel: 0
  });
  // 避免在发射台上积累角速度，点火瞬间猛烈释放。
  if (onPad && (!state.ignited || state.throttle === 0)) return supported();

  const angularVelocity = state.angularVelocity * Math.exp(-ANGULAR_DAMPING * dt);
  const angle = state.angle + (state.angularVelocity - angularVelocity) / ANGULAR_DAMPING;
  const thrust = state.ignited ? stage.thrust * state.throttle / state.mass : 0;
  const accelerationAt = (p: Vector2, v: Vector2, h: number, t: number, attitude: number) => {
    const gravity = coastGravity(p, t, body);
    const drag = dragAcceleration(v, h, state.mass, stage.dragCoefficient, stage.referenceArea);
    return {
      x: gravity.x + drag.x + Math.cos(attitude) * thrust,
      y: gravity.y + drag.y + Math.sin(attitude) * thrust
    };
  };
  const accelerationVector = accelerationAt(state.position, state.velocity, altitudeAtStart, state.elapsed, state.angle);
  if (onPad && dot(accelerationVector, normalize(state.position)) <= 0) {
    return {
      ...supported(), angularVelocity, angle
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
  const radius = magnitude(position);
  const altitude = radius - EARTH.radius;
  const elapsed = state.elapsed + dt;
  const finalAcceleration = accelerationAt(position, estimate, altitude, elapsed, angle);
  const velocity = {
    x: state.velocity.x + (accelerationVector.x + finalAcceleration.x) * dt / 2,
    y: state.velocity.y + (accelerationVector.y + finalAcceleration.y) * dt / 2
  };
  const speed = magnitude(velocity);
  const radialVel = (position.x * velocity.x + position.y * velocity.y) / radius;

  return {
    position,
    velocity,
    angularVelocity,
    angle,
    altitude,
    elapsed,
    acceleration: magnitude(finalAcceleration),
    dynamicPressure: 0.5 * atmosphericDensity(altitude) * speed * speed,
    prevRadialVel: radialVel
  };
}
