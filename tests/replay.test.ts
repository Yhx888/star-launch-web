import { expect, test } from "vitest";
import config from "../src/data/rocket.json";
import { FixedStepSimulator } from "../src/game/simulator";
import { FlightSession, replayFlight } from "../src/game/session";

test("无界面执行完整自动任务，只报告一次入轨和着陆，着陆后恢复安全轨道", () => {
  const run = new FlightSession(new FixedStepSimulator(config));
  run.input("KeyA");
  const events: string[] = [];
  for (let i = 0; i < 18_000 && !run.sim.state.landed; i++) {
    const event = run.advance(1 / 60);
    if (event) events.push(event);
  }
  expect(events).toEqual(["orbit", "landed"]);
  expect(run.sim.mission.freeFlight).toBe(true);
  expect(run.sim.moonAutopilot.phase).toBe("LANDED");
  run.input("KeyR");
  expect(run.sim.state.orbit.stable).toBe(true);
  expect(run.sim.state.throttle).toBe(0);
});

test("从任意半帧开始记录，序列化后逐帧回放按键、分级、暂停和恢复", () => {
  const run = new FlightSession(new FixedStepSimulator(config));
  run.input("Space");
  for (let i = 0; i < 200; i++) run.advance(1 / 59);
  run.record();
  run.input("ArrowRight");
  for (let i = 0; i < 50; i++) run.advance(1 / 60);
  run.input("ArrowRight", false);
  run.input("Escape");
  const paused = run.sim.snapshot();
  run.input("KeyA");
  run.input("Space");
  run.input("ArrowLeft");
  run.advance(0.1);
  expect(run.sim.snapshot()).toEqual(paused);
  run.input("Escape");
  for (let i = 0; i < 790; i++) run.advance(1 / 60);
  run.input("Space");
  run.input("Space");
  run.advance(1 / 60);
  run.input("KeyA");
  for (let i = 0; i < 250; i++) run.advance(1 / 74);
  run.input("ArrowDown");
  run.input("ArrowDown", false);
  run.input("KeyR");
  run.advance(1 / 59);
  const tape = JSON.parse(JSON.stringify(run.stop()));
  expect(replayFlight(config, tape).snapshot()).toEqual(run.sim.snapshot());
  expect(run.sim.state.currentStage).toBe(1);
});

test("逃逸状态和检查点的无穷远地点在回放中不丢失，坠毁恢复在呈现前完成", () => {
  const sim = new FixedStepSimulator(config);
  const run = new FlightSession(sim);
  run.input("Space");
  for (let i = 0; i < 6200 && Number.isFinite(sim.state.orbit.apoapsis); i++) run.advance(1 / 60);
  expect(sim.state.orbit.apoapsis).toBe(Infinity);
  run.record();
  expect(replayFlight(config, JSON.parse(JSON.stringify(run.stop()))).snapshot()).toEqual(sim.snapshot());
  sim.state = { ...sim.state, altitude: 1, position: { x: 0, y: 6_371_001 }, velocity: { x: 0, y: -500 } };
  expect(run.advance(1 / 60)).toBe("recovered");
  expect(sim.state.crashed).toBe(false);
  expect(sim.state.altitude).toBeGreaterThan(99_999);
});

test("窗口失焦释放方向键，暂停和帮助期间不会继续积累转向", () => {
  const run = new FlightSession(new FixedStepSimulator(config));
  run.input("Orbit");
  run.input("ArrowRight");
  run.input("ArrowUp");
  run.input("Escape");
  expect(run.sim.controls.turnRight).toBe(false);
  expect(run.sim.controls.throttleUp).toBe(false);
  run.input("Escape");
  run.input("ArrowLeft");
  run.input("Blur");
  expect(run.sim.controls.turnLeft).toBe(false);
  run.input("KeyA");
  run.input("Blur");
  expect(run.sim.controls.autopilot).toBe(true);
});
