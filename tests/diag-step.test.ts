import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { createInitialFlightState, stepFlight, massForStage } from "../src/simulation/flight";
import { orbitalElements } from "../src/simulation/orbit";
import { EARTH } from "../src/simulation/physics";

test("诊断：圆轨道状态 stepFlight 是否正常推进", () => {
  const r = EARTH.radius + 144_200;
  const vCirc = Math.sqrt(EARTH.mu / r);
  let state = {
    ...createInitialFlightState(rocketConfig),
    position: { x: 0, y: r },
    velocity: { x: vCirc, y: 0 },
    altitude: 144_200,
    ignited: false,
    throttle: 0,
    currentStage: 2,
    mass: massForStage(rocketConfig, 2),
    orbit: orbitalElements({ position: { x: 0, y: r }, velocity: { x: vCirc, y: 0 } })
  };

  // 注意：速度 7857 = vCirc + 35（超圆速）更贴近实际卡死状态
  state = { ...state, velocity: { x: vCirc + 35, y: 0 } };

  for (let i = 0; i < 200; i += 1) {
    state = stepFlight(state, rocketConfig, 1 / 120);
  }
  console.log(`200 步后：pos=(${state.position.x.toFixed(0)},${state.position.y.toFixed(0)}) h=${(state.altitude / 1000).toFixed(1)}km v=(${state.velocity.x.toFixed(1)},${state.velocity.y.toFixed(1)})`);
  const t = 200 / 120;
  expect(state.elapsed).toBeCloseTo(t, 10);
  expect(state.position.x).toBeCloseTo((vCirc + 35) * t, 1);
  expect(state.velocity.y).toBeCloseTo(-EARTH.mu / (r * r) * t, 1);
  expect(state.altitude).toBeGreaterThan(144_200);
  expect(state.orbit.stable).toBe(true);
});
