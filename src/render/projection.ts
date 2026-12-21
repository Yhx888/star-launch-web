import * as THREE from "three";
import type { Vector2 } from "../simulation/types";
import { EARTH, MOON, moonInfluenceWeight, moonPosition } from "../simulation/physics";
import { magnitude } from "../simulation/vector";
import { EARTH_RADIUS, MAP_SCALE } from "./framing";

export const MOON_VISUAL_RADIUS = 30;
const NEAR_VISUAL_LIMIT = 200_000;

// 除统一等比例投影外，还保留独立几何诊断所用的压缩映射。
export function visualAltitude(altitude: number): number {
  const safeAltitude = Math.max(0, altitude);
  if (safeAltitude <= NEAR_VISUAL_LIMIT) return 2.1 * Math.sqrt(safeAltitude / 30);
  // 高空压缩段：保持 200 km 以下镜头不变，将 2 万公里月球轨道压到约 700 场景单位，严格单调。
  const nearCap = 2.1 * Math.sqrt(NEAR_VISUAL_LIMIT / 30);
  return nearCap + 0.1432 * (Math.sqrt(safeAltitude) - Math.sqrt(NEAR_VISUAL_LIMIT));
}

export function projectTrajectoryPoint(point: Vector2): THREE.Vector3 {
  const radius = Math.hypot(point.x, point.y);
  if (radius === 0) return new THREE.Vector3();
  const renderedRadius = EARTH_RADIUS + visualAltitude(radius - EARTH.radius);
  return new THREE.Vector3(point.x / radius * renderedRadius, point.y / radius * renderedRadius, 0);
}

/** 月面高度到月心视觉距离增量的压缩映射：着陆（0 m）时为 0，随高度单调增长 */
export function moonVisualAltitude(moonSurfaceAltitude: number): number {
  return MOON_VISUAL_RADIUS * Math.sqrt(Math.max(0, moonSurfaceAltitude) / MOON.radius);
}

/**
 * 火箭渲染位置：地心口径投影与月心锚定投影按 SOI 权重混合。
 * 近月区若沿用地心口径，箭体会悬在月球视觉球面之外；月心锚定保证着陆时贴合月面。
 */
export function projectRocketPosition(position: Vector2, altitude: number, time: number): Vector2 {
  const earthRadiusPhys = Math.hypot(position.x, position.y);
  const earthRendered = EARTH_RADIUS + visualAltitude(altitude);
  const earthPoint = {
    x: earthRadiusPhys > 0 ? position.x / earthRadiusPhys * earthRendered : 0,
    y: earthRadiusPhys > 0 ? position.y / earthRadiusPhys * earthRendered : earthRendered
  };
  const moon = moonPosition(time);
  const toRocket = { x: position.x - moon.x, y: position.y - moon.y };
  const moonDistance = Math.hypot(toRocket.x, toRocket.y);
  const weight = moonInfluenceWeight(moonDistance);
  if (weight === 0 || moonDistance < 1) return earthPoint;
  const moonVisual = projectTrajectoryPoint(moon);
  const rendered = MOON_VISUAL_RADIUS + moonVisualAltitude(moonDistance - MOON.radius);
  const moonPoint = {
    x: moonVisual.x + toRocket.x / moonDistance * rendered,
    y: moonVisual.y + toRocket.y / moonDistance * rendered
  };
  return {
    x: earthPoint.x + (moonPoint.x - earthPoint.x) * weight,
    y: earthPoint.y + (moonPoint.y - earthPoint.y) * weight
  };
}

/**
 * 游戏中天体、火箭和所有轨迹共用等比例坐标。局部高度诊断仍可使用地心/月心放大视图。
 */
export function projectScenePoint(point: Vector2, time: number, uniform = false, out = new THREE.Vector3()): THREE.Vector3 {
  if (uniform) return out.set(point.x * MAP_SCALE, point.y * MAP_SCALE, 0);
  const projected = projectRocketPosition(point, Math.hypot(point.x, point.y) - EARTH.radius, time);
  return out.set(projected.x, projected.y, 0);
}

/**
 * 完整弹道仅应用一次全局比例。独立检查短时点火片段时可指定局部视窗，
 * 同一片段的两个坐标轴仍保持相同比例。
 */
