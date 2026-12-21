import { expect, test } from "vitest";
import config from "../src/data/rocket.json";
import { FlightSession, replayFlight } from "../src/game/session";
import { FixedStepSimulator } from "../src/game/simulator";

function record() {
  const session = new FlightSession(new FixedStepSimulator(config));
  session.input("Orbit");
  session.record();
  session.input("ArrowUp");
  session.advance(1 / 60);
  return session.stop();
}

test("回放带格式版本和物理配置标识，支持历史记录并拒绝错配", () => {
  const tape = record();
  const { initial, actions } = tape;
  expect(tape).toHaveProperty("version", 1);
  expect(replayFlight(config, { initial, actions }).snapshot()).toEqual(replayFlight(config, tape).snapshot());
  expect(() => replayFlight(config, { ...tape, version: 99 })).toThrow(/版本/);
  expect(() => replayFlight({ ...config, payloadMass: 100 }, tape)).toThrow(/配置/);
});

test("回放开始前校验每个指令和总帧数，拒绝混合指令与过长等待", () => {
  const tape = record();
  for (const action of [
    { code: "Bogus", pressed: true }, { code: "Space", pressed: 1 },
    { frames: 1.5, delta: 0.01 }, { frames: 1, delta: NaN }, { frames: -1, delta: 0 },
    { code: "ArrowUp", pressed: true, delta: 1, frames: 3 }
  ]) expect(() => replayFlight(config, { ...tape, actions: [action] })).toThrow(/指令/);
  expect(() => replayFlight(config, { ...tape, actions: [{ frames: 999999, delta: 0.000000001 }] })).toThrow(/帧数/);
});

test("损坏的快照、时钟、控制器和检查点不会进入回放", () => {
  const { initial, ...other } = record();
  for (const change of [
    { accumulator: -1 }, { timeScale: 999 }, { pilotPhase: "XXX" }, { prevAutopilot: null },
    { state: { ...initial.state, mass: 0 } }, { state: { ...initial.state, currentStage: 3 } },
    { state: { ...initial.state, velocity: { x: 0, y: Infinity } } },
    { controls: { ...initial.controls, turnRight: 1 } },
    { mission: { ...initial.mission, checkpoint: { ...initial.state, throttle: 2 } } }
  ]) expect(() => replayFlight(config, { ...other, initial: { ...initial, ...change } })).toThrow(/快照/);
});

test("模拟器在创建时拒绝缺级和无效的物理量，避免带入飞行", () => {
  expect(() => new FixedStepSimulator({ ...config, stages: [] })).toThrow(/配置/);
  for (const bad of [{ wetMass: -1 }, { thrust: NaN }, { referenceArea: 0 }, { dragCoefficient: -1 }]) {
    const stages = config.stages.map(stage => ({ ...stage, ...bad }));
    expect(() => new FixedStepSimulator({ ...config, stages })).toThrow(/配置/);
  }
});

test("从每个自动驾驶相位和分级边界独立回放，结束快照与连续飞行一致", { timeout: 15_000 }, () => {
  const session = new FlightSession(new FixedStepSimulator(config));
  const { sim } = session;
  const mark = () => sim.state.currentStage + "/" + sim.moonAutopilot.phase;
  const boundaries = [mark()];
  session.record();
  session.input("KeyA");
  for (let i = 0; i < 18_000 && !sim.state.landed; i++) {
    session.advance(1 / 60);
    if (mark() === boundaries.at(-1)) continue;
    const tape = JSON.parse(JSON.stringify(session.stop()));
    expect(replayFlight(config, tape).snapshot(), boundaries.at(-1)).toEqual(sim.snapshot());
    boundaries.push(mark());
    session.record();
  }
  expect(boundaries).toEqual([
    "0/ASCENT", "1/ASCENT", "2/ASCENT", "2/SHUTDOWN", "2/WAIT", "2/ALIGN",
    "2/TLI", "2/CRUISE", "2/DESCENT", "2/LANDED"
  ]);
  session.input("KeyR");
  const recovery = JSON.parse(JSON.stringify(session.stop()));
  expect(replayFlight(config, recovery).snapshot()).toEqual(sim.snapshot());
  expect(sim.state.orbit.stable).toBe(true);
});

test("回放拒绝无效的接触状态、逆序的检查点以及时钟无法前进的快照", () => {
  const tape = record();
  const { initial } = tape;
  for (const patch of [
    { elapsed: 1e28 }, { dynamicPressure: -1 }, { acceleration: -1 },
    { impact: "mars" }, { landed: true, impact: "moon" }, { crashed: true, landed: true },
    { initialMass: 123_456 }
  ]) {
    const corrupted = { ...initial, state: { ...initial.state, ...patch } };
    expect(() => replayFlight(config, { ...tape, initial: corrupted }), JSON.stringify(patch)).toThrow(/快照/);
  }
  for (const patch of [{ crashed: true }, { landed: true }, { elapsed: initial.state.elapsed + 1 }]) {
    const checkpoint = { ...initial.mission.checkpoint, ...patch };
    const corrupted = { ...initial, mission: { ...initial.mission, checkpoint } };
    expect(() => replayFlight(config, { ...tape, initial: corrupted })).toThrow(/快照/);
  }
});
