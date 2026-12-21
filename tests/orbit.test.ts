import { expect, test } from "vitest";
import { circularOrbitSpeed, orbitalElements, predictBallisticTrajectory, predictPoweredTrajectory, predictCoast, mapOrbit } from "../src/simulation/orbit";
import { EARTH, MOON, MOON_SOI_RADIUS, distanceToMoonSurface, moonPosition } from "../src/simulation/physics";

test("亚轨道地图按当前速度补足飞船两侧弧线，上升和下降时都精确连到地表", () => {
  const position = { x: 0, y: EARTH.radius + 6194 };
  for (const vertical of [268, -268]) {
    const velocity = { x: 197, y: vertical };
    const orbit = orbitalElements({ position, velocity });
    const { points, behind } = mapOrbit({ position, velocity, orbit, elapsed: 0 });
    expect(behind[0]).toEqual(position);
    expect(points[0]).toEqual(position);
    expect(behind.at(-1)!.x).toBeLessThan(0);
    expect(points.at(-1)!.x).toBeGreaterThan(0);
    for (const arc of [behind, points]) {
      expect(arc.length).toBeGreaterThan(30);
      expect(Math.hypot(arc.at(-1)!.x, arc.at(-1)!.y)).toBeCloseTo(EARTH.radius, 3);
    }
    const heights = [...points, ...behind].map(p => Math.hypot(p.x, p.y) - EARTH.radius);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(-0.001);
    expect(Math.max(...heights)).toBeCloseTo(orbit.apoapsis, 3);
  }
});

test("垂直起飞保留完整径向弧，入轨后只画一圈", () => {
  const position = { x: 0, y: EARTH.radius + 140_000 };
  for (const velocity of [{ x: 0, y: 500 }, { x: circularOrbitSpeed(position.y), y: 0 }]) {
    const orbit = orbitalElements({ position, velocity });
    const { points, behind } = mapOrbit({ position, velocity, elapsed: 0, orbit });
    if (orbit.stable) {
      expect(behind).toHaveLength(0);
      expect(points.at(-1)).toEqual(position);
    } else {
      expect(behind.at(-1)!.y).toBeCloseTo(EARTH.radius, 3);
      expect(points.at(-1)!.y).toBeCloseTo(EARTH.radius, 3);
      expect(Math.max(...points.map(p => p.y))).toBeCloseTo(EARTH.radius + orbit.apoapsis, 3);
    }
  }
});

test("地月转移途中保留飞船后方至近地点的弧线，不能在箭头处断掉", () => {
  const position = { x: 2_429_889.914, y: 6_055_389.237 };
  const velocity = { x: 9_075.59869, y: -3_292.0909 };
  const orbit = orbitalElements({ position, velocity });
  const { behind } = mapOrbit({ position, velocity, elapsed: 5_668.667, orbit });
  expect(behind[0]).toEqual(position);
  expect(Math.hypot(behind.at(-1)!.x, behind.at(-1)!.y) - EARTH.radius).toBeCloseTo(orbit.periapsis, 2);
});

test("高弹道滑过远地点时后方整段保留，下降时仍连续延伸到地表或近地点", () => {
  const position = { x: -16_000_000, y: 0 };
  for (const vy of [1650, -4000]) {
    let previous: typeof position | undefined;
    for (const vx of [-0.1, 0, 0.1]) {
      const velocity = { x: vx, y: vy };
      const orbit = orbitalElements({ position, velocity });
      const { behind } = mapOrbit({ position, velocity, orbit, elapsed: 0 });
      expect(behind[0]).toEqual(position);
      const end = behind.at(-1)!;
      expect(Math.hypot(end.x, end.y)).toBeCloseTo(EARTH.radius + Math.max(0, orbit.periapsis), 2);
      if (previous) expect(Math.hypot(end.x - previous.x, end.y - previous.y)).toBeLessThan(1500);
      if (vx > 0) {
        const max = Math.max(...behind.map(p => Math.hypot(p.x, p.y)));
        expect(max - EARTH.radius).toBeCloseTo(orbit.apoapsis, 3);
      }
      previous = end;
    }
  }
});

test("以 34.98 km/s 掠过月球时连续积分，无参考系折角，接近独立计算的两百秒位置", () => {
  const position = { x: 7_484_902.909931, y: 18_545_733.446507 };
  const velocity = { x: 23_483.851679, y: 25_925.067219 };
  const orbit = orbitalElements({ position, velocity });
  const { points } = mapOrbit({ position, velocity, orbit, elapsed: 0 });
  const target = { x: 12_179_729.711669, y: 23_708_549.287593 };
  let best = Infinity;
  let turn = 0;
  let previous: number | undefined;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((target.x - a.x) * dx + (target.y - a.y) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(a.x + t * dx - target.x, a.y + t * dy - target.y));
    const angle = Math.atan2(dy, dx);
    if (previous !== undefined) turn = Math.max(turn, Math.abs(Math.sin(angle - previous)));
    previous = angle;
  }
  expect(best).toBeLessThan(15);
  expect(turn).toBeLessThan(0.002);
});

