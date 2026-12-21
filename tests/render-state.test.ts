import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { anchorPredictionLine, cameraFollowFactor, cameraRadialBlend, closeOrbitLoop, flameMountY, flightViewHeight, generateStarPositions, launchCameraCenterY, launchSiteOpacity, lowAltitudeViewHeight, mapArrowScale, mapViewHeightForPrediction, MOON_VISUAL_RADIUS, projectPredictionLine, projectRocketPosition, projectScenePoint, projectTrajectoryPoint, rocketDisplayScale, stageBottomY, stageVisibility, visualAltitude } from "../src/render/scene";
import { cameraFraming, fitTrajectoryView, mapApsides, OrbitLine, TrailGeometry, writeTrailBuffer } from "../src/render/scene";
import { buildLaunchSite } from "../src/render/launchSite";
import * as THREE from "three";
import { EARTH, MOON, moonPosition } from "../src/simulation/physics";
import { circularOrbitSpeed } from "../src/simulation/orbit";

test("默认镜头保留整圈轨道，地图在三个视口都为遥测和操作区留出空间", () => {
  const anchor = { x: 0, y: 210 };
  const circle = Array.from({ length: 721 }, (_, i) => ({
    x: 210 * Math.sin(i * Math.PI / 360), y: 210 * Math.cos(i * Math.PI / 360)
  }));
  for (const [width, height] of [[1024, 768], [1280, 720], [1440, 900]] as const) {
    for (const map of [false, true]) {
      const points = map ? [...circle, { x: -4_200, y: 440 }] : circle;
      const view = fitTrajectoryView(anchor, points, width, height, 290, map);
      if (map) expect(view.center).toEqual(anchor);
      for (const p of points) {
        const x = width / 2 + (p.x - view.center.x) * height / view.height;
        const y = height / 2 - (p.y - view.center.y) * height / view.height;
        expect(Math.min(x, width - x)).toBeGreaterThanOrEqual(width < 1360 ? 260 : 370);
        expect(y).toBeGreaterThan(100);
        expect(y).toBeLessThan(height - 30);
      }
    }
  }
});

test("回落段穿过飞船当前高度时保持投影斜率连续", () => {
  const start = { x: 0, y: EARTH.radius + 35_000 };
  const [peak, above, middle, below] = projectPredictionLine(
    [720_000, 1, 0, -1].map(h => ({ x: 0, y: start.y + h })), start, 35_000, 154
  );
  expect(peak!.y).toBeGreaterThan(above!.y);
  expect((above!.y - middle!.y) / (middle!.y - below!.y)).toBeCloseTo(1, 2);
});

test("火箭视角压缩长弹道时保持弧顶曲率，不能把后半段高度压平", () => {
  const start = { x: 0, y: EARTH.radius + 35_000 };
  const path = projectPredictionLine([start, { x: 0, y: start.y + 360_000 }, { x: 0, y: start.y + 720_000 }], start, 35_000, 154);
  const rise = path[2]!.y - path[0]!.y;
  expect((path[1]!.y - path[0]!.y) / rise).toBeCloseTo(0.5, 3);
});

test("低空长预测不能冲出屏幕，落点回到可见地表", () => {
  const start = { x: 0, y: EARTH.radius + 35_000 };
  const path = projectPredictionLine([start, { x: 135_000, y: EARTH.radius + 720_000 },
    { x: EARTH.radius * 0.28, y: EARTH.radius * 0.96 }], start, 35_000, 154);
  expect(path[1]!.y - path[0]!.y).toBeLessThan(154);
  expect(path.at(-1)!.length()).toBeCloseTo(63.71, 3);
});

test("山脊两端收进地球轮廓，升空后不出现悬空矩形边缘", () => {
  const site = new THREE.Group();
  buildLaunchSite(site, []);
  for (const ridge of site.children.slice(0, 3)) {
    const pos = (ridge as THREE.Mesh).geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getX(i)) >= 24) expect(Math.hypot(pos.getX(i), pos.getY(i) + 63.71)).toBeLessThan(63.71);
    }
  }
});

