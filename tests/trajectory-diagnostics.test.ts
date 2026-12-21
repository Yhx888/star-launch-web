import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { shouldStage } from "../src/game/autopilot";
import { FixedStepSimulator } from "../src/game/simulator";

// 固化自根目录一次性浏览器诊断脚本（test_browser/test_orbit/test_trajectory.mjs）：
// 用纯模拟层复现“点火 → 自动驾驶 → 稳定入轨”的关键遥测轨迹，
// 作为可复用的诊断入口（npm run diagnose），输出逐分钟遥测供人工比对。
test("轨迹诊断：自动驾驶从点火到稳定入轨的遥测轨迹可复现", () => {
  const simulator = new FixedStepSimulator(rocketConfig);
  simulator.controls.autopilot = true;
  simulator.ignite();

  const staged = new Set<number>();
  const logTelemetry = () => {
    const { state } = simulator;
    const speed = Math.hypot(state.velocity.x, state.velocity.y);
    const radius = Math.hypot(state.position.x, state.position.y);
    const verticalSpeed =
      (state.position.x * state.velocity.x + state.position.y * state.velocity.y) / radius;
    console.log(
      `T=${state.elapsed.toFixed(0)}s`
      + ` h=${(state.altitude / 1000).toFixed(1)}km`
      + ` v=${speed.toFixed(0)}m/s`
      + ` vv=${verticalSpeed >= 0 ? "+" : ""}${verticalSpeed.toFixed(0)}m/s`
      + ` apo=${(state.orbit.apoapsis / 1000).toFixed(1)}km`
      + ` per=${(state.orbit.periapsis / 1000).toFixed(1)}km`
      + ` stage=${state.currentStage + 1}`
      + ` throttle=${Math.round(state.throttle * 100)}%`
    );
  };

  let nextLogAt = 0;
  for (let frame = 0; frame < 72_000 && !simulator.state.orbit.stable; frame += 1) {
    const stage = simulator.state.currentStage;
    if (shouldStage(stage, simulator.state.altitude) && !staged.has(stage)) {
      staged.add(stage);
      simulator.activateStage();
      simulator.activateStage();
    }
    simulator.update(1 / 60);
    if (simulator.state.elapsed >= nextLogAt) {
      logTelemetry();
      nextLogAt += 60;
    }
    if (simulator.state.crashed) break;
  }
  logTelemetry();

  expect(simulator.state.crashed).toBe(false);
  expect(simulator.state.currentStage).toBe(2);
  expect(simulator.state.orbit.stable).toBe(true);
  expect(simulator.state.orbit.periapsis).toBeGreaterThanOrEqual(100_000);
  expect(simulator.state.orbit.eccentricity).toBeLessThan(0.12);
});
