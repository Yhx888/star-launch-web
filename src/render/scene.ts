import * as THREE from "three";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { buildLaunchSite } from "./launchSite";
import type { FlightState, RocketConfig, Vector2 } from "../simulation/types";
import { EARTH, MOON, distanceToMoonSurface, moonInfluenceWeight, moonPosition } from "../simulation/physics";
import type { SceneFrame } from "../game/prediction";
import { trajectoryFrame } from "./trajectory";
import type { Trajectory } from "../simulation/transfer";
import { magnitude } from "../simulation/vector";

export { predictionTiming } from "../game/prediction";

const EARTH_RADIUS = 63.71;
const MAP_SCALE = EARTH_RADIUS / EARTH.radius;
export const MOON_VISUAL_RADIUS = 30;
const NEAR_VISUAL_LIMIT = 200_000;
const STAGE_HEIGHTS = [2.6, 2.1, 1.65];
const STAGE_GAP = 0.07;
const FLAME_HALF_HEIGHT = 1.2;

/** 全局地图箭头随视野线性缩放，保持克制的小尺寸 */
export function mapArrowScale(viewHeight: number): number {
  return viewHeight * 0.006;
}

export function generateStarPositions(): number[] {
  const positions: number[] = [];
  for (let index = 0; index < 700; index += 1) {
    const radius = 70 + Math.random() * 170;
    const angle = Math.random() * Math.PI * 2;
    positions.push(Math.cos(angle) * radius, Math.sin(angle) * radius, -18 - Math.random() * 12);
  }
  // 外层星群覆盖地月全局视野，密度足够避免深空无星
  for (let index = 0; index < 1_600; index += 1) {
    const radius = 240 + Math.random() * 2_760;
    const angle = Math.random() * Math.PI * 2;
    positions.push(Math.cos(angle) * radius, Math.sin(angle) * radius, -18 - Math.random() * 12);
  }
  return positions;
}

export function stageVisibility(stageCount: number, currentStage: number): boolean[] {
  return Array.from({ length: stageCount }, (_, index) => index >= currentStage);
}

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

function sampleIndex(index: number, count: number, length: number): number {
  if (length <= count) return index;
  return count === 1 ? length - 1 : Math.round(index * (length - 1) / (count - 1));
}

export function sampleTrajectoryPoints<T>(points: readonly T[], capacity: number): T[] {
  const count = Math.max(0, Math.floor(capacity));
  if (count === 0 || points.length === 0) return [];
  if (points.length <= count) return [...points];
  return Array.from({ length: count }, (_, i) => points[sampleIndex(i, count, points.length)]!);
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
    x: THREE.MathUtils.clamp(target.x, right - scale * usableWidth / 2, left + scale * usableWidth / 2),
    y: THREE.MathUtils.clamp(target.y, high - scale * (height / 2 - top), low + scale * (height / 2 - bottom))
  };
  return { center, height: scale * height };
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