test("地图上公里比例处处相同，椭圆不会在月球附近弯折或压扁", () => {
  const moon = moonPosition(0);
  const map = (x: number, y: number) => projectScenePoint({ x, y }, 0, true);
  const near = map(0, EARTH.radius).distanceTo(map(0, EARTH.radius + 100_000));
  const far = map(moon.x + MOON.radius, moon.y).distanceTo(map(moon.x + MOON.radius + 100_000, moon.y));
  expect(near).toBeCloseTo(1, 8);
  expect(far).toBeCloseTo(near, 8);
});

test("远近地点只标注真实经过的拱点，不把撞地截断点当成近地点", () => {
  const r = EARTH.radius;
  const ap = { x: 0, y: r + 820_000 };
  const pe = { x: 0, y: -r - 170_000 };
  const path = [pe, { x: r + 400_000, y: 0 }, ap, { x: -r - 400_000, y: 0 }, pe];
  expect(mapApsides(path, { apoapsis: 820_000, periapsis: 170_000 })).toEqual({ ap, pe });
  expect(mapApsides([ap, { x: r, y: 0 }], { apoapsis: 820_000, periapsis: -20_000 }).pe).toBeUndefined();
});

test("恢复到早期级段时会重新显示尚未抛弃的火箭级", () => {
  expect(stageVisibility(3, 2)).toEqual([false, false, true]);
  expect(stageVisibility(3, 0)).toEqual([true, true, true]);
});

test("视觉高度从发射到轨道始终单调增长", () => {
  expect(visualAltitude(30)).toBeGreaterThan(2);
  expect(visualAltitude(35_000)).toBeGreaterThan(visualAltitude(300));
  expect(visualAltitude(150_000)).toBeGreaterThan(visualAltitude(35_000));
  expect(visualAltitude(35_000)).toBeGreaterThan(65);
  expect(visualAltitude(35_000) - visualAltitude(16_000)).toBeGreaterThan(18);
  expect(flightViewHeight(35_000, 500)).toBeGreaterThan(80);
  expect(flightViewHeight(35_000, 500)).toBeLessThan(110);
  expect(flightViewHeight(150_000, 7_800)).toBeCloseTo(180, 0);
  expect(rocketDisplayScale(150_000)).toBeGreaterThan(3);
});

test("视觉高度在 200 km 以上仍严格单调并把月球轨道压入视野", () => {
  // 200 km 分段边界处连续且单调
  expect(visualAltitude(200_001)).toBeGreaterThan(visualAltitude(199_999));
  expect(visualAltitude(200_001) - visualAltitude(199_999)).toBeLessThan(0.01);
  const moonAltitude = MOON.orbitRadius - EARTH.radius;
  expect(visualAltitude(moonAltitude)).toBeGreaterThan(visualAltitude(1_000_000));
  expect(visualAltitude(moonAltitude)).toBeGreaterThan(600);
  expect(visualAltitude(moonAltitude)).toBeLessThan(700);
});

test("镜头在离架初段锁定发射台，随后再平滑跟随", () => {
  expect(cameraFollowFactor(0)).toBe(0);
  expect(cameraFollowFactor(300)).toBe(0);
  expect(cameraFollowFactor(6_000)).toBe(0);
  expect(cameraFollowFactor(8_000)).toBeGreaterThan(0);
  expect(cameraFollowFactor(12_000)).toBe(1);
  expect(cameraRadialBlend(35_000)).toBeCloseTo(0.62, 5);
  expect(cameraRadialBlend(150_000)).toBeCloseTo(0.55, 5);
});

test("低空位移放大时同步扩大视野以保持整枚火箭可见", () => {
  expect(lowAltitudeViewHeight(0)).toBe(18);
  expect(lowAltitudeViewHeight(300)).toBeGreaterThan(30);
  expect(lowAltitudeViewHeight(8_000)).toBeGreaterThan(70);
  expect(launchCameraCenterY()).toBeGreaterThan(67.7);
});

