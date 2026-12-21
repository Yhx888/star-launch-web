import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { FixedStepSimulator } from "../src/game/simulator";
import { EARTH } from "../src/simulation/physics";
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
      const a = s.orbit.semiMajorAxis;
      expect(s.altitude).toBeCloseTo(r - EARTH.radius, 5);
      expect(v * v).toBeCloseTo(EARTH.mu * (2 / r - 1 / a), 4);
      expect(s.orbit.apoapsis + s.orbit.periapsis).toBeCloseTo(2 * (a - EARTH.radius), 3);
      expect(Number.isFinite(s.angle + s.angularVelocity)).toBe(true);
    }
  }
  expect(lastLog).toBeGreaterThan(9_000);
  expect(sim.state.angularVelocity).toBe(0);
  expect(sim.state.landed).toBe(true);
});
