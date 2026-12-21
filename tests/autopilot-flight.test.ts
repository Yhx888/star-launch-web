import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { autopilotTargetAngle, autopilotThrottle, shortestAngleDifference, shouldStage } from "../src/game/autopilot";
import { createInitialFlightState } from "../src/simulation/flight";
import { FixedStepSimulator } from "../src/game/simulator";

test("自动驾驶在近地点不足时保持连续推进直接入轨", () => {
  const base = createInitialFlightState(rocketConfig);
  const state = {
    ...base,
    altitude: 150_000,
    position: { x: 0, y: 6_521_000 },
    velocity: { x: 6_900, y: 800 },
    orbit: { ...base.orbit, apoapsis: 220_000, periapsis: 20_000, eccentricity: 0.18 }
  };

  expect(autopilotThrottle(state)).toBe(1);
});

test("自动驾驶在远地点严重超高时滑行等待注入", () => {
  const base = createInitialFlightState(rocketConfig);
  const state = {
    ...base,
    altitude: 150_000,
    position: { x: 0, y: 6_521_000 },
    velocity: { x: 6_900, y: 800 },
    orbit: { ...base.orbit, apoapsis: 1_200_000, periapsis: 20_000, eccentricity: 0.5 }
  };

  expect(autopilotThrottle(state)).toBe(0);
});

test("自动驾驶在玩家确认分级后能够完成稳定轨道", () => {
  const simulator = new FixedStepSimulator(rocketConfig);
  simulator.controls.autopilot = true;
  simulator.ignite();
  const staged = new Set<number>();
  const trace: Array<Record<string, number>> = [];

  for (let frame = 0; frame < 72_000 && !simulator.state.orbit.stable; frame += 1) {
    const stage = simulator.state.currentStage;
    if (shouldStage(stage, simulator.state.altitude) && !staged.has(stage)) {
      staged.add(stage);
      simulator.activateStage();
      simulator.activateStage();
    }
    simulator.update(1 / 60);
    if (frame % 3_600 === 0) {
      trace.push({
        t: simulator.state.elapsed,
        altitude: simulator.state.altitude,
        throttle: simulator.state.throttle,
        radialVelocity: (
          simulator.state.position.x * simulator.state.velocity.x
          + simulator.state.position.y * simulator.state.velocity.y
        ) / Math.hypot(simulator.state.position.x, simulator.state.position.y),
        apoapsis: simulator.state.orbit.apoapsis,
        periapsis: simulator.state.orbit.periapsis
      });
    }
    if (simulator.state.crashed) break;
  }

  expect(simulator.state.crashed, JSON.stringify({
    elapsed: simulator.state.elapsed,
    altitude: simulator.state.altitude,
    speed: Math.hypot(simulator.state.velocity.x, simulator.state.velocity.y),
    angle: simulator.state.angle,
    stage: simulator.state.currentStage,
    apoapsis: simulator.state.orbit.apoapsis,
    periapsis: simulator.state.orbit.periapsis
  })).toBe(false);
  expect(simulator.state.currentStage).toBe(2);
  if (simulator.state.orbit.periapsis < 100_000) {
    throw new Error(JSON.stringify({ final: simulator.state, trace }));
  }
  expect(simulator.state.orbit.periapsis).toBeGreaterThanOrEqual(100_000);
  expect(simulator.state.orbit.eccentricity).toBeLessThan(0.12);
});

test("保持手动模式时方向键控制能力足以完成稳定轨道", () => {
  const simulator = new FixedStepSimulator(rocketConfig);
  simulator.ignite();
  const staged = new Set<number>();

  for (let frame = 0; frame < 72_000 && !simulator.state.orbit.stable; frame += 1) {
    const difference = shortestAngleDifference(
      simulator.state.angle,
      autopilotTargetAngle(simulator.state.position, simulator.state.altitude)
    );
    const targetThrottle = autopilotThrottle(simulator.state);
    simulator.controls = {
      autopilot: false,
      turnLeft: difference > 0.008,
      turnRight: difference < -0.008,
      throttleUp: simulator.state.throttle < targetThrottle - 0.008,
      throttleDown: simulator.state.throttle > targetThrottle + 0.008
    };
    const stage = simulator.state.currentStage;
    if (shouldStage(stage, simulator.state.altitude) && !staged.has(stage)) {
      staged.add(stage);
      simulator.activateStage();
      simulator.activateStage();
    }
    simulator.update(1 / 60);
    if (simulator.state.crashed) break;
  }

  expect(simulator.controls.autopilot).toBe(false);
  expect(simulator.state.crashed).toBe(false);
  expect(simulator.state.orbit.periapsis).toBeGreaterThanOrEqual(100_000);
  expect(simulator.state.orbit.eccentricity).toBeLessThan(0.12);
});
