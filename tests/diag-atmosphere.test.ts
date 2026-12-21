import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { shouldStage } from "../src/game/autopilot";
import { FixedStepSimulator } from "../src/game/simulator";

// 诊断：大气开启下，观察入轨后的轨道衰减与等待窗口期间的行为
test("诊断：入轨后轨道在大气层内的衰减趋势", { timeout: 30_000 }, () => {
  const sim = new FixedStepSimulator(rocketConfig);
  sim.controls.autopilot = true;
  sim.ignite();

  const staged = new Set<number>();
  for (let frame = 0; frame < 120_000 && !sim.state.orbit.stable; frame += 1) {
    const stage = sim.state.currentStage;
    if (shouldStage(stage, sim.state.altitude) && !staged.has(stage)) {
      staged.add(stage);
      sim.activateStage();
      sim.activateStage();
    }
    sim.update(1 / 60);
    if (sim.state.crashed) break;
  }
  console.log(`[t=${sim.state.elapsed.toFixed(0)}s] 入轨 apo=${(sim.state.orbit.apoapsis / 1000).toFixed(0)}km peri=${(sim.state.orbit.periapsis / 1000).toFixed(0)}km h=${(sim.state.altitude / 1000).toFixed(0)}km v=${Math.hypot(sim.state.velocity.x, sim.state.velocity.y).toFixed(0)}m/s`);

  // 模拟等待窗口：滑行并观察轨道是否衰减
  expect(sim.mission.freeFlight).toBe(true);
  const start = sim.state.elapsed;
  sim.setControls({ ...sim.controls, autopilot: false, throttleDown: true });
  sim.timeScale = 64;
  const initialPeri = sim.state.orbit.periapsis;
  let lastLog = sim.state.elapsed;
  let minPeri = initialPeri;
  for (let frame = 0; frame < 20_000; frame += 1) {
    sim.update(1 / 60);
    if (sim.state.crashed) break;
    if (sim.state.orbit.periapsis < minPeri) minPeri = sim.state.orbit.periapsis;
    if (sim.state.elapsed - lastLog > 800) {
      console.log(`[t=${sim.state.elapsed.toFixed(0)}s] peri=${(sim.state.orbit.periapsis / 1000).toFixed(1)}km apo=${(sim.state.orbit.apoapsis / 1000).toFixed(0)}km h=${(sim.state.altitude / 1000).toFixed(0)}km v=${Math.hypot(sim.state.velocity.x, sim.state.velocity.y).toFixed(0)}m/s`);
      lastLog = sim.state.elapsed;
    }
  }
  console.log(`等待段结束：初始 peri=${(initialPeri / 1000).toFixed(1)}km 最低 peri=${(minPeri / 1000).toFixed(1)}km crashed=${sim.state.crashed} h=${(sim.state.altitude / 1000).toFixed(0)}km`);

  expect(sim.state.elapsed - start).toBeCloseTo(20_000 * 64 / 60, 3);
  expect(sim.state.throttle).toBe(0);
  expect(sim.state.crashed).toBe(false);
  expect(minPeri).toBeGreaterThan(100_000);
});
