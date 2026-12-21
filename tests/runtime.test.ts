import { expect, test } from "vitest";
import config from "../src/data/rocket.json";
import { advanceMotion } from "../src/simulation/dynamics";
import { EARTH, totalGravityAcceleration } from "../src/simulation/physics";
import { createInitialFlightState, stepFlight } from "../src/simulation/flight";
import { FixedStepSimulator } from "../src/game/simulator";
import { FixedStepClock } from "../src/game/clock";
import { FlightSession } from "../src/game/session";
import { controlResponse, createControlState } from "../src/game/controls";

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

test("时钟独立处理跨帧余量、倍率、超长帧和步内中止", () => {
  const clock = new FixedStepClock();
  const steps: number[] = [];
  const tick = (dt: number) => { steps.push(dt); return true; };
  clock.advance(1 / 240, 1, tick);
  expect(steps).toHaveLength(0);
  clock.advance(1 / 240, 1, tick);
  expect(steps).toHaveLength(1);
  clock.advance(10, 3, tick);
  expect(steps).toHaveLength(37);
  clock.advance(0.1, 64, dt => { steps.push(dt); return false; });
  expect(steps).toHaveLength(38);
  expect(new Set(steps)).toEqual(new Set([1 / 120]));
  clock.pending = 0;
  for (const dt of [Number.NaN, 0, -1]) clock.advance(dt, 3, tick);
  expect(clock.pending).toBe(0);
});

test("手动和自动执行器独立于任务积分，操纵响应不改写物理输入", () => {
  const state = { ...createInitialFlightState(config), throttle: 1 };
  const keys = { ...createControlState(), throttleDown: true, turnRight: true };
  const manual = controlResponse(state, keys, 0.1, false);
  const orbit = controlResponse(state, keys, 0.1, true);
  expect(manual.angularVelocity).toBeLessThan(0);
  expect(orbit.throttle).toBeLessThan(manual.throttle);
  const automatic = controlResponse(state, keys, 0.1, true, { targetAngle: Math.PI, throttle: 1 });
  expect(automatic.angularVelocity).toBeGreaterThan(0);
  expect(automatic.throttle).toBe(0.85);
  expect(state.throttle).toBe(1);
  expect(state.angularVelocity).toBe(0);
});

test("一份飞行帧同时服务仪表、地图和火箭视角，切换预估只计算新增部分", () => {
  const session = new FlightSession(new FixedStepSimulator(config));
  expect(session.frame(true).primary).toBeUndefined();
  session.input("Space");
  session.advance(0.1);
  const coast = session.frame(false);
  const burn = session.frame(true);
  expect(coast.state).toBe(burn.state);
  expect(burn.primary).toBeDefined();
  expect(burn.primary).toBe(coast.primary);
  expect(coast.burn).toBeUndefined();
  expect(burn.burn).toBeDefined();
  expect(session.frame(false).burn).toBeUndefined();
  expect(session.frame(true).burn).toBe(burn.burn);
  expect(burn.speed).toBe(Math.hypot(burn.state.velocity.x, burn.state.velocity.y));
  expect(burn.verticalSpeed).toBeCloseTo(burn.state.prevRadialVel, 9);
  session.input("Escape");
  session.advance(1);
  expect(session.frame(true).primary).toBe(burn.primary);
  session.input("Escape");
  session.input("Space");
  const separated = session.frame(true);
  expect(separated.state.elapsed).toBe(coast.state.elapsed);
  expect(separated.state.currentStage).toBe(1);
  expect(separated.burn).toBeUndefined();
  session.input("Space");
  session.input("ArrowRight");
  expect(session.frame(true).burn).not.toBe(burn.burn);
  session.advance(0.1);
  expect(session.frame(true).primary).not.toBe(coast.primary);
  session.input("Restart");
  expect(session.frame(true).primary).toBeUndefined();
});