test("奔月地图统一到地心惯性系，换段前后切向连续且在未来月面终止", () => {
  const position = { x: 2_429_889.914, y: 6_055_389.237 };
  const velocity = { x: 9_075.59869, y: -3_292.0909 };
  const { points, encounterTime } = mapOrbit({ position, velocity, elapsed: 5_668.667, orbit: orbitalElements({ position, velocity }) });
  const directions = points.slice(1).map((p, i) => Math.atan2(p.y - points[i]!.y, p.x - points[i]!.x));
  const turns = directions.slice(1).map((d, i) => Math.abs(Math.sin(d - directions[i]!)));
  expect(Math.max(...turns)).toBeLessThan(0.05);
  expect(encounterTime).toBeCloseTo(10_162, 0);
  expect(distanceToMoonSurface(points.at(-1)!, encounterTime!)).toBeCloseTo(0, 1);
});

test("奔月关机后按抵达时的月球位置预报交会，不画出虚假的绕地闭环", () => {
  // 实飞关机后快照，月球在约 45 分钟的滑行中会移动超过一个影响球半径。
  const { points, encounterTime } = predictCoast(
    { x: 2_429_889.914, y: 6_055_389.237 }, { x: 9_075.59869, y: -3_292.0909 }, 5_668.667
  );
  expect(encounterTime).toBeGreaterThan(8_300);
  expect(encounterTime).toBeLessThan(8_500);
  const center = moonPosition(encounterTime!);
  const distance = points.map(p => Math.hypot(p.x - center.x, p.y - center.y));
  expect(Math.min(...distance.map(d => Math.abs(d - MOON_SOI_RADIUS)))).toBeLessThan(1);
  expect(distance.at(-1)).toBeCloseTo(MOON.radius, 1);
  expect(Math.min(...distance)).toBeGreaterThanOrEqual(MOON.radius - 0.1);
});

test("远离月球的大半径束缚轨道仍完整闭合", () => {
  const position = { x: 0, y: 40_000_000 };
  const velocity = { x: Math.sqrt(EARTH.mu * (2 / position.y - 1 / 55_000_000)), y: 0 };
  const orbit = orbitalElements({ position, velocity });
  const { points, behind } = mapOrbit({ position, velocity, orbit, elapsed: 0 });
  expect(behind).toHaveLength(0);
  expect(points.at(-1)).toEqual(position);
  expect(Math.max(...points.map(p => Math.hypot(p.x, p.y)))).toBeCloseTo(70_000_000, 3);
});

test("上升越过逃逸速度时保留地表起点，近抛物线的显示范围连续", () => {
  const position = { x: 0, y: EARTH.radius + 260_000 };
  const escape = Math.sqrt(2 * EARTH.mu / position.y);
  for (const vx of [0, 280, -1500]) {
    for (const offset of [-0.1, 0, 0.1]) {
      const velocity = { x: vx, y: Math.sqrt((escape + offset) ** 2 - vx ** 2) };
      const orbit = orbitalElements({ position, velocity });
      const { points, behind } = mapOrbit({ position, velocity, elapsed: 9900, orbit });
      const radii = points.map(p => Math.hypot(p.x, p.y));
      expect(Math.max(...radii)).toBeLessThanOrEqual(3 * MOON.orbitRadius + 1);
      expect(radii.at(-1)).toBeGreaterThan(MOON.orbitRadius);
      expect(behind[0]).toEqual(position);
      expect(Math.hypot(behind.at(-1)!.x, behind.at(-1)!.y)).toBeCloseTo(EARTH.radius, 2);
    }
  }
});

test("逃逸轨迹没有远地点，但仍保留双曲线的近地点", () => {
  const radius = EARTH.radius + 300_000;
  const elements = orbitalElements({ position: { x: 0, y: radius }, velocity: { x: 12_000, y: 0 } });
  expect(elements.apoapsis).toBe(Infinity);
  expect(elements.periapsis).toBeCloseTo(300_000, 2);
});

test("圆轨道的远近地点一致且偏心率接近零", () => {
  const radius = EARTH.radius + 150_000;
  const elements = orbitalElements({
    position: { x: 0, y: radius },
    velocity: { x: circularOrbitSpeed(radius), y: 0 }
  });

  expect(elements.apoapsis).toBeCloseTo(150_000, -1);
  expect(elements.periapsis).toBeCloseTo(150_000, -1);
  expect(elements.eccentricity).toBeLessThan(0.001);
  expect(elements.stable).toBe(true);
});

test("未来轨迹在圆轨道上保持近似恒定半径", () => {
  const radius = EARTH.radius + 150_000;
  const points = predictBallisticTrajectory(
    { x: 0, y: radius },
    { x: circularOrbitSpeed(radius), y: 0 },
    3_600,
    240
  );

  expect(points).toHaveLength(241);
  // SOI 之外无月球摄动，圆轨道一小时内只剩积分误差量级的漂移
  expect(Math.max(...points.map((point) => Math.abs(Math.hypot(point.x, point.y) - radius)))).toBeLessThan(60_000);
});

