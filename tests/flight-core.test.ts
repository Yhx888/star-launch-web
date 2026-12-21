import { expect, test } from "vitest";
import { EARTH, distanceToMoonSurface } from "../src/simulation/physics";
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