test("离开发射场后塔架会平滑淡出", () => {
  expect(launchSiteOpacity(0)).toBe(1);
  expect(launchSiteOpacity(8_000)).toBeGreaterThan(0);
  expect(launchSiteOpacity(8_000)).toBeLessThan(1);
  expect(launchSiteOpacity(15_000)).toBe(0);
});

test("分级后火焰移动到当前级段喷口", () => {
  const heights = [2.6, 2.1, 1.65];

  expect(flameMountY(heights, 0)).toBeCloseTo(-1.2, 5);
  expect(flameMountY(heights, 1)).toBeCloseTo(1.47, 5);
  expect(flameMountY(heights, 2)).toBeCloseTo(3.64, 5);
});

test("实际镜头保留地表参照，离架、转弯和末端进近都能看清箭体", () => {
  const frameAt = (altitude: number) => {
    const { height, radialOffset } = cameraFraming(altitude, altitude > 120_000 ? 7_800 : 1_000, Infinity);
    const rocketY = 0.5 - radialOffset / height;
    const horizonY = rocketY + visualAltitude(altitude) / height;
    return { rocketY, horizonY, height };
  };
  const pad = frameAt(0);
  const low = frameAt(3_000);
  const mid = frameAt(16_000);
  const high = frameAt(35_000);
  expect(pad.rocketY - low.rocketY).toBeGreaterThan(0.18);
  expect(mid.rocketY - high.rocketY).toBeGreaterThan(0.08);
  for (const frame of [pad, low, mid, high, frameAt(144_000)]) {
    expect(frame.horizonY).toBeLessThan(0.96);
    expect(frame.rocketY - 7.8 / frame.height).toBeGreaterThan(0.15);
  }
  expect(cameraFraming(12e6, 4_460, 0).height).toBeLessThan(42);
});

test("各级尾焰缩放时顶端始终贴合喷口", () => {
  for (const stage of [0, 1, 2]) {
    for (const scale of [0.35, 0.85, 1.18]) {
      expect(flameMountY([2.6, 2.1, 1.65], stage, scale) + 1.2 * scale).toBeCloseTo(stageBottomY(stage), 6);
    }
  }
});

test("动态轨迹离开发射台后可见范围随缓冲刷新", () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  geometry.computeBoundingSphere();
  const next = new THREE.Vector3(100, 180, 0);
  writeTrailBuffer([next, new THREE.Vector3(120, 160, 0)], geometry);
  expect(geometry.boundingSphere?.containsPoint(next)).toBe(true);
});

test("全局地图箭头保持克制的小尺寸并随视野线性缩放", () => {
  expect(mapArrowScale(100)).toBeLessThanOrEqual(0.7);
  expect(mapArrowScale(100)).toBeGreaterThan(0.3);
  expect(mapArrowScale(200)).toBeCloseTo(mapArrowScale(100) * 2, 5);
});

test("重进飞行时星空位置可复现，港口静态建筑合批绘制", () => {
  const stars = generateStarPositions();
  const site = new THREE.Group();
  buildLaunchSite(site, []);
  expect.soft(site.children.length).toBeLessThanOrEqual(8);
  expect.soft(generateStarPositions().every((v, i) => v === stars[i])).toBe(true);
});

test("星空覆盖深空视野且密度足够", () => {
  const positions = generateStarPositions();
  const radii: number[] = [];
  for (let index = 0; index < positions.length; index += 3) {
    radii.push(Math.hypot(positions[index]!, positions[index + 1]!));
  }

  // 全局地图视野上限约 2600 场景单位，星群必须覆盖到边缘
  expect(radii.length).toBeGreaterThanOrEqual(2_000);
  expect(Math.max(...radii)).toBeGreaterThan(2_400);
  expect(radii.filter((radius) => radius > 240).length).toBeGreaterThanOrEqual(1_200);
});