export function projectPredictionLine(
  rawPoints: readonly Vector2[],
  rocketPosition?: Vector2,
  rocketAltitude = 0,
  viewHeight = 0,
  time = 0,
  headroom = 0.65
): THREE.Vector3[] {
  if (!rocketPosition || rawPoints.some(point => magnitude(point) <= EARTH.radius + 0.01)) {
    return rawPoints.map(point => projectScenePoint(point, time, true));
  }
  if (rocketAltitude >= 100_000) return rawPoints.map(point => projectScenePoint(point, time));
  const anchor = projectScenePoint(rocketPosition, time);
  const extent = rawPoints.reduce((peak, p) =>
    Math.max(peak, Math.hypot(p.x - rocketPosition.x, p.y - rocketPosition.y)), 1);
  const scale = viewHeight * headroom * Math.tanh(extent / 80_000) / extent;
  return rawPoints.map(p => new THREE.Vector3(
    anchor.x + (p.x - rocketPosition.x) * scale, anchor.y + (p.y - rocketPosition.y) * scale, 0
  ));
}

/** 把投影后的预测线整体平移，使首点落在火箭几何中心锚点上，不产生折角 */
export function anchorPredictionLine(points: readonly THREE.Vector3[], anchor: THREE.Vector3): THREE.Vector3[] {
  const first = points[0];
  if (!first) return [];
  const offset = anchor.clone().sub(first);
  return points.map((point) => point.clone().add(offset));
}

/** 闭合轨道预测的首尾漂移校正：摄动与积分误差按索引比例渐进分摊，使环精确闭合；缺口过大（非闭合弹道）时原样返回 */
export function closeOrbitLoop(points: readonly Vector2[], maxGapRatio = 0.05): Vector2[] {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length < 8) return [...points];
  const gapX = first.x - last.x;
  const gapY = first.y - last.y;
  const radius = Math.hypot(first.x, first.y);
  if (radius <= 0 || Math.hypot(gapX, gapY) > radius * maxGapRatio) return [...points];
  const denom = points.length - 1;
  return points.map((point, index) => ({
    x: point.x + gapX * (index / denom),
    y: point.y + gapY * (index / denom)
  }));
}

export function cameraFollowFactor(altitude: number): number {
  return THREE.MathUtils.smoothstep(altitude, 6_000, 12_000);
}

export function cameraRadialBlend(altitude: number): number {
  return THREE.MathUtils.lerp(0.62, 0.55, THREE.MathUtils.smoothstep(altitude, 50_000, 150_000));
}

export function lowAltitudeViewHeight(altitude: number): number {
  return 18 + visualAltitude(altitude) * 1.9;
}

export function flightViewHeight(altitude: number, speed: number): number {
  const visualAlt = visualAltitude(altitude);
  const speedBased = 20 + speed * 0.02;
  return Math.max(18, Math.min(200, Math.max(visualAlt * 1.212, speedBased)));
}

export function rocketDisplayScale(altitude: number): number {
  const nearBoost = THREE.MathUtils.lerp(1, 3.5, THREE.MathUtils.smoothstep(altitude, 35_000, 150_000));
  // 深空回落：靠近月球时缩小箭体显示，保证星球视觉上比火箭更大
  const deepSpaceTaper = THREE.MathUtils.lerp(1, 0.45, THREE.MathUtils.smoothstep(altitude, 500_000, 5_000_000));
  return nearBoost * deepSpaceTaper;
}

export function launchCameraCenterY(): number {
  return EARTH_RADIUS + 5;
}

/** 偏移沿当地径向测量，正值让镜头留出下方的地平线。 */
export function cameraFraming(altitude: number, speed: number, moonHeight: number) {
  const rise = visualAltitude(altitude);
  const follow = cameraFollowFactor(altitude);
  const orbit = THREE.MathUtils.smoothstep(altitude, 80_000, 150_000);
  const transfer = THREE.MathUtils.smoothstep(altitude, 220_000, 2_000_000);
  const nearHeight = lowAltitudeViewHeight(altitude);
  const wideHeight = Math.max(flightViewHeight(altitude, speed) * 1.65, rise * 1.96);
  const approachHeight = Math.min(185, 34 + 0.075 * Math.sqrt(Math.max(0, moonHeight)));
  const height = THREE.MathUtils.lerp(THREE.MathUtils.lerp(nearHeight, wideHeight, orbit), approachHeight, transfer);
  const launchOffset = EARTH_RADIUS - launchCameraCenterY() + rise * 0.18;
  const turn = THREE.MathUtils.smoothstep(altitude, 12_000, 40_000);
  const tracking = THREE.MathUtils.lerp(0.03, 0.8 - cameraRadialBlend(altitude) - 0.08 * orbit, turn);
  const offset = THREE.MathUtils.lerp(launchOffset, height * tracking, follow);
  return { height, radialOffset: THREE.MathUtils.lerp(offset, approachHeight * 0.12, transfer) };
}