export function launchSiteOpacity(altitude: number): number {
  return 1 - THREE.MathUtils.smoothstep(altitude, 2_000, 15_000);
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

export function writeTrailBuffer(points: THREE.Vector3[], geometry: THREE.BufferGeometry): void {
  const attribute = geometry.getAttribute("position") as THREE.BufferAttribute;
  const count = Math.min(points.length, attribute.count);
  for (let index = 0; index < count; index += 1) {
    const point = points[index];
    if (point) attribute.setXYZ(index, point.x, point.y, point.z);
  }
  attribute.needsUpdate = true;
  geometry.setDrawRange(0, count);
  // Three.js 不会随动态顶点自动更新包围球，旧范围会让高空轨迹被整个剔除。
  geometry.boundingSphere ??= new THREE.Sphere();
  geometry.boundingSphere.setFromPoints(points);
}

const PATH_CAPACITY = 1040;

/** WebGL 原生线宽常被限制成一个像素，用固定数量的实例化线段保持屏幕线宽。 */
export class OrbitLine extends Line2 {
  private readonly pool: THREE.Vector3[] = [];
  private readonly projected: THREE.Vector3[] = [];

  constructor(color: number, opacity: number) {
    const geometry = new LineGeometry().setPositions(new Float32Array(PATH_CAPACITY * 3));
    super(geometry, new LineMaterial({ color, linewidth: 1.8, opacity, transparent: true, alphaToCoverage: true }));
    const start = geometry.getAttribute("instanceStart") as THREE.InterleavedBufferAttribute;
    start.data.setUsage(THREE.DynamicDrawUsage);
    geometry.instanceCount = 0;
  }

  /** 返回本帧有效的投影点，下一帧覆盖。每条线最多分配 PATH_CAPACITY 个向量。 */
  project(path: readonly Vector2[]): readonly THREE.Vector3[] {
    const count = Math.min(path.length, PATH_CAPACITY);
    this.visible = count > 1;
    this.projected.length = count;
    for (let i = 0; i < count; i++) {
      const p = path[sampleIndex(i, count, path.length)]!;
      const out = this.pool[i] ??= new THREE.Vector3();
      this.projected[i] = projectScenePoint(p, 0, true, out);
    }
    this.updatePath(this.projected);
    return this.projected;
  }

  updatePath(points: THREE.Vector3[]): void {
    const start = this.geometry.getAttribute("instanceStart");
    const end = this.geometry.getAttribute("instanceEnd");
    this.geometry.instanceCount = Math.max(0, Math.min(points.length - 1, start.count));
    for (let i = 0; i < this.geometry.instanceCount; i++) {
      const a = points[i]!, b = points[i + 1]!;
      start.setXYZ(i, a.x, a.y, a.z);
      end.setXYZ(i, b.x, b.y, b.z);
    }
    // 两个属性共用同一块交错缓冲区。
    start.needsUpdate = true;
    this.geometry.boundingSphere ??= new THREE.Sphere();
    this.geometry.boundingSphere.setFromPoints(points);
  }
}

export class FlightScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly rocket = new THREE.Group();
  private readonly flame: THREE.Mesh;
  private readonly mapArrow: THREE.Mesh;
  private readonly launchSite = new THREE.Group();
  private readonly launchMaterials: THREE.Material[] = [];
  private readonly trailGeometry = new THREE.BufferGeometry();
  private readonly trail: THREE.Line;
  private readonly incoming = new OrbitLine(0xb9cedc, 0.8);
  private readonly prediction = new OrbitLine(0x91f6ed, 0.96);
  private readonly burnLine = new OrbitLine(0xffb65c, 0.95);
  private readonly referenceArcs = new THREE.Group();
  private moonOrbit!: THREE.Line;
  private readonly encounter = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(Array.from({ length: 96 }, (_, i) => {
      const angle = Math.PI * 2 * i / 96;
      return new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
    })),
    new THREE.LineBasicMaterial({ color: 0xd3eeff, transparent: true, opacity: 0.8, depthTest: false })
  );
  private apsides: ReturnType<typeof mapApsides> = { ap: undefined, pe: undefined };
  private readonly stageMeshes: THREE.Object3D[] = [];
  private readonly trailPoints: THREE.Vector3[] = [];
  private moon!: THREE.Mesh;
  private earth!: THREE.Mesh;
  private stars!: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly earthDisc = new THREE.Mesh(
    new THREE.CircleGeometry(EARTH_RADIUS, 8192), new THREE.MeshBasicMaterial({ color: 0x629ef2 })
  );
  private readonly moonDisc = new THREE.Mesh(
    new THREE.CircleGeometry(MOON.radius * MAP_SCALE, 4096), new THREE.MeshBasicMaterial({ color: 0xc9c3b7 })
  );
  private disposed = false;
  private lastStage = 0;
  private viewHeight = 18;
  private cameraCenter = new THREE.Vector2(0, launchCameraCenterY());
  private renderedState?: FlightState;
  forecast?: Trajectory;
  private extension?: { tip: THREE.Vector3; direction: number };
  private lastRenderTime = 0;
  private readonly displayedPrediction: THREE.Vector3[] = [];
  mapMode = false;
  burnPreview = false;

  constructor(canvas: HTMLCanvasElement, config: RocketConfig) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x101c32, 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 500);
    this.camera.position.set(0, 0, 150);
    this.camera.lookAt(0, 0, 0);

    this.scene.add(new THREE.HemisphereLight(0xfff6ed, 0x607ead, 1.65));
    const sun = new THREE.DirectionalLight(0xffebce, 2.8);
    sun.position.set(-45, 75, 90);
    sun.castShadow = true;
    this.scene.add(sun);

    this.createStars();
    this.createEarth();
    this.createMoon();
    // 高倍率近景下用精确圆周填补多面体轮廓与球面间的缝隙。
    this.earthDisc.position.z = -7;
    this.scene.add(this.earthDisc, this.moonDisc);
    this.encounter.visible = false;
    this.scene.add(this.encounter);
    buildLaunchSite(this.launchSite, this.launchMaterials);
    this.launchSite.position.y = EARTH_RADIUS;
    this.scene.add(this.launchSite);
    this.createRocket(config);
    this.scene.add(this.rocket);

    this.flame = this.createFlame();
    this.rocket.add(this.flame);
    this.mapArrow = this.createMapArrow();
    this.scene.add(this.mapArrow);
    const trailAttribute = new THREE.Float32BufferAttribute(new Float32Array(520 * 3), 3);
    trailAttribute.setUsage(THREE.DynamicDrawUsage);
    this.trailGeometry.setAttribute("position", trailAttribute);
    this.trailGeometry.setDrawRange(0, 0);
    this.trail = new THREE.Line(this.trailGeometry, new THREE.LineBasicMaterial({ color: 0xf2c66d, transparent: true, opacity: 0.45 }));
    this.trail.position.z = -1;
    this.scene.add(this.trail);
    this.prediction.position.z = 0.2;
    this.burnLine.position.z = 0.1;
    this.scene.add(this.incoming, this.prediction, this.burnLine);
    this.resize();
  }

  private createMapArrow(): THREE.Mesh {
    const shape = new THREE.Shape();
    shape.moveTo(0, 3);
    shape.lineTo(-1.5, -1.5);
    shape.lineTo(0, -0.8);
    shape.lineTo(1.5, -1.5);
    shape.closePath();
    const geometry = new THREE.ShapeGeometry(shape);
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = 2.5;
    mesh.visible = false;
    return mesh;
  }

  private createStars(): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(generateStarPositions(), 3));
    // 正交相机下用固定像素尺寸，避免深空大视野时星星小到不可见
    this.stars = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: 0xe6efff, size: 1.45, sizeAttenuation: false, transparent: true, opacity: 0.42
    }));
    this.scene.add(this.stars);
  }

  private planetGeometry(radius: number, lunar: boolean): THREE.IcosahedronGeometry {
    const geometry = new THREE.IcosahedronGeometry(radius, lunar ? 18 : 11);
    const vertices = geometry.getAttribute("position");
    const colors = new THREE.Float32BufferAttribute(new Float32Array(vertices.count * 3), 3);
    const color = new THREE.Color();
    for (let i = 0; i < vertices.count; i += 3) {
      const x = vertices.getX(i) / radius;
      const y = vertices.getY(i) / radius;
      const z = vertices.getZ(i) / radius;
      const terrain = Math.sin(9 * x + 3 * y) + Math.cos(12 * y - 2 * z) + 0.45 * Math.sin(18 * (x + z));
      if (lunar) {
        const basins = Math.sin(7 * x + 4 * y + 2 * Math.sin(5 * y)) + Math.cos(9 * y - 3 * z + 2 * x)
          + 0.6 * Math.sin(13 * z - 7 * x) + 0.22 * Math.cos(29 * x + 19 * y);
        color.set(basins > 1.32 ? 0xa19da5 : basins > 0.85 ? 0xbbb4b2 : 0xd8d0c3);
      } else {
        color.set(terrain > 1.15 ? 0x77ab94 : terrain > 0.7 ? 0x99c6a6 : terrain > 0.45 ? 0x57a6b4 : 0x377b9c);
      }
      for (let j = 0; j < 3; j++) colors.setXYZ(i + j, color.r, color.g, color.b);
    }
    geometry.setAttribute("color", colors);
    return geometry;
  }

  private createMoon(): void {
    this.moon = new THREE.Mesh(
      this.planetGeometry(MOON_VISUAL_RADIUS, true),
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 })
    );
    this.moon.position.z = -2.5;
    this.scene.add(this.moon);

    const orbitRadius = MOON.orbitRadius * MAP_SCALE;
    const points = Array.from({ length: 193 }, (_, index) => {
      const angle = index / 192 * Math.PI * 2;
      return new THREE.Vector3(Math.cos(angle) * orbitRadius, Math.sin(angle) * orbitRadius, -2.6);
    });
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({ color: 0xa9c9c7, transparent: true, opacity: 0.09 });
    this.moonOrbit = new THREE.Line(geometry, material);
    this.scene.add(this.moonOrbit);
  }

  private createEarth(): void {
    this.earth = new THREE.Mesh(
      this.planetGeometry(EARTH_RADIUS, false),
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92 })
    );
    this.earth.receiveShadow = true;
    this.earth.position.z = -3;
    this.scene.add(this.earth);

    // 近景下大气外缘可能横跨整个屏幕，沿高度淡出以免被误认成地平线。
    const ring = new THREE.RingGeometry(EARTH_RADIUS, EARTH_RADIUS + 0.5, 2048, 6);
    const radii = ring.getAttribute("position");
    const tint = new THREE.Float32BufferAttribute(new Float32Array(radii.count * 4), 4);
    for (let i = 0; i < radii.count; i++) {
      const t = (Math.hypot(radii.getX(i), radii.getY(i)) - EARTH_RADIUS) / 0.5;
      tint.setXYZW(i, 0.22, 0.76, 0.88, 0.5 * (1 - t) ** 3);
    }
    ring.setAttribute("color", tint);
    const atmosphere = new THREE.Mesh(ring,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    atmosphere.position.z = -3.2;
    this.referenceArcs.add(atmosphere);
    this.scene.add(this.referenceArcs);

    [8_000, 35_000, 80_000, 150_000].forEach((altitude) => {
      const radius = EARTH_RADIUS + altitude * MAP_SCALE;
      const points = Array.from({ length: 1025 }, (_, index) => {
        const angle = index / 1024 * Math.PI * 2;
        return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, -1.5);
      });
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineBasicMaterial({ color: 0xa9c9c7, transparent: true, opacity: 0.09 });
      this.referenceArcs.add(new THREE.Line(geometry, material));
    });

  }

  private createRocket(config: RocketConfig): void {
    let y = 0;
    const heights = STAGE_HEIGHTS;
    const graphite = new THREE.MeshStandardMaterial({ color: 0x324458, flatShading: true });
    const ivory = new THREE.MeshStandardMaterial({ color: 0xfff7e2, flatShading: true });
    const accent = new THREE.MeshStandardMaterial({ color: 0xf06a49, flatShading: true });
    config.stages.forEach((stage, index) => {
      const height = heights[index] ?? 1.5;
      const radius = 0.56 - index * 0.07;
      const group = new THREE.Group();
      group.position.y = y;
      const section = (base: number, length: number, bottom: number, top: number, material: THREE.Material) => {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, length, 10), material);
        mesh.position.y = base + length / 2;
        group.add(mesh);
      };
      const paint = new THREE.MeshStandardMaterial({ color: stage.color, flatShading: true });
      section(0, 0.25, radius * 0.76, radius * 0.48, graphite);
      section(0.21, 0.19, radius * 0.73, radius, ivory);
      section(0.4, height - 0.55, radius, radius, paint);
      section(height - 0.15, 0.15, radius, radius, index === 1 ? accent : ivory);
      section(height, STAGE_GAP, radius, radius - 0.06, graphite);
      if (index === 0) {
        section(1.78, 0.15, radius + 0.01, radius + 0.01, ivory);
        for (const side of [-1, 1]) {
          const fin = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.05, 4), accent);
          fin.position.set(side * 0.67, 0.63, 0);
          fin.rotation.z = side * 0.35;
          group.add(fin);
        }
      } else if (index === 2) {
        const rim = new THREE.Mesh(new THREE.CircleGeometry(0.24, 12), ivory);
        const glass = new THREE.Mesh(new THREE.CircleGeometry(0.17, 12), graphite);
        rim.position.set(0, 1, radius);
        glass.position.set(0, 1, radius + 0.02);
        group.add(rim, glass);
      }
      this.rocket.add(group);
      this.stageMeshes.push(group);
      y += height + STAGE_GAP;
    });
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.43, 1.25, 10), ivory);
    nose.position.y = y + 0.58;
    nose.castShadow = true;
    this.rocket.add(nose);
  }

  private createFlame(): THREE.Mesh {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 2.4, 7),
      new THREE.MeshBasicMaterial({ color: 0xff9150, transparent: true, opacity: 0.88 })
    );
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.6, 7), new THREE.MeshBasicMaterial({ color: 0xffefab }));
    core.position.set(0, -0.4, 0.24);
    flame.add(core);
    flame.position.y = -1.2;
    flame.rotation.z = Math.PI;
    flame.visible = false;
    return flame;
  }

  update({ state, primary, burn }: SceneFrame, elapsed: number, preview = false): void {
    const anchor = projectScenePoint(state.position, state.elapsed, true);
    const { x, y } = anchor;
    const moonHeight = distanceToMoonSurface(state.position, state.elapsed);
    const moonVisual = projectScenePoint(moonPosition(state.elapsed), state.elapsed, true);
    this.earth.visible = this.moon.visible = !this.mapMode;
    this.earthDisc.material.color.setHex(this.mapMode ? 0x629ef2 : 0x385c6d);
    this.moonDisc.material.color.setHex(this.mapMode ? 0xc9c3b7 : 0xbfb8ae);
    // 当前月球遮住其后的地心轨迹。真正的交会点由未来月球轮廓标出。
    this.moonDisc.position.set(moonVisual.x, moonVisual.y, 0.45);
    this.moon.scale.setScalar(MOON.radius * MAP_SCALE / MOON_VISUAL_RADIUS);
    this.moon.position.set(moonVisual.x, moonVisual.y, -2.5);
    this.stars.material.opacity = this.mapMode ? 0.12 : 0.42;
    this.referenceArcs.visible = !this.mapMode && this.viewHeight < 60;
    this.flame.visible = state.ignited && state.throttle > 0 && !state.crashed;
    this.flame.scale.y = 0.35 + state.throttle * (0.75 + Math.sin(elapsed * 36) * 0.08);
    this.flame.scale.x = 1 - state.currentStage * 0.15;
    const siteOpacity = launchSiteOpacity(state.altitude);
    const sky = 1 - THREE.MathUtils.smoothstep(state.altitude, 0, 18_000);
    this.renderer.domElement.style.setProperty("--sky", String(this.mapMode ? 0 : sky));
    this.launchSite.visible = !this.mapMode && siteOpacity > 0;
    this.launchMaterials.forEach((material) => { material.opacity = siteOpacity; });

    if (state.currentStage !== this.lastStage) {
      if (state.currentStage < this.lastStage) this.resetFlightVisuals();
      stageVisibility(this.stageMeshes.length, state.currentStage).forEach((visible, index) => {
        const stage = this.stageMeshes[index];
        if (stage) stage.visible = visible;
      });
      this.lastStage = state.currentStage;
    }

    this.trail.visible = !state.landed && !this.mapMode;
    if (this.trail.visible && state.altitude > 50 && Math.floor(elapsed * 12) % 2 === 0) {
      const last = this.trailPoints.at(-1);
      const spacing = this.viewHeight * 0.002;
      if (!last || (last.x - x) ** 2 + (last.y - y) ** 2 > spacing ** 2) {
        this.trailPoints.push(new THREE.Vector3(x, y, -0.5));
        if (this.trailPoints.length > 520) this.trailPoints.shift();
        writeTrailBuffer(this.trailPoints, this.trailGeometry);
      }
    }

    if (!primary) {
      this.prediction.visible = this.incoming.visible = this.encounter.visible = this.burnLine.visible = false;
      this.apsides = { ap: undefined, pe: undefined };
      this.displayedPrediction.length = 0;
      this.forecast = this.extension = undefined;
    } else if (state !== this.renderedState || this.forecast !== primary || this.burnLine.visible !== !!burn) {
      this.forecast = primary;
      const frame = trajectoryFrame(state);
      const arrival = primary.approach && frame.epoch(primary.approach.sample.elapsed);
      const forward = frame.forward(primary);
      const behind = frame.backward(primary.behind);
      this.apsides = mapApsides(forward.concat(behind), state.orbit);
      this.prediction.material.color.setHex(this.mapMode ? 0xabbccd : 0x91f6ed);
      this.prediction.material.opacity = this.mapMode ? 0.7 : 0.96;
      this.incoming.material.color.copy(this.prediction.material.color);
      this.incoming.material.opacity = this.mapMode ? 0.7 : 0.78;
      this.displayedPrediction.length = 0;
      this.displayedPrediction.push(...this.prediction.project(forward));
      this.extension = undefined;
      if (["range", "time", "budget"].includes(primary.end) && this.displayedPrediction.length > 1) {
        const tip = this.displayedPrediction.at(-1)!, previous = this.displayedPrediction.at(-2)!;
        this.extension = { tip, direction: Math.atan2(previous.y - tip.y, tip.x - previous.x) };
      }
      this.displayedPrediction.push(...this.incoming.project(behind));
      this.displayedPrediction.push(...this.burnLine.project(burn ? frame.forward(burn) : []));

      this.encounter.visible = arrival !== undefined && arrival - state.elapsed > 1;
      if (arrival !== undefined) {
        const future = projectScenePoint(moonPosition(arrival), arrival, true);
        const radius = MOON.radius * MAP_SCALE;
        this.encounter.position.copy(future);
        this.encounter.scale.setScalar(radius);
      }
    }
    const previous = this.renderedState;
    const delta = THREE.MathUtils.clamp(elapsed - this.lastRenderTime, 0, 0.1);
    this.lastRenderTime = elapsed;
    this.renderedState = state;

    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    const aspect = width / Math.max(1, height);
    if (this.mapMode) {
      const minimum = mapViewHeightForPrediction(anchor, this.displayedPrediction, aspect);
      // 近圆化的最后几秒，轨迹会从短弧迅速展开成整圈。按近地点提前给地球留出位置。
      const circularizing = THREE.MathUtils.smoothstep(state.orbit.periapsis, -3_200_000, -600_000)
        * (1 - THREE.MathUtils.smoothstep(state.altitude, 300_000, 1_500_000));
      const fullOrbit = 4 * EARTH_RADIUS * height / Math.max(1, Math.min(height - 284, width - (width < 1360 ? 556 : 772)));
      const mapHeight = fitTrajectoryView(anchor, this.displayedPrediction, width, height,
        Math.max(minimum, fullOrbit * circularizing), true).height;
      // 交会标志不参与缩放。只平滑镜头，预测点始终来自本帧状态。
      if (previous && previous.altitude > 0 && state.altitude > 0 && state.elapsed - previous.elapsed < 7) {
        const factor = Math.exp(2.2 * delta);
        const next = THREE.MathUtils.clamp(mapHeight, this.viewHeight / factor, this.viewHeight * factor);
        // 入轨前地表交点快速分开，必要时提前拉远，保持整个弧段可见。
        this.viewHeight = Math.max(minimum, next);
      } else {
        this.viewHeight = mapHeight;
      }
      this.cameraCenter.set(anchor.x, anchor.y);
      this.rocket.visible = false;
      const arrowScale = mapArrowScale(this.viewHeight);
      this.mapArrow.scale.setScalar(arrowScale);
      this.mapArrow.position.set(anchor.x, anchor.y, 2.5);
      this.mapArrow.rotation.z = state.angle - Math.PI / 2;
      this.mapArrow.visible = true;
    } else {
      // 火箭视角只看离地距离。弹道、油门、姿态和分级均不能改变局部比例。
      const lunar = moonHeight < state.altitude;
      const h = Math.max(0, Math.min(state.altitude, moonHeight));
      this.viewHeight = (580 + 2.8 * h + 21_000 * -Math.expm1(-h / 8_000)) * MAP_SCALE;
      const center = rocketVisualCenterY(state.currentStage);
      const half = center - stageBottomY(state.currentStage);
      const scale = 56 * this.viewHeight / (height * half);
      const padUnit = 56 * 580 * MAP_SCALE / (height * rocketVisualCenterY(0));
      this.launchSite.scale.set(padUnit, padUnit, 0.03);
      const ax = Math.cos(state.angle), ay = Math.sin(state.angle);
      const normal = new THREE.Vector2(x - (lunar ? moonVisual.x : 0), y - (lunar ? moonVisual.y : 0)).normalize();
      const outward = ax * normal.x + ay * normal.y;
      const lift = half * scale * (1 - THREE.MathUtils.smoothstep(h, 0, 300));
      if (outward > 0) {
        const clearance = h * MAP_SCALE / outward + lift - half * scale;
        this.flame.scale.y = Math.min(this.flame.scale.y, Math.max(0, clearance) / (2 * FLAME_HALF_HEIGHT * scale));
      }
      this.flame.position.y = flameMountY(STAGE_HEIGHTS, state.currentStage, this.flame.scale.y);
      // 离架和着陆时一起移动相机与箭体，始终将可见箭身的几何中心放在屏幕正中。
      this.cameraCenter.set(x + ax * lift, y + ay * lift);
      this.rocket.position.set(this.cameraCenter.x - ax * center * scale, this.cameraCenter.y - ay * center * scale, 2.1);
      this.rocket.rotation.z = state.angle - Math.PI / 2;
      this.rocket.scale.set(scale, scale, THREE.MathUtils.clamp(scale, 0.02, 12));
      if (preview) this.cameraCenter.x -= 0.2 * this.viewHeight * aspect;
      this.rocket.visible = true;
      this.mapArrow.visible = false;
    }
    this.updateCameraBounds();
    this.renderer.render(this.scene, this.camera);
  }

  resize = (): void => {
    const canvas = this.renderer.domElement;
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    this.renderer.setSize(width, height, false);
    this.updateCameraBounds();
  };

  toggleMapMode(): void {
    this.mapMode = !this.mapMode;
    this.renderedState = undefined;
    this.trailPoints.length = 0;
    this.trailGeometry.setDrawRange(0, 0);
  }

  toggleBurnPreview(): void {
    this.burnPreview = !this.burnPreview;
    this.renderedState = undefined;
  }

  private labelVisible(x: number, y: number): boolean {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    const side = width < 1360 ? 278 : 386;
    return x >= side - 1 && x <= width - side + 1 && y >= 134 && y <= height - 56;
  }

  get extensionMarker() {
    if (!this.mapMode || !this.extension) return;
    const { tip, direction } = this.extension;
    const canvas = this.renderer.domElement;
    const scale = canvas.clientHeight / this.viewHeight;
    return {
      x: canvas.clientWidth / 2 + (tip.x - this.cameraCenter.x) * scale,
      y: canvas.clientHeight / 2 - (tip.y - this.cameraCenter.y) * scale,
      direction
    };
  }

  get encounterMarker(): Vector2 | undefined {
    if (!this.encounter.visible) return;
    const canvas = this.renderer.domElement;
    const scale = canvas.clientHeight / this.viewHeight;
    const x = canvas.clientWidth / 2 + (this.encounter.position.x - this.cameraCenter.x) * scale;
    const y = canvas.clientHeight / 2 - (this.encounter.position.y - this.cameraCenter.y - this.encounter.scale.x) * scale;
    if (this.labelVisible(x, y)) return { x, y };
  }

  mapMarker(key: "ap" | "pe"): (Vector2 & { labelOffset: number }) | undefined {
    const point = this.apsides[key];
    const state = this.renderedState;
    if (!point || !state) return;
    const canvas = this.renderer.domElement;
    const scale = canvas.clientHeight / this.viewHeight;
    const x = canvas.clientWidth / 2 + (point.x * MAP_SCALE - this.cameraCenter.x) * scale;
    const y = canvas.clientHeight / 2 - (point.y * MAP_SCALE - this.cameraCenter.y) * scale;
    if (!this.labelVisible(x, y)) return;
    // 锚点保留在真实拱点，仅移动文字，避免飞船经过时把箭身盖住。
    const dx = (point.x - state.position.x) * MAP_SCALE * scale;
    const dy = (state.position.y - point.y) * MAP_SCALE * scale;
    const half = this.mapMode ? 10 : (rocketVisualCenterY(state.currentStage) - stageBottomY(state.currentStage))
      * this.rocket.scale.x * scale;
    const overlap = Math.abs(dx) < 65 + half * Math.abs(Math.cos(state.angle))
      && Math.abs(dy + (y <= canvas.clientHeight / 2 ? -28 : 28)) < 18 + half * Math.abs(Math.sin(state.angle));
    const margin = canvas.clientWidth < 1360 ? 320 : 410;
    const shift = overlap ? Math.sign(dx || 1) * (74 + half * Math.abs(Math.cos(state.angle))) : 0;
    let labelX = x + shift;
    if (overlap && (labelX < margin || labelX > canvas.clientWidth - margin)) labelX = x - shift;
    return { x, y, labelOffset: THREE.MathUtils.clamp(labelX, margin, canvas.clientWidth - margin) - x };
  }

  resetFlightVisuals(): void {
    this.trailPoints.length = 0;
    writeTrailBuffer(this.trailPoints, this.trailGeometry);
    this.displayedPrediction.length = 0;
    this.renderedState = undefined;
    this.forecast = this.extension = undefined;
    this.lastStage = 0;
    this.stageMeshes.forEach((stage) => { stage.visible = true; });
    this.mapArrow.visible = false;
  }

  private updateCameraBounds(): void {
    const aspect = this.renderer.domElement.clientWidth / Math.max(1, this.renderer.domElement.clientHeight);
    const halfHeight = this.viewHeight / 2;
    this.camera.left = -halfHeight * aspect;
    this.camera.right = halfHeight * aspect;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.position.x = this.cameraCenter.x;
    this.camera.position.y = this.cameraCenter.y;
    this.camera.updateProjectionMatrix();
  }

  /** 仅在本机逐帧验收时读取渲染结果，正常绘制不扫描轨迹。 */
  inspectFrame(state: FlightState) {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    let centerError = 0, lengthError = 0, mapExtent = 0;
    if (this.mapMode) {
      for (const point of this.displayedPrediction) {
        mapExtent = Math.max(mapExtent, Math.abs(point.x - this.camera.position.x) / this.camera.right,
          Math.abs(point.y - this.camera.position.y) / this.camera.top);
      }
    } else {
      const project = (y: number) => this.rocket.localToWorld(new THREE.Vector3(0, y, 0)).project(this.camera);
      const center = project(rocketVisualCenterY(state.currentStage));
      const nose = project(2 * rocketVisualCenterY(0));
      const nozzle = project(stageBottomY(state.currentStage));
      centerError = Math.hypot(center.x * width, center.y * height) / 2;
      lengthError = Math.abs(Math.hypot((nose.x - nozzle.x) * width, (nose.y - nozzle.y) * height) / 2 - 112);
    }
    const { render, memory } = this.renderer.info;
    return {
      frame: render.frame, geometries: memory.geometries,
      loss: this.renderer.getContext().isContextLost() || render.triangles === 0,
      stale: state !== this.renderedState,
      missing: state.altitude > 0 && !state.landed && (!this.prediction.visible || !this.prediction.geometry.instanceCount),
      centerError, lengthError, mapExtent
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const resources = new Set<{ dispose(): void }>();
    this.scene.traverse(object => {
      if (object instanceof THREE.DirectionalLight) resources.add(object.shadow);
      if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line) {
        resources.add(object.geometry);
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) resources.add(material);
      }
    });
    for (const resource of resources) resource.dispose();
    this.scene.clear();
    this.renderer.dispose();
  }
}
