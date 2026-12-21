import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { FixedStepSimulator } from "../src/game/simulator";

test("诊断：自动驾驶抬升阶段时间倍率与轨道抬升追踪", () => {
  const sim = new FixedStepSimulator(rocketConfig);
  sim.controls.autopilot = true;
  let lastLog = 0;
  let orbitTime = 0;
  for (let frame = 0; frame < 30_000 && !sim.state.landed; frame += 1) {
    if (sim.state.orbit.stable && !sim.mission.freeFlight) sim.mission.unlockFreeFlight();
    sim.update(1 / 60);
    if (sim.state.orbit.stable) orbitTime += 1;
    if (sim.state.elapsed - lastLog >= 500) {
      lastLog = sim.state.elapsed;
      const s = sim.state;
      console.log(`[t=${s.elapsed.toFixed(0)}s] phase=${sim.moonAutopilot.phase} scale=${sim.timeScale} h=${(s.altitude / 1000).toFixed(1)}km apo=${(s.orbit.apoapsis / 1000).toFixed(0)}km peri=${(s.orbit.periapsis / 1000).toFixed(0)}km ecc=${s.orbit.eccentricity.toFixed(4)} thr=${s.throttle.toFixed(3)} v=${Math.hypot(s.velocity.x, s.velocity.y).toFixed(0)}m/s stable=${s.orbit.stable}`);
    }
    if (frame > 25_000 && !sim.state.orbit.stable) break;
  }
  console.log(`结束：phase=${sim.moonAutopilot.phase} h=${(sim.state.altitude / 1000).toFixed(1)}km landed=${sim.state.landed} crashed=${sim.state.crashed} 稳定轨道帧数=${orbitTime}`);
  expect(orbitTime).toBeGreaterThan(0);
  expect(sim.state.currentStage).toBe(2);
  expect(sim.mission.freeFlight).toBe(true);
  expect(sim.state.crashed).toBe(false);
  expect(sim.state.landed).toBe(true);
});