test("深空中火箭显示比例回落，月球比火箭更大", () => {
  const moonAltitude = MOON.orbitRadius - EARTH.radius;

  // 宽轨道段保持原有放大倍率
  expect(rocketDisplayScale(150_000)).toBeCloseTo(3.5, 1);
  // 深空逐步回落，避免火箭看起来比月球还大
  expect(rocketDisplayScale(moonAltitude)).toBeLessThan(2);
  // 火箭全高约 7.4 场景单位，缩放后应明显小于月球视觉半径
  expect(7.4 * rocketDisplayScale(moonAltitude)).toBeLessThan(MOON_VISUAL_RADIUS);
});

test("轨道线加粗后仍复用固定缓冲，切换短弧时没有上一圈残影", () => {
  const line = new OrbitLine(0xffffff, 1);
  expect(line.material.linewidth).toBeGreaterThan(1);
  const buffer = line.geometry.getAttribute("instanceEnd");
  const points = [new THREE.Vector3(1, 3, 0), new THREE.Vector3(2, 4, 0), new THREE.Vector3(5, 8, 0)];
  line.updatePath(points);
  expect(line.geometry.instanceCount).toBe(2);
  expect(buffer.getX(1)).toBe(5);
  line.updatePath(points.slice(0, 2));
  expect(line.geometry.getAttribute("instanceEnd")).toBe(buffer);
  expect(line.geometry.instanceCount).toBe(1);
  expect(buffer.getY(0)).toBe(4);
  expect(line.geometry.boundingSphere?.containsPoint(points[0]!)).toBe(true);
  line.geometry.dispose();
  line.material.dispose();
});

test("航迹写入固定缓冲区而不改变缓冲容量", () => {
  const geometry = new THREE.BufferGeometry();
  const attribute = new THREE.Float32BufferAttribute(new Float32Array(9), 3);
  geometry.setAttribute("position", attribute);

  writeTrailBuffer([new THREE.Vector3(1, 2, 3), new THREE.Vector3(4, 5, 6)], geometry);

  expect(geometry.getAttribute("position").count).toBe(3);
  expect(geometry.drawRange.count).toBe(2);
  expect(attribute.getX(1)).toBe(4);
});

test("全局视图保留预测点的高度差而不会压成同一半径", async () => {
  const rendering = await import("../src/render/scene");
  expect("projectTrajectoryPoint" in rendering).toBe(true);
  if (!("projectTrajectoryPoint" in rendering)) return;
  const project = rendering.projectTrajectoryPoint as (point: { x: number; y: number }) => THREE.Vector3;
  const low = project({ x: 0, y: 6_401_000 });
  const high = project({ x: 0, y: 6_521_000 });

  expect(high.length()).toBeGreaterThan(low.length());
});

test("预测线降采样后仍保留完整轨迹的起点和终点", async () => {
  const rendering = await import("../src/render/scene");
  expect("sampleTrajectoryPoints" in rendering).toBe(true);
  if (!("sampleTrajectoryPoints" in rendering)) return;
  const sample = rendering.sampleTrajectoryPoints as <T>(points: T[], capacity: number) => T[];
  const points = Array.from({ length: 2_001 }, (_, index) => index);
  const sampled = sample(points, 1_040);

  expect(sampled).toHaveLength(1_040);
  expect(sampled[0]).toBe(0);
  expect(sampled.at(-1)).toBe(2_000);
});

test("低空地图放大到能看清公里级抛物弧，不能被地球半径限定为一两个像素", () => {
  const anchor = { x: 0, y: 63.77194 };
  const points = [{ x: -0.04, y: 63.71 }, { x: 0.054, y: 63.80884 }, { x: 0.155, y: 63.71 }];
  const height = mapViewHeightForPrediction(anchor, points, 16 / 9);
  expect(height).toBeLessThan(0.42);
  expect(height).toBeGreaterThan(0.17);
});

