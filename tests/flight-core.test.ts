import { expect, test } from "vitest";
import { EARTH, MOON, moonPosition, moonVelocity, distanceToMoonSurface } from "../src/simulation/physics";
import config from "../src/data/rocket.json";
import { createInitialFlightState, stepFlight } from "../src/simulation/flight";
import { predictTransfer } from "../src/simulation/transfer";
import { returning, escaping, lunarImpact } from "./flight-cases";

test("两张地图基准分别对应长周期回落和地心逃逸，均不能误报撞月", () => {
  const fall = predictTransfer(returning, 36_000, 60_000_000);
  const escape = predictTransfer(escaping, 36_000, 60_000_000);
  const radius = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);
  expect(radius(fall.points.at(-1)!)).toBeCloseTo(EARTH.radius, 2);
  expect(radius(escape.points.at(-1)!)).toBeCloseTo(60_000_000, 2);
  expect(escaping.orbit.apoapsis).toBe(Infinity);
  for (const initial of [returning, escaping]) {
    const window = predictTransfer(initial, 36_000, 60_000_000);
    const t = window.encounterTime!;
    const approach = predictTransfer(initial, t - initial.elapsed, 60_000_000);
    expect(distanceToMoonSurface(approach.points.at(-1)!, t)).toBeGreaterThan(3_500_000);
  }
  const impact = predictTransfer(lunarImpact, 36_000, 60_000_000);
  expect(distanceToMoonSurface(impact.points.at(-1)!, impact.encounterTime!)).toBeCloseTo(0, 1);
});

test("实飞把撞击状态精确定位在地表，预测和实飞共用运动月面判定", () => {
  const s = createInitialFlightState(config);
  const crash = stepFlight({ ...s, position: { x: 0, y: EARTH.radius + 1 }, velocity: { x: 0, y: -500 },
    altitude: 1 }, config, 1 / 120);
  expect(crash.crashed).toBe(true);
  expect(crash.elapsed).toBeCloseTo(0.002, 5);
  expect(crash.altitude).toBeCloseTo(0, 4);
  const moon = moonPosition(0), v = moonVelocity(0);
  const position = { x: moon.x - 12_000, y: moon.y + MOON.radius - 6 };
  const velocity = { x: v.x + 90_000, y: v.y };
  const start = { ...s, position, velocity, altitude: Math.hypot(position.x, position.y) - EARTH.radius };
  // 两端均在月面以上，中途掠入月面，单查步进终点会穿透。
  const graze = stepFlight(start, config, 0.25);
  expect(graze.crashed).toBe(true);
  expect(graze.elapsed).toBeLessThan(0.13);
  expect(distanceToMoonSurface(graze.position, graze.elapsed)).toBeCloseTo(0, 3);
  const prediction = predictTransfer(start, 0.25, 60_000_000);
  expect(prediction.encounterTime).toBeCloseTo(graze.elapsed, 5);
});
