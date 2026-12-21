import type { FlightState, Vector2 } from "../simulation/types";
import { EARTH, distanceToMoonSurface } from "../simulation/physics";
import { magnitude, normalize } from "../simulation/vector";

export const EARTH_RADIUS = 63.71;
export const MAP_SCALE = EARTH_RADIUS / EARTH.radius;
export const STAGE_HEIGHTS = [2.6, 2.1, 1.65];
export const STAGE_GAP = 0.07;
const FLAME_HALF_HEIGHT = 1.2;
const HALF_ROCKET_PIXELS = 56;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
function smoothstep(value: number, min: number, max: number) {
  const t = clamp((value - min) / (max - min), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 全局地图箭头随视野线性缩放，保持克制的小尺寸 */
export function mapArrowScale(viewHeight: number): number {
  return viewHeight * 0.006;
}

export function mapApsides(points: readonly Vector2[], orbit: Pick<FlightState["orbit"], "apoapsis" | "periapsis">) {
  let ap: Vector2 | undefined;
  let pe: Vector2 | undefined;
  let highest = -Infinity;
  let lowest = Infinity;
  for (const point of points) {
    const altitude = magnitude(point) - EARTH.radius;
    if (altitude > highest) { highest = altitude; ap = point; }
    if (altitude < lowest) { lowest = altitude; pe = point; }
  }
  // 撞击和月球换段后，地心二体根数给出的拱点可能根本不在这段轨迹上。
  return {
    ap: Math.abs(highest - orbit.apoapsis) < 500 ? ap : undefined,
    pe: orbit.periapsis > 0 && Math.abs(lowest - orbit.periapsis) < 500 ? pe : undefined
  };
}

export function mapViewHeightForPrediction(
  anchor: Vector2,
  points: readonly Vector2[],
  aspect: number
): number {
  const safeAspect = Math.max(0.5, aspect);
  // 由弧线本身决定尺度，否则千米级的弹道在地球全景中会缩成一个像素。
  let needed = points.length ? 0.006 : 0.1;
  for (const point of points) {
    needed = Math.max(needed, Math.abs(point.y - anchor.y), Math.abs(point.x - anchor.x) / safeAspect);
  }
  return Math.min(2 * needed * 1.15, 2_600);
}

/** 火箭视角允许平移镜头，全局地图固定火箭居中。取景同时给两侧 HUD 和顶栏留白。 */
export function fitTrajectoryView(
  target: Vector2, points: readonly Vector2[], width: number, height: number, minimum: number, map: boolean,
  groundMargin = 70
) {
  const side = width < 1360 ? 278 : 386;
  const top = 142;
  const bottom = map ? top : groundMargin;
  const usableWidth = Math.max(1, width - side * 2);
  const usableHeight = Math.max(1, height - top - bottom);
  let left = target.x, right = target.x, low = target.y, high = target.y;
  for (const p of points) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    low = Math.min(low, p.y);
    high = Math.max(high, p.y);
  }
  if (map) {
    const dx = Math.max(right - target.x, target.x - left);
    const dy = Math.max(high - target.y, target.y - low);
    return { center: target, height: Math.max(minimum, 2 * height * dx / usableWidth, 2 * height * dy / usableHeight) };
  }
  const scale = Math.max(minimum / height, (right - left) / usableWidth, (high - low) / usableHeight);
  const center = {
    x: clamp(target.x, right - scale * usableWidth / 2, left + scale * usableWidth / 2),
    y: clamp(target.y, high - scale * (height / 2 - top), low + scale * (height / 2 - bottom))
  };
  return { center, height: scale * height };
}

export function launchSiteOpacity(altitude: number): number {
  return 1 - smoothstep(altitude, 2_000, 15_000);
}

/** 当前级底部相对 rocket group 原点的 Y 偏移；渲染时以此把可见箭体底部锚定到投影点 */
export function stageBottomY(currentStage: number): number {
  return STAGE_HEIGHTS
    .slice(0, Math.max(0, currentStage))
    .reduce((sum, height) => sum + height + STAGE_GAP, 0);
}

export function flameMountY(heights: number[], currentStage: number, scale = 1): number {
  const stageBottom = heights
    .slice(0, Math.max(0, currentStage))
    .reduce((sum, height) => sum + height + STAGE_GAP, 0);
  return stageBottom - FLAME_HALF_HEIGHT * scale;
}

/** 可见火箭的几何中心相对于 rocket group 原点的 Y 偏移 */
export function rocketVisualCenterY(currentStage: number): number {
  const stageBottom = STAGE_HEIGHTS
    .slice(0, currentStage)
    .reduce((sum, h) => sum + h + STAGE_GAP, 0);
  const totalTop = STAGE_HEIGHTS.reduce((sum, h) => sum + h + STAGE_GAP, 0) + 0.58 + 0.625;
  return (stageBottom + totalTop) / 2;
}


export function mapHeight(
  state: FlightState, anchor: Vector2, points: readonly Vector2[], width: number, height: number,
  previous: FlightState | undefined, previousHeight: number, delta: number
): number {
  const minimum = mapViewHeightForPrediction(anchor, points, width / Math.max(1, height));
  // 近圆化的最后几秒，轨迹会从短弧展开成整圈，提前为地球留出位置。
  const circularizing = smoothstep(state.orbit.periapsis, -3_200_000, -600_000)
    * (1 - smoothstep(state.altitude, 300_000, 1_500_000));
  const fullOrbit = 4 * EARTH_RADIUS * height / Math.max(1, Math.min(height - 284, width - (width < 1360 ? 556 : 772)));
  const target = fitTrajectoryView(anchor, points, width, height, Math.max(minimum, fullOrbit * circularizing), true).height;
  if (!previous || previous.altitude <= 0 || state.altitude <= 0 || state.elapsed - previous.elapsed >= 7) return target;
  // 只平滑镜头。地表交点快速分开时优先保证弧段完整。
  const factor = Math.exp(2.2 * delta);
  return Math.max(minimum, clamp(target, previousHeight / factor, previousHeight * factor));
}

export function rocketPose(state: FlightState, anchor: Vector2, moon: Vector2, height: number) {
  const moonHeight = distanceToMoonSurface(state.position, state.elapsed);
  const lunar = moonHeight < state.altitude;
  const h = Math.max(0, Math.min(state.altitude, moonHeight));
  const viewHeight = (580 + 2.8 * h + 21_000 * -Math.expm1(-h / 8_000)) * MAP_SCALE;
  const center = rocketVisualCenterY(state.currentStage);
  const half = center - stageBottomY(state.currentStage);
  const scale = HALF_ROCKET_PIXELS * viewHeight / (Math.max(1, height) * half);
  const padUnit = HALF_ROCKET_PIXELS * 580 * MAP_SCALE / (Math.max(1, height) * rocketVisualCenterY(0));
  const ax = Math.cos(state.angle), ay = Math.sin(state.angle);
  const normal = normalize({ x: anchor.x - (lunar ? moon.x : 0), y: anchor.y - (lunar ? moon.y : 0) });
  const outward = ax * normal.x + ay * normal.y;
  // 贴地时相机与箭体一起抬高，喷口不能穿入表面。
  const lift = half * scale * (1 - smoothstep(h, 0, 300));
  const clearance = outward > 0 ? Math.max(0, h * MAP_SCALE / outward + lift - half * scale) : Infinity;
  const x = anchor.x + ax * lift, y = anchor.y + ay * lift;
  return {
    viewHeight, scale, padUnit, maxFlame: clearance / (2 * FLAME_HALF_HEIGHT * scale),
    x, y, originX: x - ax * center * scale, originY: y - ay * center * scale
  };
}