test("全局镜头以火箭锚点为中心并容纳整条预测线", () => {
  const anchor = { x: 0, y: 70 };
  const compact = mapViewHeightForPrediction(anchor, [{ x: 0, y: 80 }], 16 / 9);
  const wide = mapViewHeightForPrediction(anchor, [{ x: 0, y: 470 }], 16 / 9);

  expect(wide).toBeGreaterThanOrEqual(2 * 400);
  expect(wide).toBeGreaterThan(compact);
  // 水平方向按宽高比修正，宽屏下同样偏移需要的视野更小
  const horizontal = mapViewHeightForPrediction(anchor, [{ x: 400, y: 70 }], 16 / 9);
  expect(horizontal).toBeLessThan(wide);
  // 超远预测点被上限钳制，避免视野无限拉远
  expect(mapViewHeightForPrediction(anchor, [{ x: 0, y: 100_000 }], 16 / 9)).toBeLessThanOrEqual(2_600);
});

test("预测线整体平移后首点落在锚点且保持形状", () => {
  const anchor = new THREE.Vector3(5, 70, 0);
  const anchored = anchorPredictionLine(
    [new THREE.Vector3(0, 64, 0), new THREE.Vector3(3, 68, 0), new THREE.Vector3(9, 75, 0)],
    anchor
  );

  expect(anchored).toHaveLength(3);
  expect(anchored[0]!.x).toBeCloseTo(5, 10);
  expect(anchored[0]!.y).toBeCloseTo(70, 10);
  // 相邻点间距不变，无折角
  expect(anchored[1]!.x - anchored[0]!.x).toBeCloseTo(3, 10);
  expect(anchored[1]!.y - anchored[0]!.y).toBeCloseTo(4, 10);
  expect(anchored[2]!.x - anchored[1]!.x).toBeCloseTo(6, 10);
  expect(anchorPredictionLine([], anchor)).toEqual([]);
});

test("预测线不再与旧帧做时域混合，避免波浪绳收敛", () => {
  const source = readFileSync(new URL("../src/render/scene.ts", import.meta.url), "utf8");

  expect(source).not.toContain("previousPrediction");
  expect(source).not.toContain("smoothedHorizon");
  expect(source).not.toContain("smoothedDt");
});

test("已点火但零油门的稳定轨道预测窗口覆盖完整一圈", async () => {
  const rendering = await import("../src/render/scene");
  expect("predictionTiming" in rendering).toBe(true);
  if (!("predictionTiming" in rendering)) return;
  const timing = rendering.predictionTiming as (state: {
    position: { x: number; y: number };
    velocity: { x: number; y: number };
    altitude: number;
    ignited: boolean;
    throttle: number;
  }) => { horizon: number; dt: number };
  const radius = EARTH.radius + 150_000;

  const result = timing({
    position: { x: 0, y: radius },
    velocity: { x: circularOrbitSpeed(radius), y: 0 },
    altitude: 150_000,
    ignited: true,
    throttle: 0
  });

  expect(result.horizon).toBeGreaterThan(5_000);
  expect(result.horizon / result.dt).toBeCloseTo(600, 0);
});

test("闭合轨道预测的小首尾缺口被渐进分摊至精确闭合", () => {
  const radius = EARTH.radius + 150_000;
  const count = 61;
  const drift = { x: 20_000, y: -12_000 };
  const points = Array.from({ length: count }, (_, index) => {
    const theta = (index / (count - 1)) * 2 * Math.PI;
    const fraction = index / (count - 1);
    return {
      x: Math.cos(theta) * radius - drift.x * fraction,
      y: Math.sin(theta) * radius - drift.y * fraction
    };
  });

  const closed = closeOrbitLoop(points);

  // 首点不变，末点精确回到首点
  expect(closed[0]).toEqual(points[0]);
  expect(closed.at(-1)!.x).toBeCloseTo(closed[0]!.x, 6);
  expect(closed.at(-1)!.y).toBeCloseTo(closed[0]!.y, 6);
  // 每点修正量不超过原始缺口
  const gap = Math.hypot(drift.x, drift.y);
  closed.forEach((point, index) => {
    const original = points[index]!;
    expect(Math.hypot(point.x - original.x, point.y - original.y)).toBeLessThanOrEqual(gap + 1e-6);
  });
});

