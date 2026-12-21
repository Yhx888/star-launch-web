import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { createInitialFlightState, stepFlight, massForStage } from "../src/simulation/flight";
import { orbitalElements } from "../src/simulation/orbit";
import { EARTH, moonPosition } from "../src/simulation/physics";
import { magnitude } from "../src/simulation/vector";

test("纯物理：r=6515km v=7857 切向积分 5000s 的轨道形状", () => {
  const r = EARTH.radius + 144_200;
  let state = {
    ...createInitialFlightState(rocketConfig),
    position: { x: 0, y: r },
    velocity: { x: 7857, y: 0 },
    altitude: 144_200,
    ignited: false,
    throttle: 0,
    currentStage: 2,
    mass: massForStage(rocketConfig, 2),
    orbit: orbitalElements({ position: { x: 0, y: r }, velocity: { x: 7857, y: 0 } })
  };

  let lastLog = 0;
  for (let i = 0; i < 600_000; i += 1) {
    state = stepFlight(state, rocketConfig, 1 / 120);
    if (state.elapsed - lastLog >= 1000) {
      lastLog = state.elapsed;
      const moon = moonPosition(state.elapsed);
      const dMoon = Math.hypot(state.position.x - moon.x, state.position.y - moon.y);
      console.log(`[t=${state.elapsed.toFixed(0)}s] |r|=${(magnitude(state.position) / 1000).toFixed(2)}km |v|=${magnitude(state.velocity).toFixed(1)} apo=${(state.orbit.apoapsis / 1000).toFixed(0)} peri=${(state.orbit.periapsis / 1000).toFixed(0)} ecc=${state.orbit.eccentricity.toFixed(4)} dMoon=${(dMoon / 1000).toFixed(0)}km`);
    }
  }
  expect(state.elapsed).toBeCloseTo(5000, 4);
  expect(state.orbit.stable).toBe(true);
  expect(state.orbit.eccentricity).toBeLessThan(0.02);
  expect(state.altitude).toBeGreaterThan(100_000);
  expect(state.position.x).toBeLessThan(0);
  expect(state.position.y).toBeGreaterThan(0);
  expect(state.crashed).toBe(false);
});
