import { describe, expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { createInitialFlightState, separateStage, stepFlight } from "../src/simulation/flight";
import { EARTH, MOON, moonPosition } from "../src/simulation/physics";

describe("固定火箭", () => {
  test("低速穿过地表也会触发撞击，不能卡在地面以下", () => {
    const state = { ...createInitialFlightState(rocketConfig), altitude: 0.05,
      position: { x: 0, y: EARTH.radius + 0.05 }, velocity: { x: 0, y: -10 } };
    expect(stepFlight(state, rocketConfig, 1 / 120).crashed).toBe(true);
  });

  test("真空滑行千秒计入移动月球，位置与独立四阶积分误差小于一米", () => {
    const radius = EARTH.radius + 250_000;
    let state = { ...createInitialFlightState(rocketConfig), altitude: 250_000,
      position: { x: 0, y: radius }, velocity: { x: Math.sqrt(EARTH.mu / radius), y: 0 } };
    for (let i = 0; i < 120_000; i++) state = stepFlight(state, rocketConfig, 1 / 120);
    // 独立 RK4 基准，步长 0.25 s，地月直接项和地心间接项均按牛顿引力计算。
    expect(Math.hypot(state.position.x - 6_106_790.27519, state.position.y - 2_577_683.67554)).toBeLessThan(1);
    expect(Math.abs(state.altitude - 257_524.76772)).toBeLessThan(1);
  });

  test("发射台静止状态的实际加速度为零", () => {
    const state = createInitialFlightState(rocketConfig);

    expect(state.acceleration).toBe(0);
  });

  test("一级满油门推重比约为 4.9", () => {
    const state = createInitialFlightState(rocketConfig);
    const thrust = rocketConfig.stages[0]!.thrust;

    expect(thrust / (state.mass * 9.80665)).toBeGreaterThan(4.7);
    expect(thrust / (state.mass * 9.80665)).toBeLessThan(5.1);
  });

  test("无限燃料长期点火不会改变质量", () => {
    let state = createInitialFlightState(rocketConfig);
    state = { ...state, ignited: true, throttle: 1 };
    const initialMass = state.mass;

    for (let index = 0; index < 1_200; index += 1) {
      state = stepFlight(state, rocketConfig, 1 / 120);
    }

    expect(state.mass).toBe(initialMass);
    expect(state.altitude).toBeGreaterThan(0);
  });

  test("分级会抛弃当前级并降低质量", () => {
    const initial = createInitialFlightState(rocketConfig);
    const staged = separateStage(initial, rocketConfig);

    expect(staged.currentStage).toBe(1);
    expect(staged.mass).toBeLessThan(initial.mass);
    expect(staged.ignited).toBe(false);
  });

  test("近地面未点火火箭用统一阈值保持静止", () => {
    const state = { ...createInitialFlightState(rocketConfig), altitude: 0.0005 };

    const next = stepFlight(state, rocketConfig, 1 / 120);

    expect(next.altitude).toBeLessThanOrEqual(0.001);
    expect(next.crashed).toBe(false);
  });

  test("撞上月面会判定坠毁", () => {
    const moon = moonPosition(0);
    const unit = { x: moon.x / MOON.orbitRadius, y: moon.y / MOON.orbitRadius };
    const factor = 1 - (MOON.radius + 200) / MOON.orbitRadius;
    const position = { x: moon.x * factor, y: moon.y * factor };
    let state = {
      ...createInitialFlightState(rocketConfig),
      position,
      velocity: { x: unit.x * 2_000, y: unit.y * 2_000 },
      altitude: Math.hypot(position.x, position.y) - EARTH.radius
    };

    for (let index = 0; index < 120 && !state.crashed; index += 1) {
      state = stepFlight(state, rocketConfig, 1 / 120);
    }

    expect(state.crashed).toBe(true);
  });
});
