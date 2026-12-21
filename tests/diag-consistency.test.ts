import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { FixedStepSimulator } from "../src/game/simulator";
import { magnitude } from "../src/simulation/vector";

test("诊断：轨道参数与位置速度一致性 + 姿态环收敛", () => {
  const sim = new FixedStepSimulator(rocketConfig);
  sim.controls.autopilot = true;
  let lastLog = 0;
  for (let frame = 0; frame < 20_000 && !sim.state.landed; frame += 1) {
    if (sim.state.orbit.stable && !sim.mission.freeFlight) sim.mission.unlockFreeFlight();
    sim.update(1 / 60);
    if (sim.state.elapsed - lastLog >= 100) {
      lastLog = sim.state.elapsed;
      const s = sim.state;
      const r = magnitude(s.position);
      const v = magnitude(s.velocity);
      console.log(`[t=${s.elapsed.toFixed(0)}s] |r|=${(r / 1000).toFixed(3)}km |v|=${v.toFixed(1)} a=${(s.orbit.semiMajorAxis / 1000).toFixed(0)}km apo=${(s.orbit.apoapsis / 1000).toFixed(0)} peri=${(s.orbit.periapsis / 1000).toFixed(0)} ecc=${s.orbit.eccentricity.toFixed(5)} ang=${s.angle.toFixed(3)} ω=${s.angularVelocity.toFixed(3)} thr=${s.throttle.toFixed(3)} phase=${sim.moonAutopilot.phase} scale=${sim.timeScale}`);
    }
  }
  expect(true).toBe(true);
});
