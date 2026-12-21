import type { Vector2 } from "./types";
import { add, magnitude, normalize, scale } from "./vector";

export const EARTH = {
  radius: 6_371_000,
  mu: 3.986004418e14,
  surfaceDensity: 1.225,
  scaleHeight: 8_500
} as const;

// 月球采用游戏化缩距的地心圆轨道，保证高倍率自由飞行下可在分钟级实现地月转移。
// 缩距后飞掠相对速度远高于真实地月系，mu 相应调强以保留可感知的弹弓偏折与捕获能力。
// 公转方向取负（顺时针）：与重力转弯入轨的轨道方向一致，
// 地月转移才是尾追交会而非迎头碰撞，捕获与动力降落才有可行的 Δv。
export const MOON = {
  radius: 1_737_000,
  mu: 1.96112e13,
  orbitRadius: 20_000_000,
  angularSpeed: -Math.sqrt(3.986004418e14 / 20_000_000 ** 3),
  initialAngle: Math.PI / 3
} as const;

// 箭体姿态角速度的指数阻尼系数，飞行积分与轨迹预测共用同一来源
export const ANGULAR_DAMPING = 0.82;

export function moonPosition(time: number): Vector2 {
  const angle = MOON.initialAngle + MOON.angularSpeed * time;
  return { x: Math.cos(angle) * MOON.orbitRadius, y: Math.sin(angle) * MOON.orbitRadius };
}

/** 月球公转速度矢量（moonPosition 的解析导数），软着陆判定与月面 HUD 共用 */
export function moonVelocity(time: number): Vector2 {
  const angle = MOON.initialAngle + MOON.angularSpeed * time;
  const speed = MOON.angularSpeed * MOON.orbitRadius;
  return { x: -Math.sin(angle) * speed, y: Math.cos(angle) * speed };
}

export function gravityAcceleration(position: Vector2): Vector2 {
  const radius = magnitude(position);
  if (radius < 1) return { x: 0, y: 0 };
  return scale(normalize(position), -EARTH.mu / (radius * radius));
}

// 月球影响球（SOI）半径，取经典公式 r·(μ月/μ地)^(2/5) ≈ 6,000 km。
// 仿 patched conics：SOI 外忽略月球引力，绕地轨道保持闭合圆锥曲线；
// SOI 内完整取月球引力，弹弓、捕获与登月不受影响。
export const MOON_SOI_RADIUS = MOON.orbitRadius * (MOON.mu / EARTH.mu) ** 0.4;

/** SOI 边界带（1×~1.5×SOI）内平滑淡出，避免加速度在边界处跳变 */
export function moonInfluenceWeight(distanceToMoonCenter: number): number {
  const t = (distanceToMoonCenter - MOON_SOI_RADIUS) / (MOON_SOI_RADIUS * 0.5);
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  return 1 - t * t * (3 - 2 * t);
}

/**
 * 地心非惯性系下的月球第三体摄动：直接项减去月球对地心的间接项，
 * 并按 SOI 权重截断——SOI 外为零，靠近月球时直接项主导实现捕获。
 */
export function moonPerturbationAcceleration(position: Vector2, time: number): Vector2 {
  const moon = moonPosition(time);
  const toMoon = { x: moon.x - position.x, y: moon.y - position.y };
  const distance = magnitude(toMoon);
  if (distance < 1) return { x: 0, y: 0 };
  const weight = moonInfluenceWeight(distance);
  if (weight === 0) return { x: 0, y: 0 };
  const direct = scale(toMoon, MOON.mu / (distance * distance * distance));
  const indirect = scale(moon, -MOON.mu / (MOON.orbitRadius * MOON.orbitRadius * MOON.orbitRadius));
  return scale(add(direct, indirect), weight);
}

export function totalGravityAcceleration(position: Vector2, time: number): Vector2 {
  return add(gravityAcceleration(position), moonPerturbationAcceleration(position, time));
}

export function distanceToMoonSurface(position: Vector2, time: number): number {
  const moon = moonPosition(time);
  return magnitude({ x: position.x - moon.x, y: position.y - moon.y }) - MOON.radius;
}

// 指数大气：海平面密度 1.225 kg/m³、标高 8 500 m，180 km 以上视为真空
export function atmosphericDensity(altitude: number): number {
  if (altitude >= 180_000 || altitude < 0) return 0;
  return EARTH.surfaceDensity * Math.exp(-altitude / EARTH.scaleHeight);
}

export function dragAcceleration(
  velocity: Vector2,
  altitude: number,
  mass: number,
  dragCoefficient: number,
  referenceArea: number
): Vector2 {
  const speed = magnitude(velocity);
  if (speed === 0 || altitude > 180_000) return { x: 0, y: 0 };
  const density = atmosphericDensity(altitude);
  if (density === 0) return { x: 0, y: 0 };
  const force = 0.5 * density * speed * speed * dragCoefficient * referenceArea;
  return scale(normalize(velocity), -force / mass);
}

export function combinedAcceleration(parts: Vector2[]): Vector2 {
  return parts.reduce(add, { x: 0, y: 0 });
}
