import { expect, test } from "vitest";
import * as fs from "node:fs";
import rocketConfig from "../src/data/rocket.json";
import { FixedStepSimulator } from "../src/game/simulator";
import { createInitialFlightState, massForStage } from "../src/simulation/flight";
import { orbitalElements } from "../src/simulation/orbit";
import { EARTH } from "../src/simulation/physics";
import { magnitude } from "../src/simulation/vector";

const out = (msg: string): void => {
  fs.appendFileSync("C:/Users/YHX/AppData/Local/Temp/opencode/diag-control.log", msg + "\n");
};

test("对照A：FixedStepSimulator 无自动驾驶，r=6515 v=7857 切向积分 5000s", () => {
  const sim = new FixedStepSimulator(rocketConfig);
  const r = EARTH.radius + 144_200;
  sim.state = {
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
  for (let i = 0; i < 20_000; i += 1) {
    sim.update(1 / 60);
    if (sim.state.elapsed - lastLog >= 1000) {
      lastLog = sim.state.elapsed;
      const s = sim.state;
      out(`[A t=${s.elapsed.toFixed(0)}s] |r|=${(magnitude(s.position) / 1000).toFixed(2)}km |v|=${magnitude(s.velocity).toFixed(1)} posAngle=${(Math.atan2(s.position.y, s.position.x) * 180 / Math.PI).toFixed(1)}° thr=${s.throttle}`);
    }
  }
  expect(true).toBe(true);
});

test("对照B：FixedStepSimulator 自动驾驶但目标=圆速度（模拟熄火滑行），同一初始状态", () => {
  const sim = new FixedStepSimulator(rocketConfig);
  const r = EARTH.radius + 144_200;
  sim.state = {
    ...createInitialFlightState(rocketConfig),
    position: { x: 0, y: r },
    velocity: { x: 7857, y: 0 },
    altitude: 144_200,
    ignited: true,
    throttle: 0,
    currentStage: 2,
    mass: massForStage(rocketConfig, 2),
    orbit: orbitalElements({ position: { x: 0, y: r }, velocity: { x: 7857, y: 0 } })
  };
  sim.controls.autopilot = true;
  let lastLog = 0;
  for (let i = 0; i < 20_000; i += 1) {
    sim.update(1 / 60);
    if (sim.state.elapsed - lastLog >= 1000) {
      lastLog = sim.state.elapsed;
      const s = sim.state;
      out(`[B t=${s.elapsed.toFixed(0)}s] |r|=${(magnitude(s.position) / 1000).toFixed(2)}km |v|=${magnitude(s.velocity).toFixed(1)} posAngle=${(Math.atan2(s.position.y, s.position.x) * 180 / Math.PI).toFixed(1)}° thr=${s.throttle.toFixed(3)} phase=${sim.moonAutopilot.phase} scale=${sim.timeScale}`);
    }
  }
  expect(true).toBe(true);
});