test("大椭圆预测一圈后接近闭合，能被闭环校正收口", () => {
  const rp = EARTH.radius + 300_000;
  const ra = EARTH.radius + 16_000_000;
  const a = (rp + ra) / 2;
  const vp = Math.sqrt(EARTH.mu * (2 / rp - 1 / a));
  const period = 2 * Math.PI * Math.sqrt(a ** 3 / EARTH.mu);
  const points = predictBallisticTrajectory({ x: 0, y: rp }, { x: vp, y: 0 }, period, 600, { x: 0, y: 0 }, 0);
  const first = points[0]!;
  const last = points.at(-1)!;
  const gap = Math.hypot(first.x - last.x, first.y - last.y);

  expect(points.length).toBe(601);
  // 缺口必须小于 closeOrbitLoop 的 5% 容差，椭圆才能在画面上收成闭环
  expect(gap).toBeLessThan(Math.hypot(first.x, first.y) * 0.05);
});

test("冻结月球快照下，撞月预测在画面月球表面截断", () => {
  const startTime = 777;
  const moon = moonPosition(startTime);
  const outward = { x: moon.x / MOON.orbitRadius, y: moon.y / MOON.orbitRadius };
  const start = { x: moon.x + outward.x * 5_000_000, y: moon.y + outward.y * 5_000_000 };
  const velocity = { x: -outward.x * 3_000, y: -outward.y * 3_000 };
  const points = predictBallisticTrajectory(start, velocity, 2_400, 2_400, { x: 0, y: 0 }, startTime);
  const last = points.at(-1)!;
  const lastGap = distanceToMoonSurface(last, startTime);

  // 提前停止：末点贴在冻结月球（即画面上的月球）表面上方，不穿入月体
  expect(points.length).toBeLessThan(2_401);
  expect(lastGap).toBeGreaterThanOrEqual(0);
  expect(lastGap).toBeLessThan(30_000);
});

test("会坠地的未来轨迹在地表处停止", () => {
  const points = predictBallisticTrajectory(
    { x: 0, y: EARTH.radius },
    { x: 0, y: 100 },
    120,
    120
  );

  expect(points.length).toBeGreaterThan(2);
  expect(points.length).toBeLessThan(121);
});

test("持续推力会让预测线沿推力方向继续上升", () => {
  const points = predictBallisticTrajectory(
    { x: 0, y: EARTH.radius },
    { x: 0, y: 100 },
    60,
    120,
    { x: 0, y: 12 }
  );

  expect(points).toHaveLength(121);
  expect(points.at(-1)?.y).toBeGreaterThan(EARTH.radius + 9_000);
});

test("推力预测中的初始角速度按姿态阻尼衰减而不会持续旋转", () => {
  const start = { x: 0, y: EARTH.radius };
  const still = { x: 0, y: 0 };
  const spun = predictPoweredTrajectory(start, still, 40, 400, 25, Math.PI / 2, 0.5);
  const straight = predictPoweredTrajectory(start, still, 40, 400, 25, Math.PI / 2, 0);
  const spunEnd = spun.at(-1)!;
  const straightEnd = straight.at(-1)!;
  const spunAlt = Math.hypot(spunEnd.x, spunEnd.y) - EARTH.radius;
  const straightAlt = Math.hypot(straightEnd.x, straightEnd.y) - EARTH.radius;

  // 若角速度不衰减，推力方向会持续旋转导致预测线打转坠地；
  // 阻尼后残余旋转有限，带角速度的预测仍应显著上升
  expect(spunAlt).toBeGreaterThan(straightAlt * 0.4);
});

test("落向月面的预测轨迹在月面处停止", () => {
  const moon = moonPosition(0);
  const factor = 1 - (MOON.radius + 50_000) / MOON.orbitRadius;
  const position = { x: moon.x * factor, y: moon.y * factor };
  // 相对冻结月球静止，月球引力主导下自由下落
  const points = predictBallisticTrajectory(position, { x: 0, y: 0 }, 900, 900);

  expect(points.length).toBeGreaterThan(2);
  expect(points.length).toBeLessThan(901);
  const last = points.at(-1)!;
  expect(distanceToMoonSurface(last, 0)).toBeLessThan(60_000);
});

test("起始时间决定月球相位，月球在对侧时同一轨迹不再撞月", () => {
  const moon = moonPosition(0);
  const factor = 1 - (MOON.radius + 50_000) / MOON.orbitRadius;
  const position = { x: moon.x * factor, y: moon.y * factor };
  const speed = MOON.angularSpeed * MOON.orbitRadius;
  const velocity = { x: -Math.sin(MOON.initialAngle) * speed, y: Math.cos(MOON.initialAngle) * speed };
  const halfPeriod = Math.PI / MOON.angularSpeed;

  const points = predictBallisticTrajectory(position, velocity, 900, 900, { x: 0, y: 0 }, halfPeriod);

  expect(points).toHaveLength(901);
});
