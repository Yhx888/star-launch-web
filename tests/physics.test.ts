import { describe, expect, test } from "vitest";
import { EARTH, MOON, MOON_SOI_RADIUS, atmosphericDensity, distanceToMoonSurface, dragAcceleration, gravityAcceleration, moonInfluenceWeight, moonPerturbationAcceleration, moonPosition, totalGravityAcceleration } from "../src/simulation/physics";

describe("基础物理", () => {
  test("地表重力指向地心且接近标准重力", () => {
    const acceleration = gravityAcceleration({ x: 0, y: EARTH.radius });

    expect(acceleration.x).toBeCloseTo(0, 6);
    expect(acceleration.y).toBeCloseTo(-9.82, 1);
  });

  test("指数大气：海平面密度为 1.225，随高度指数衰减，180km 以上为零", () => {
    expect(atmosphericDensity(0)).toBeCloseTo(1.225, 5);
    expect(atmosphericDensity(8_500)).toBeCloseTo(1.225 / Math.E, 5);
    expect(atmosphericDensity(180_000)).toBe(0);
    expect(atmosphericDensity(200_000)).toBe(0);
  });

  test("空气阻力方向与速度相反且强度随动压增长", () => {
    const velocity = { x: 300, y: 400 };
    const acceleration = dragAcceleration(velocity, 0, 50_000, 0.35, 18);
    const magnitude = Math.hypot(acceleration.x, acceleration.y);

    expect(magnitude).toBeGreaterThan(0);
    // 与速度方向相反
    expect(acceleration.x / magnitude).toBeCloseTo(-0.6, 3);
    expect(acceleration.y / magnitude).toBeCloseTo(-0.8, 3);
  });

  test("180km 以上无阻力", () => {
    const acceleration = dragAcceleration({ x: 300, y: 400 }, 200_000, 50_000, 0.35, 18);

    expect(acceleration.x).toBe(0);
    expect(acceleration.y).toBe(0);
  });
});

describe("地月系统", () => {
  test("月球沿圆轨道运动且半径恒定", () => {
    const period = (2 * Math.PI) / MOON.angularSpeed;
    const start = moonPosition(0);
    const half = moonPosition(period / 2);
    const full = moonPosition(period);

    expect(Math.hypot(start.x, start.y)).toBeCloseTo(MOON.orbitRadius, 0);
    expect(Math.hypot(half.x, half.y)).toBeCloseTo(MOON.orbitRadius, 0);
    expect(half.x).toBeCloseTo(-start.x, 0);
    expect(half.y).toBeCloseTo(-start.y, 0);
    expect(full.x).toBeCloseTo(start.x, 0);
    expect(full.y).toBeCloseTo(start.y, 0);
  });

  test("地心处的月球摄动被间接项完全抵消", () => {
    const perturbation = moonPerturbationAcceleration({ x: 0, y: 0 }, 0);

    expect(perturbation.x).toBeCloseTo(0, 9);
    expect(perturbation.y).toBeCloseTo(0, 9);
  });

  test("月球影响球以外仍有潮汐加速度，远近两侧方向相反", () => {
    const time = -MOON.initialAngle / MOON.angularSpeed;
    for (const x of [EARTH.radius + 150_000, -EARTH.radius - 150_000]) {
      const expected = MOON.mu * (1 / (MOON.orbitRadius - x) ** 2 - 1 / MOON.orbitRadius ** 2);
      const a = moonPerturbationAcceleration({ x, y: 0 }, time);
      expect(a.x).toBeCloseTo(expected, 10);
      expect(a.y).toBeCloseTo(0, 10);
      expect(Math.sign(a.x)).toBe(Math.sign(x));
    }
  });

  test("SOI 权重在边界带内连续淡出", () => {
    expect(MOON_SOI_RADIUS).toBeGreaterThan(MOON.radius * 2);
    expect(MOON_SOI_RADIUS).toBeLessThan(MOON.orbitRadius / 2);
    expect(moonInfluenceWeight(MOON_SOI_RADIUS * 0.9)).toBe(1);
    const mid = moonInfluenceWeight(MOON_SOI_RADIUS * 1.25);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(moonInfluenceWeight(MOON_SOI_RADIUS * 1.6)).toBe(0);
  });

  test("总引力等于地球引力叠加月球摄动", () => {
    const position = { x: 5_000_000, y: 12_000_000 };
    const total = totalGravityAcceleration(position, 500);
    const earth = gravityAcceleration(position);
    const moon = moonPerturbationAcceleration(position, 500);

    expect(total.x).toBeCloseTo(earth.x + moon.x, 12);
    expect(total.y).toBeCloseTo(earth.y + moon.y, 12);
  });

  test("月球引力符合项目规定的标准引力参数和平方反比", () => {
    expect(MOON.mu).toBe(4.9028e12);
    const surfaceGravity = MOON.mu / (MOON.radius * MOON.radius);
    const atTwoRadii = MOON.mu / ((2 * MOON.radius) ** 2);

    expect(surfaceGravity).toBeCloseTo(1.625, 2);
    expect(atTwoRadii).toBeCloseTo(surfaceGravity / 4, 10);
  });

  test("月面距离在月球表面处为零", () => {
    const moon = moonPosition(120);
    const scale = (MOON.orbitRadius + MOON.radius) / MOON.orbitRadius;
    const onSurface = { x: moon.x * scale, y: moon.y * scale };

    expect(distanceToMoonSurface(onSurface, 120)).toBeCloseTo(0, 5);
    expect(distanceToMoonSurface(moon, 120)).toBeCloseTo(-MOON.radius, 5);
  });
});
