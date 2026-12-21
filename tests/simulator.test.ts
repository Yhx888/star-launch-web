import { describe, expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { autopilotTargetAngle, shouldStage } from "../src/game/autopilot";
import { applyKeyAction, createControlState } from "../src/game/controls";
import { nudgeFlightForKey } from "../src/game/controls";
import { createInitialFlightState } from "../src/simulation/flight";
import { FixedStepSimulator } from "../src/game/simulator";
import { EARTH } from "../src/simulation/physics";
import { acceptsFlightKeyWhilePaused } from "../src/game/controls";

describe("驾驶与固定步进", () => {
  test("垂直上升的推力预估在地表终止，不能少画最后几公里", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    sim.controls.autopilot = true;
    sim.update(1 / 60);
    const path = sim.predictForward(90, 0.3);
    const last = path.at(-1)!;
    expect(Math.hypot(last.x, last.y) - EARTH.radius).toBeCloseTo(0, 2);
  });
  test("低空推力预测计入空气阻力，三十秒后与实际飞行一致", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    sim.ignite();
    const prediction = sim.predictForward(30, 0.25);
    for (let i = 0; i < 600; i++) sim.update(1 / 60);
    expect(Math.abs(prediction.at(-1)!.y - sim.state.position.y)).toBeLessThan(10);
  });

  test("高空预测按当前油门继续两秒再滑行，远地点与实际关机轨道一致", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    sim.enterFreeFlight();
    sim.ignite();
    sim.state.throttle = 0.4;
    const path = sim.predictForward(5_700, 2);
    for (let i = 0; i < 120; i++) sim.update(1 / 60);
    const apogee = Math.max(...path.map((p) => Math.hypot(p.x, p.y))) - EARTH.radius;
    expect(Math.abs(apogee - sim.state.orbit.apoapsis)).toBeLessThan(20);
  });

  test("有推力的撞地预测截断在地面，不得从撞击点再拼出滑行弧", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    sim.enterFreeFlight();
    sim.ignite();
    sim.state.velocity = { x: 200, y: -100_000 };
    const path = sim.predictForward(5_700, 2);
    const last = path.at(-1)!;
    expect(Math.abs(Math.hypot(last.x, last.y) - EARTH.radius)).toBeLessThan(1);
  });

  test("上方向键提高油门，右方向键顺时针转向", () => {
    const simulator = new FixedStepSimulator(rocketConfig);
    simulator.ignite();
    simulator.controls = applyKeyAction(createControlState(), "ArrowUp", true);
    for (let index = 0; index < 60; index += 1) simulator.update(1 / 60);
    const angleBeforeTurn = simulator.state.angle;
    simulator.controls = applyKeyAction(simulator.controls, "ArrowRight", true);
    for (let index = 0; index < 30; index += 1) simulator.update(1 / 60);

    expect(simulator.state.throttle).toBeGreaterThan(0.75);
    expect(simulator.state.angle).toBeLessThan(angleBeforeTurn);
  });

  test("不同渲染帧切分得到近似相同的固定步进结果", () => {
    const coarse = new FixedStepSimulator(rocketConfig);
    const fine = new FixedStepSimulator(rocketConfig);
    coarse.ignite();
    fine.ignite();
    coarse.state = { ...coarse.state, throttle: 1 };
    fine.state = { ...fine.state, throttle: 1 };

    for (let index = 0; index < 60; index += 1) coarse.update(1 / 60);
    for (let index = 0; index < 120; index += 1) fine.update(1 / 120);

    expect(coarse.state.altitude).toBeCloseTo(fine.state.altitude, 3);
    expect(coarse.state.velocity.y).toBeCloseTo(fine.state.velocity.y, 3);
  });

  test("发射至入轨阶段默认以三倍航程节奏推进", () => {
    const simulator = new FixedStepSimulator(rocketConfig);
    simulator.ignite();

    for (let frame = 0; frame < 60; frame += 1) simulator.update(1 / 60);

    expect(simulator.state.elapsed).toBeCloseTo(3, 2);
  });

  test("自动驾驶剖面从垂直方向平滑转向当地顺行方向", () => {
    const launchAngle = autopilotTargetAngle({ x: 0, y: EARTH.radius }, 0);
    const orbitalAngle = autopilotTargetAngle({ x: 0, y: EARTH.radius + 130_000 }, 130_000);

    expect(launchAngle).toBeCloseTo(Math.PI / 2, 4);
    expect(orbitalAngle).toBeCloseTo(0, 1);
  });

  test("手动分级后立即更新阶段，未推进下一帧时也不会提示再次分离", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    sim.ignite();
    for (const [height, phase] of [[35_000, "STAGE_1"], [105_000, "INSERTION"]] as const) {
      for (let i = 0; i < 2400 && sim.state.altitude < height; i++) sim.update(1 / 60);
      expect(sim.state.altitude).toBeGreaterThanOrEqual(height);
      sim.activateStage();
      expect(sim.mission.phase).toBe(phase);
      sim.activateStage();
      expect(sim.state.ignited).toBe(true);
      expect(sim.mission.phase).toBe(phase);
    }
  });

  test("分级建议只在对应高度和级段触发", () => {
    expect(shouldStage(0, 34_999)).toBe(false);
    expect(shouldStage(0, 35_000)).toBe(true);
    expect(shouldStage(1, 105_000)).toBe(true);
    expect(shouldStage(2, 200_000)).toBe(false);
  });

  test("方向键短按也会产生可见的油门和姿态变化", () => {
    const initial = createInitialFlightState(rocketConfig);
    const throttled = nudgeFlightForKey(initial, "ArrowUp");
    const turned = nudgeFlightForKey(throttled, "ArrowRight");

    expect(throttled.throttle).toBeCloseTo(0.02, 4);
    expect(turned.angle).toBeLessThan(initial.angle);
  });

  test("方向键短按不会造成过大的姿态偏转", () => {
    const simulator = new FixedStepSimulator(rocketConfig);
    simulator.ignite();
    const initialAngle = simulator.state.angle;
    simulator.controls = { ...createControlState(), turnRight: true };
    // 按住约 0.2s 实时（航程节奏下约 1s 物理时间）
    for (let frame = 0; frame < 12; frame += 1) simulator.update(1 / 60);
    simulator.controls = createControlState();
    // 松开后让角速度自然衰减完毕
    for (let frame = 0; frame < 120; frame += 1) simulator.update(1 / 60);

    const delta = initialAngle - simulator.state.angle;
    expect(delta).toBeGreaterThan(0.02);
    expect(delta).toBeLessThan(0.3);
  });

  test("油门以缓慢速率渐变以便精准控制", () => {
    const simulator = new FixedStepSimulator(rocketConfig);
    simulator.ignite();
    simulator.controls = { ...createControlState(), throttleDown: true };
    // 按住约 0.2s 实时（约 1s 物理时间）
    for (let frame = 0; frame < 12; frame += 1) simulator.update(1 / 60);

    expect(simulator.state.throttle).toBeGreaterThan(0.7);
    expect(simulator.state.throttle).toBeLessThan(0.95);
  });

  test("时间倍率按 1/2/4/16/64 阶梯循环", () => {
    const simulator = new FixedStepSimulator(rocketConfig);

    expect(simulator.cycleTimeScale()).toBe(2);
    expect(simulator.cycleTimeScale()).toBe(4);
    expect(simulator.cycleTimeScale()).toBe(16);
    expect(simulator.cycleTimeScale()).toBe(64);
    expect(simulator.cycleTimeScale()).toBe(1);
  });

  test("重新发射会恢复一倍速", () => {
    const simulator = new FixedStepSimulator(rocketConfig);
    simulator.cycleTimeScale();
    simulator.cycleTimeScale();

    simulator.restart();

    expect(simulator.timeScale).toBe(1);
  });

  test("暂停时只响应退出暂停键", () => {
    expect(acceptsFlightKeyWhilePaused("Escape")).toBe(true);
    expect(acceptsFlightKeyWhilePaused("Space")).toBe(false);
    expect(acceptsFlightKeyWhilePaused("ArrowUp")).toBe(false);
    expect(acceptsFlightKeyWhilePaused("KeyA")).toBe(false);
  });

  test("已解锁玩家可以直接进入稳定自由轨道", () => {
    const simulator = new FixedStepSimulator(rocketConfig);

    simulator.enterFreeFlight();

    expect(simulator.state.currentStage).toBe(2);
    expect(simulator.state.altitude).toBeCloseTo(150_000, 2);
    expect(simulator.state.orbit.stable).toBe(true);
  });

  test("检查点恢复会连同飞行时间一起回滚，保持月球相位一致", () => {
    const simulator = new FixedStepSimulator(rocketConfig);
    simulator.enterFreeFlight();

    for (let frame = 0; frame < 60; frame += 1) simulator.update(1 / 60);

    expect(simulator.state.elapsed).toBeGreaterThan(0);

    simulator.recover();

    expect(simulator.state.elapsed).toBe(0);
  });

  test("首次按下点火键会以满推力离开发射台", () => {
    const simulator = new FixedStepSimulator(rocketConfig);

    simulator.activateStage();
    for (let frame = 0; frame < 120; frame += 1) simulator.update(1 / 60);

    expect(simulator.state.ignited).toBe(true);
    expect(simulator.state.throttle).toBe(1);
    expect(simulator.state.altitude).toBeGreaterThan(0);
  });

  test("重新发射会重置 freeFlight 并恢复到 READY", () => {
    const simulator = new FixedStepSimulator(rocketConfig);
    simulator.enterFreeFlight();

    expect(simulator.mission.freeFlight).toBe(true);

    simulator.restart();

    expect(simulator.mission.freeFlight).toBe(false);
    expect(simulator.mission.phase).toBe("READY");
  });
});
