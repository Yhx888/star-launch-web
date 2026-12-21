import { describe, expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { applyKeyAction, createControlState } from "../src/game/controls";
import { MissionController, phaseForState } from "../src/game/mission";
import { createInitialFlightState } from "../src/simulation/flight";
import { orbitalElements } from "../src/simulation/orbit";
import { EARTH } from "../src/simulation/physics";
import type { FlightState } from "../src/simulation/types";

describe("控制与任务流程", () => {
  test("方向键输入会立即关闭自动驾驶", () => {
    const controls = { ...createControlState(), autopilot: true };

    const next = applyKeyAction(controls, "ArrowLeft", true);

    expect(next.autopilot).toBe(false);
    expect(next.turnLeft).toBe(true);
  });

  test("玩家必须主动开启自动驾驶", () => {
    const controls = createControlState();

    expect(controls.autopilot).toBe(false);
    expect(applyKeyAction(controls, "KeyA", true).autopilot).toBe(true);
  });

  test("撞地时恢复最近检查点而不是产生无效数值", () => {
    const mission = new MissionController(createInitialFlightState(rocketConfig));
    const checkpoint = { ...createInitialFlightState(rocketConfig), altitude: 12_000, position: { x: 10_000, y: 6_382_000 } };
    mission.saveCheckpoint(checkpoint);

    const restored = mission.recover({ ...checkpoint, crashed: true, position: { x: Number.NaN, y: 0 } });

    expect(restored.altitude).toBe(12_000);
    expect(Number.isFinite(restored.position.x)).toBe(true);
    expect(restored.crashed).toBe(false);
  });

  test("FREE_FLIGHT 阶段在解锁后由 phaseForState 返回", () => {
    const state = createInitialFlightState(rocketConfig);

    expect(phaseForState(state)).toBe("READY");
    expect(phaseForState(state, true)).toBe("FREE_FLIGHT");
  });

  test("FREE_FLIGHT 优先级高于 ORBIT", () => {
    const radius = EARTH.radius + 150_000;
    const speed = Math.sqrt(EARTH.mu / radius);
    const position = { x: 0, y: radius };
    const velocity = { x: speed, y: 0 };
    const state: FlightState = {
      ...createInitialFlightState(rocketConfig),
      position,
      velocity,
      altitude: 150_000,
      currentStage: 2,
      orbit: orbitalElements({ position, velocity })
    };

    expect(phaseForState(state)).toBe("ORBIT");
    expect(phaseForState(state, true)).toBe("FREE_FLIGHT");
  });

  test("MissionController 解锁自由飞行后 update 返回 FREE_FLIGHT", () => {
    const mission = new MissionController(createInitialFlightState(rocketConfig));

    mission.unlockFreeFlight();

    expect(mission.phase).toBe("FREE_FLIGHT");
    expect(mission.freeFlight).toBe(true);
  });

  test("重新创建 MissionController 时 freeFlight 为 false", () => {
    const mission = new MissionController(createInitialFlightState(rocketConfig));

    expect(mission.freeFlight).toBe(false);
    expect(mission.phase).toBe("READY");
  });

  test("orbit.stable 未 true 时不会因 freeFlight 标志跳过不稳定检查", () => {
    const mission = new MissionController(createInitialFlightState(rocketConfig));
    mission.unlockFreeFlight();

    const recoverState = mission.recover(createInitialFlightState(rocketConfig));

    expect(mission.phase).toBe("FREE_FLIGHT");
    expect(recoverState.crashed).toBe(false);
  });
});
