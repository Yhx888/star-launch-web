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