test("非闭合弹道不会被强行闭环", () => {
  const radius = EARTH.radius + 150_000;
  // 半圈弧段：首尾相距约两倍半径，远超阀值
  const points = Array.from({ length: 32 }, (_, index) => {
    const theta = (index / 31) * Math.PI;
    return { x: Math.cos(theta) * radius, y: Math.sin(theta) * radius };
  });

  expect(closeOrbitLoop(points)).toEqual(points);
});

test("月面着陆时火箭渲染位置贴合月球视觉表面", () => {
  const time = 1_000;
  const moon = moonPosition(time);
  const dir = { x: 0.6, y: 0.8 };
  // 火箭立于月面一点
  const pos = { x: moon.x + dir.x * MOON.radius, y: moon.y + dir.y * MOON.radius };
  const altitude = Math.hypot(pos.x, pos.y) - EARTH.radius;
  const projected = projectRocketPosition(pos, altitude, time);
  const moonVisual = projectTrajectoryPoint(moon);
  const gap = Math.hypot(projected.x - moonVisual.x, projected.y - moonVisual.y) - MOON_VISUAL_RADIUS;
  expect(Math.abs(gap)).toBeLessThan(0.01);

  // 月面高度增大时视觉距离单调增大
  const above = projectRocketPosition(
    { x: moon.x + dir.x * (MOON.radius + 100_000), y: moon.y + dir.y * (MOON.radius + 100_000) },
    altitude, time
  );
  expect(Math.hypot(above.x - moonVisual.x, above.y - moonVisual.y)).toBeGreaterThan(MOON_VISUAL_RADIUS + 1);

  // 远离月球 SOI 时退回地心口径投影
  const farPos = { x: EARTH.radius + 200_000, y: 0 };
  const far = projectRocketPosition(farPos, 200_000, time);
  expect(Math.hypot(far.x, far.y)).toBeCloseTo(63.71 + visualAltitude(200_000), 5);
});

test("预测轨迹点在月球附近与火箭共用月心锚定投影", () => {
  const time = 1_000;
  const moon = moonPosition(time);
  const dir = { x: 0.6, y: 0.8 };
  // 触月截断点：物理上位于月面，投影必须落在月球视觉球面上
  const impact = { x: moon.x + dir.x * MOON.radius, y: moon.y + dir.y * MOON.radius };
  const scenePoint = projectScenePoint(impact, time);
  const moonVisual = projectTrajectoryPoint(moon);
  const surfaceGap = Math.hypot(scenePoint.x - moonVisual.x, scenePoint.y - moonVisual.y) - MOON_VISUAL_RADIUS;
  expect(Math.abs(surfaceGap)).toBeLessThan(0.01);

  // 远离月球 SOI 时退回地心口径，与旧映射一致
  const farPoint = { x: EARTH.radius + 300_000, y: 0 };
  const farScene = projectScenePoint(farPoint, time);
  const farLegacy = projectTrajectoryPoint(farPoint);
  expect(Math.hypot(farScene.x - farLegacy.x, farScene.y - farLegacy.y)).toBeLessThan(1e-6);

  // 高空 world-space 预测线同样使用月心锚定映射：末点为触月点时贴合视觉球面
  const rocketPos = { x: moon.x + dir.x * (MOON.radius + 50_000), y: moon.y + dir.y * (MOON.radius + 50_000) };
  const altitude = Math.hypot(rocketPos.x, rocketPos.y) - EARTH.radius;
  const visual = projectPredictionLine([rocketPos, impact], rocketPos, altitude, 100, time);
  const last = visual.at(-1)!;
  const lineGap = Math.hypot(last.x - moonVisual.x, last.y - moonVisual.y) - MOON_VISUAL_RADIUS;
  expect(Math.abs(lineGap)).toBeLessThan(0.01);

  // 首点与火箭投影重合：锚定平移不再把错位扩散到整条线
  const first = visual[0]!;
  const rocketProjected = projectRocketPosition(rocketPos, altitude, time);
  expect(Math.hypot(first.x - rocketProjected.x, first.y - rocketProjected.y)).toBeLessThan(0.01);
});

