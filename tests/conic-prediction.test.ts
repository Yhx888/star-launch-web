import { describe, it, expect } from "vitest";
import { predictConicTrajectory } from "../src/simulation/orbit";
import { circularOrbitSpeed } from "../src/simulation/orbit";
import { EARTH, MOON, moonPosition, moonVelocity, distanceToMoonSurface, MOON_SOI_RADIUS } from "../src/simulation/physics";
import { FixedStepSimulator } from "../src/game/simulator";
import rocketConfig from "../src/data/rocket.json";
import { magnitude } from "../src/simulation/vector";

// 解析圆锥曲线预测：融合 KSP Trajectories 的 patch 架构、poliastro 的偏近点角采样
// 与 Orbiter 的椭圆/双曲线双分支设计
describe("解析圆锥曲线预测", () => {
  it("圆轨道解析预测整圈闭合且半径近似恒定", () => {
    const radius = EARTH.radius + 200_000;
    const speed = circularOrbitSpeed(radius);
    const points = predictConicTrajectory({ x: radius, y: 0 }, { x: 0, y: speed }, 0);

    expect(points.length).toBeGreaterThan(100);
    const first = points[0]!;
    const last = points.at(-1)!;
    // 解析采样整圈后精确回到起点（数值积分做不到的闭合精度）
    expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeLessThan(radius * 1e-6);
    for (const point of points) {
      expect(Math.abs(magnitude(point) - radius)).toBeLessThan(radius * 1e-6);
    }
  });

  it("大椭圆解析预测覆盖整圈并精确闭合", () => {
    // 近地点 200 km、远地点约 10000 km 的大椭圆
    const perigee = EARTH.radius + 200_000;
    const apogee = EARTH.radius + 10_000_000;
    const semiMajorAxis = (perigee + apogee) / 2;
    const speed = Math.sqrt(EARTH.mu * (2 / perigee - 1 / semiMajorAxis));
    const points = predictConicTrajectory({ x: perigee, y: 0 }, { x: 0, y: speed }, 0);

    const first = points[0]!;
    const last = points.at(-1)!;
    expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeLessThan(perigee * 1e-6);
    // 覆盖到远地点：最大采样半径接近理论远地点
    const maxRadius = Math.max(...points.map(magnitude));
    expect(maxRadius).toBeGreaterThan(apogee * 0.999);
    expect(maxRadius).toBeLessThan(apogee * 1.001);
  });

  it("亚轨道椭圆在地表截断且无地下点", () => {
    // 100 km 高度水平 1500 m/s：近地点深入地球内部，预测应停在地表
    const start = { x: 0, y: EARTH.radius + 100_000 };
    const points = predictConicTrajectory(start, { x: 1_500, y: 0 }, 0);

    expect(points.length).toBeGreaterThan(8);
    for (const point of points) {
      expect(magnitude(point)).toBeGreaterThanOrEqual(EARTH.radius - 1);
    }
    // 末点精确落在地表（解析求交，不是穿透后截停）
    const last = points.at(-1)!;
    expect(Math.abs(magnitude(last) - EARTH.radius)).toBeLessThan(1_000);
  });

  it("逃逸双曲线向外单调延伸且不闭合", () => {
    const radius = EARTH.radius + 300_000;
    const escape = Math.sqrt(2 * EARTH.mu / radius);
    const points = predictConicTrajectory({ x: radius, y: 0 }, { x: 0, y: escape * 1.2 }, 0);

    expect(points.length).toBeGreaterThan(50);
    // 从近地点出发的双曲线：半径单调增加
    for (let index = 1; index < points.length; index += 1) {
      expect(magnitude(points[index]!)).toBeGreaterThanOrEqual(magnitude(points[index - 1]!) - 1);
    }
    // 延伸出足够远（超过月球轨道半径量级）而不是原地打转
    expect(magnitude(points.at(-1)!)).toBeGreaterThan(MOON.orbitRadius);
  });

  it("瞄准冻结月球的转移按相对速度改判为掠月，全程不穿月面", () => {
    // 远地点落在冻结月球中心的霍曼式转移：月心段按相对月球速度（约 9 km/s 反向交会）
    // 应判为强双曲掠月而不是撞月，且画出的相对轨迹绝不穿入月体
    const moonCenter = moonPosition(0);
    const moonDirection = { x: moonCenter.x / MOON.orbitRadius, y: moonCenter.y / MOON.orbitRadius };
    const startRadius = 7_000_000;
    const start = { x: -moonDirection.x * startRadius, y: -moonDirection.y * startRadius };
    const semiMajorAxis = (startRadius + MOON.orbitRadius) / 2;
    const speed = Math.sqrt(EARTH.mu * (2 / startRadius - 1 / semiMajorAxis));
    // 垂直于位置矢量的顺行速度
    const velocity = { x: -moonDirection.y * speed, y: moonDirection.x * speed };
    const points = predictConicTrajectory(start, velocity, 0);

    // 确实进入影响球
    const minMoonDist = Math.min(...points.map((p) => Math.hypot(p.x - moonCenter.x, p.y - moonCenter.y)));
    expect(minMoonDist).toBeLessThan(MOON_SOI_RADIUS);
    for (const point of points) {
      expect(distanceToMoonSurface(point, 0)).toBeGreaterThanOrEqual(-1);
    }
  });

  it("影响球内径向坠月轨道回退数值积分且不穿月", () => {
    const moonCenter = moonPosition(0);
    // 影响球内朝月球坠落：相对月心角动量为零，圆锥曲线退化为直线，走数值回退
    const offset = MOON_SOI_RADIUS * 0.5;
    const start = { x: moonCenter.x - offset, y: moonCenter.y };
    const points = predictConicTrajectory(start, { x: 500, y: 0 }, 0);

    expect(points.length).toBeGreaterThan(1);
    for (const point of points) {
      expect(distanceToMoonSurface(point, 0)).toBeGreaterThanOrEqual(-1);
    }
  });

  it("途中穿越月球影响球的椭圆预测包含月球偏折，不再闭合成纯二体椭圆", () => {
    const moonCenter = moonPosition(0);
    const moonDir = { x: moonCenter.x / MOON.orbitRadius, y: moonCenter.y / MOON.orbitRadius };
    // 近地点 13000 km（背月侧）、远地点 16000 km（朝月侧）：
    // 远地点距冻结月心 4000 km，深入影响球（约 6000 km）但不撞月
    const perigee = 1.3e7;
    const apogee = 1.6e7;
    const semiMajorAxis = (perigee + apogee) / 2;
    const speed = Math.sqrt(EARTH.mu * (2 / perigee - 1 / semiMajorAxis));
    const start = { x: -moonDir.x * perigee, y: -moonDir.y * perigee };
    const velocity = { x: -moonDir.y * speed, y: moonDir.x * speed };
    const points = predictConicTrajectory(start, velocity, 0);

    // 构造前提：轨迹确实进入影响球
    const minMoonDist = Math.min(...points.map((p) => Math.hypot(p.x - moonCenter.x, p.y - moonCenter.y)));
    expect(minMoonDist).toBeLessThan(MOON_SOI_RADIUS);
    // 不穿月面
    for (const point of points) {
      expect(distanceToMoonSurface(point, 0)).toBeGreaterThanOrEqual(-1);
    }
    // 飞掠交换动量：末点不能像纯二体椭圆那样精确回到起点
    const first = points[0]!;
    const last = points.at(-1)!;
    expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeGreaterThan(200_000);
  });

  it("远离影响球的椭圆仍用解析采样精确闭合（不误触回退）", () => {
    const moonCenter = moonPosition(0);
    const moonDir = { x: moonCenter.x / MOON.orbitRadius, y: moonCenter.y / MOON.orbitRadius };
    // 远地点 10000 km 且朝向背月侧：全程距月远超影响球
    const perigee = EARTH.radius + 500_000;
    const apogee = 1.0e7;
    const semiMajorAxis = (perigee + apogee) / 2;
    const speed = Math.sqrt(EARTH.mu * (2 / perigee - 1 / semiMajorAxis));
    const start = { x: moonDir.x * perigee, y: moonDir.y * perigee };
    const velocity = { x: -moonDir.y * speed, y: moonDir.x * speed };
    const points = predictConicTrajectory(start, velocity, 0);

    const first = points[0]!;
    const last = points.at(-1)!;
    expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeLessThan(perigee * 1e-6);
  });

  it("影响球内的环月圆轨道按月心圆锥曲线整圈闭合", () => {
    // SFS 分段语义：月心段在月球随动坐标系里用相对速度求圆锥曲线，
    // 环月圆轨道（惯性速度 = 月球速度 + 相对切向圆轨道速度）应解析闭合
    const moonCenter = moonPosition(0);
    const moonVel = moonVelocity(0);
    const orbitRadius = MOON.radius + 500_000;
    const start = { x: moonCenter.x + orbitRadius, y: moonCenter.y };
    const speed = Math.sqrt(MOON.mu / orbitRadius);
    const points = predictConicTrajectory(start, { x: moonVel.x, y: moonVel.y + speed }, 0);

    expect(points.length).toBeGreaterThan(100);
    // 月心距全程近似恒定：圆轨道不被拉成螺旋
    for (const point of points) {
      const moonDist = Math.hypot(point.x - moonCenter.x, point.y - moonCenter.y);
      expect(Math.abs(moonDist - orbitRadius)).toBeLessThan(orbitRadius * 1e-6);
    }
    const first = points[0]!;
    const last = points.at(-1)!;
    expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeLessThan(orbitRadius * 1e-6);
  });

  it("撞月轨道的月心段在月面精确截断（亚千米级）", () => {
    // 相对月球几乎同速伴飞、相对速度指向月心旁侧：相对轨道近月点深入月体，
    // 月心段解析求交后末点应贴在月面而不是提前一整个数值步悬停
    const moonCenter = moonPosition(0);
    const moonVel = moonVelocity(0);
    const start = { x: moonCenter.x - 5_000_000, y: moonCenter.y };
    const relative = { x: 1_500, y: 60 };
    const points = predictConicTrajectory(start, { x: moonVel.x + relative.x, y: moonVel.y + relative.y }, 0);

    const last = points.at(-1)!;
    expect(distanceToMoonSurface(last, 0)).toBeGreaterThanOrEqual(-1);
    expect(distanceToMoonSurface(last, 0)).toBeLessThan(1_000);
  });

  it("慢速滑行穿越影响球不被冻结月球假捕获（相对速度口径）", () => {
    // 回归用户实现场：惯性速度远低于月球公转速度的飞船滑到月球附近时，
    // 若直接拿惯性速度绕冻结月心求圆锥曲线会被误判为束缚捕获，
    // 画出泪滴形假环月环；相对速度口径下应是强双曲小偏折并离开影响球
    const moonCenter = moonPosition(0);
    const start = { x: moonCenter.x - 4_000_000, y: moonCenter.y };
    const points = predictConicTrajectory(start, { x: 0, y: 300 }, 0);

    // 轨迹必须离开影响球继续地心段，而不是全程困在球内绕月打转
    const maxMoonDist = Math.max(...points.map((p) => Math.hypot(p.x - moonCenter.x, p.y - moonCenter.y)));
    expect(maxMoonDist).toBeGreaterThan(MOON_SOI_RADIUS);
    // 影响球内的相对轨迹绕月心扫角小于半圈：双曲掠过，不是闭合环
    let winding = 0;
    let previousAngle: number | undefined;
    for (const point of points) {
      const moonDist = Math.hypot(point.x - moonCenter.x, point.y - moonCenter.y);
      if (moonDist >= MOON_SOI_RADIUS) { previousAngle = undefined; continue; }
      const angle = Math.atan2(point.y - moonCenter.y, point.x - moonCenter.x);
      if (previousAngle !== undefined) {
        let delta = angle - previousAngle;
        if (delta > Math.PI) delta -= 2 * Math.PI;
        if (delta < -Math.PI) delta += 2 * Math.PI;
        winding += Math.abs(delta);
      }
      previousAngle = angle;
    }
    expect(winding).toBeLessThan(Math.PI);
  });

  it("掠月预测的入射段保持地心解析精度，并在影响球边界精确换段", () => {
    // SFS 分段语义：影响球外只算地心二体，入射段应精确落在初始地心椭圆上；
    // 地心段与月心段的换段点应精确落在影响球边界（解析二分，不是数值步跨越）
    const moonCenter = moonPosition(0);
    const moonDir = { x: moonCenter.x / MOON.orbitRadius, y: moonCenter.y / MOON.orbitRadius };
    const perigee = 1.3e7;
    const apogee = 1.6e7;
    const semiMajorAxis = (perigee + apogee) / 2;
    const speed = Math.sqrt(EARTH.mu * (2 / perigee - 1 / semiMajorAxis));
    const start = { x: -moonDir.x * perigee, y: -moonDir.y * perigee };
    const velocity = { x: -moonDir.y * speed, y: moonDir.x * speed };
    const points = predictConicTrajectory(start, velocity, 0);

    // 由初始状态重算地心圆锥曲线：r(θ) = p / (1 + e·cos(θ − ω))
    const angularMomentum = start.x * velocity.y - start.y * velocity.x;
    const semiLatusRectum = angularMomentum * angularMomentum / EARTH.mu;
    const speedSquared = velocity.x * velocity.x + velocity.y * velocity.y;
    const radialTerm = start.x * velocity.x + start.y * velocity.y;
    const factor = speedSquared - EARTH.mu / perigee;
    const eccX = (factor * start.x - radialTerm * velocity.x) / EARTH.mu;
    const eccY = (factor * start.y - radialTerm * velocity.y) / EARTH.mu;
    const eccentricity = Math.hypot(eccX, eccY);
    const periapsisAngle = Math.atan2(eccY, eccX);

    let checkedBeforeEntry = 0;
    for (const point of points) {
      const moonDist = Math.hypot(point.x - moonCenter.x, point.y - moonCenter.y);
      if (moonDist <= MOON_SOI_RADIUS + 1) break;
      const theta = Math.atan2(point.y, point.x) - periapsisAngle;
      const expected = semiLatusRectum / (1 + eccentricity * Math.cos(theta));
      expect(Math.abs(magnitude(point) - expected)).toBeLessThan(10);
      checkedBeforeEntry += 1;
    }
    expect(checkedBeforeEntry).toBeGreaterThan(50);

    // 换段点精确落在影响球边界（米级）
    const boundaryGap = Math.min(
      ...points.map((p) => Math.abs(Math.hypot(p.x - moonCenter.x, p.y - moonCenter.y) - MOON_SOI_RADIUS))
    );
    expect(boundaryGap).toBeLessThan(1);
  });

  it("predictForward 滑行分支使用解析预测：150 km 圆轨道整圈精确闭合", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    const radius = EARTH.radius + 150_000;
    sim.state = {
      ...sim.state,
      position: { x: 0, y: radius },
      velocity: { x: circularOrbitSpeed(radius), y: 0 },
      altitude: 150_000,
      angle: 0,
      angularVelocity: 0,
      currentStage: 2,
      mass: 10_000,
      ignited: false,
      throttle: 0
    };

    const points = sim.predictForward(5_700, 9.5);
    const first = points[0]!;
    const last = points.at(-1)!;
    // 数值积分闭合误差需要 closeOrbitLoop 兜底；解析预测应直接闭合到亚米级
    expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeLessThan(radius * 1e-6);
  });
});
