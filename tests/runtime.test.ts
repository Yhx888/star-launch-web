import { expect, test } from "vitest";
import config from "../src/data/rocket.json";
import { advanceMotion } from "../src/simulation/dynamics";
import { EARTH, totalGravityAcceleration } from "../src/simulation/physics";
import { createInitialFlightState, stepFlight } from "../src/simulation/flight";
import { FixedStepSimulator } from "../src/game/simulator";

test("不构造轨道或任务也能推进动力学，真空关机时速度变化等于两端引力的均值乘步长", () => {
  const initial = {
    position: { x: 0, y: EARTH.radius + 800_000 }, velocity: { x: 7000, y: 0 },
    elapsed: 707, angle: 0, angularVelocity: 0, mass: 83000, throttle: 1, ignited: false
  };
  const dt = 1 / 120;
  const next = advanceMotion(initial, config.stages[0]!, dt);
  const first = totalGravityAcceleration(initial.position, initial.elapsed);
  const last = totalGravityAcceleration(next.position, initial.elapsed + dt);
  expect(next.velocity.x).toBe(initial.velocity.x + (first.x + last.x) * dt / 2);
  expect(next.velocity.y).toBe((first.y + last.y) * dt / 2);
  expect(next.dynamicPressure).toBe(0);
  expect(next).not.toHaveProperty("orbit");
  expect(next).not.toHaveProperty("currentStage");
});

test("地面支撑与分级推力在底层积分，飞行层只结算最终物理样本", () => {
  const state = { ...createInitialFlightState(config), ignited: true, throttle: 0.05 };
  const stage = config.stages[0]!;
  expect(advanceMotion(state, stage, 1 / 120).acceleration).toBe(0);
  for (const throttle of [0.3, 0.85, 1]) {
    const input = { ...state, throttle };
    const motion = advanceMotion(input, stage, 1 / 120);
    expect(motion.position.y).toBeGreaterThan(EARTH.radius);
    expect(stepFlight(input, config, 1 / 120)).toMatchObject(motion);
  }
});

test("重构前的全程分级、入轨、奔月和落月时序可复现", () => {
  const sim = new FixedStepSimulator(config);
  sim.controls.autopilot = true;
  const sequence: [number, string][] = [];
  for (let i = 0; i < 18_000 && !sim.state.landed; i++) {
    sim.update(1 / 60);
    const mark = sim.state.currentStage + "/" + sim.moonAutopilot.phase;
    if (mark !== sequence.at(-1)?.[1]) sequence.push([i, mark]);
  }
  expect(sequence).toEqual([
    [0, "0/ASCENT"], [990, "1/ASCENT"], [1969, "2/ASCENT"], [3255, "2/SHUTDOWN"],
    [3282, "2/WAIT"], [8267, "2/ALIGN"], [8688, "2/TLI"], [9493, "2/CRUISE"],
    [12480, "2/DESCENT"], [17453, "2/LANDED"]
  ]);
  expect(sim.state.elapsed).toBeCloseTo(9402.23233, 4);
});