test("级段底部偏移使着陆时可见箭体不悬空", () => {
  expect(stageBottomY(0)).toBe(0);
  expect(stageBottomY(2)).toBeCloseTo(2.6 + 0.07 + 2.1 + 0.07, 5);
});

test("轨迹重绘复用投影点，短弧和超长轨迹交替时不泄漏旧顶点", () => {
  const line = new OrbitLine(0xffffff, 1);
  const arc = Array.from({ length: 3000 }, (_, i) => ({ x: i * 1e5, y: 2e5 }));
  const first = line.project(arc);
  const start = first[0]!;
  const end = first.at(-1)!;
  expect(first).toHaveLength(1040);
  expect(end.x).toBeCloseTo(2999);
  const short = line.project(arc.slice(20, 22));
  expect(short).toHaveLength(2);
  expect(short[0]).toBe(start);
  expect(short[0]!.x).toBeCloseTo(20);
  expect(line.geometry.instanceCount).toBe(1);
  expect(line.project([])).toHaveLength(0);
  expect(line.visible).toBe(false);
  expect(line.geometry.instanceCount).toBe(0);
  const next = line.project(arc);
  expect(next.at(-1)).toBe(end);
  expect(line.geometry.instanceCount).toBe(1039);
  line.geometry.dispose();
  line.material.dispose();
});


test("连续飞行二十万次采样，环形航迹仅更新一个点，回绕后严格保留最后 520 个位置", () => {
  const trail = new TrailGeometry();
  const points = trail.getAttribute("position") as THREE.BufferAttribute;
  const order = trail.getIndex()!;
  const storage = points.array;
  expect(points.count).toBe(520);
  for (let i = 0; i < 200_000; i++) {
    trail.append(i, -i, 0.1);
    if (i % 2000 === 0) expect(points.updateRanges).toEqual([{ start: (i % 520) * 3, count: 3 }]);
    points.clearUpdateRanges();
  }
  expect(points.array).toBe(storage);
  expect(trail.getIndex()).toBe(order);
  expect(trail.drawRange.count).toBe(520);
  for (let i = 0; i < 520; i++) {
    const slot = order.getX(trail.drawRange.start + i);
    expect(points.getX(slot)).toBe(200_000 - 520 + i);
    expect(points.getY(slot)).toBe(-points.getX(slot));
  }
  trail.append(199999.01, -199999, 0.1);
  expect(points.updateRanges).toHaveLength(0);
  trail.reset();
  expect(trail.drawRange.count).toBe(0);
  trail.append(199999.01, -199999, 0.1);
  expect(trail.drawRange).toEqual({ start: 0, count: 1 });
  for (let i = 0; i < 10_000; i++) trail.append(i, 0, 0);
  expect(points.updateRanges).toEqual([{ start: 0, count: 520 * 3 }]);
  trail.dispose();
});

test("预报从长轨道切到短弧只请求上传有效线段，隐藏后没有残留的上传请求", () => {
  const line = new OrbitLine(0xffffff, 1);
  line.project(Array.from({ length: 900 }, (_, x) => ({ x, y: 0 })));
  const buffer = (line.geometry.getAttribute("instanceStart") as THREE.InterleavedBufferAttribute).data;
  line.project([{ x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 }]);
  expect(buffer.updateRanges).toEqual([{ start: 0, count: 12 }]);
  const version = buffer.version;
  line.project([]);
  expect(buffer.version).toBe(version);
  expect(buffer.updateRanges).toEqual([]);
  line.geometry.dispose();
  line.material.dispose();
});
