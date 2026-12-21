import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { MoonMissionAutopilot } from "../src/game/autopilot";
import { FixedStepSimulator } from "../src/game/simulator";
import { createInitialFlightState } from "../src/simulation/flight";
import { EARTH, MOON_SOI_RADIUS, distanceToMoonSurface, moonPosition, moonVelocity } from "../src/simulation/physics";

// —— 地月全程自动驾驶：开启后应自动完成点火、分级、入轨、奔月窗口、TLI、巡航、动力下降与月面软着陆 ——

test("自动驾驶相位机能根据飞行状态推断当前相位", () => {
  const autopilot = new MoonMissionAutopilot(rocketConfig);
  const base = createInitialFlightState(rocketConfig);

  autopilot.sync(base);
  expect(autopilot.phase).toBe("ASCENT");

  const radius = EARTH.radius + 150_000;
  const orbitState = {
    ...base,
    ignited: true,
    currentStage: 2,
    altitude: 150_000,
    position: { x: 0, y: radius },
    velocity: { x: Math.sqrt(EARTH.mu / radius), y: 0 },
    orbit: { ...base.orbit, apoapsis: 150_000, periapsis: 150_000, eccentricity: 0.001, stable: true }
  };
  autopilot.sync({ ...orbitState, throttle: 0.6 });
  expect(autopilot.phase).toBe("SHUTDOWN");
  autopilot.sync({ ...orbitState, throttle: 0 });
  expect(autopilot.phase).toBe("WAIT");

  const moon = moonPosition(0);
  autopilot.sync({
    ...orbitState,
    throttle: 0,
    position: { x: moon.x - MOON_SOI_RADIUS * 0.5, y: moon.y },
    velocity: { x: 0, y: 0 },
    orbit: { ...base.orbit, stable: false }
  });
  expect(autopilot.phase).toBe("DESCENT");

  autopilot.sync({ ...base, landed: true });
  expect(autopilot.phase).toBe("LANDED");
});

test("首次入轨后关机滑行，不再反复点火抵消径向运动", () => {
  const sim = new FixedStepSimulator(rocketConfig);
  sim.controls.autopilot = true;
  let peak = 0;
  for (let frame = 0; frame < 4_000 && !sim.state.orbit.stable; frame++) {
    sim.update(1 / 60);
    peak = Math.max(peak, sim.state.throttle);
  }
  expect(sim.state.orbit.stable).toBe(true);
  sim.mission.unlockFreeFlight();
  for (let frame = 0; frame < 90; frame++) sim.update(1 / 60);
  expect(sim.moonAutopilot.phase).toBe("WAIT");
  expect(sim.state.throttle).toBe(0);
  expect(sim.state.orbit.periapsis).toBeGreaterThan(130_000);
  expect(peak).toBeLessThanOrEqual(0.85);
  const estimate = sim.moonAutopilot.waitSeconds(sim.state);
  expect(estimate).toBeGreaterThan(75);
  expect(estimate).toBeLessThan(90);
  for (let frame = 0; frame < 60; frame++) sim.update(1 / 60);
  expect(estimate - sim.moonAutopilot.waitSeconds(sim.state)).toBeCloseTo(1, 1);
});

test("高倍率巡航中手动接管先回到实时速度，收油能在两秒内完成", () => {
  const sim = new FixedStepSimulator(rocketConfig);
  sim.enterFreeFlight();
  sim.controls.autopilot = true;
  sim.update(1 / 60);
  expect(sim.effectiveTimeScale).toBe(64);
  sim.controls.autopilot = false;
  sim.ignite();
  sim.controls.throttleDown = true;
  const start = sim.state.elapsed;
  for (let frame = 0; frame < 120; frame++) sim.update(1 / 60);
  expect(sim.state.elapsed - start).toBeCloseTo(2, 2);
  expect(sim.state.throttle).toBe(0);
});

test("开启自动驾驶后无需任何手动操作即可完成地月全程", { timeout: 240_000 }, () => {
  const sim = new FixedStepSimulator(rocketConfig);
  sim.controls.autopilot = true;

  const seenPhases = new Set<string>();
  let approachSpeed = Infinity;
  let frame = 0;
  for (; frame < 900_000 && !sim.state.landed; frame += 1) {
    seenPhases.add(sim.moonAutopilot.phase);
    // 模拟 main.ts：达成稳定轨道后解锁自由飞行，自动驾驶随后才能管理时间倍率
    if (sim.state.orbit.stable && !sim.mission.freeFlight) sim.mission.unlockFreeFlight();
    if (sim.moonAutopilot.phase === "DESCENT" && distanceToMoonSurface(sim.state.position, sim.state.elapsed) < 1) {
      const moonV = moonVelocity(sim.state.elapsed);
      approachSpeed = Math.hypot(sim.state.velocity.x - moonV.x, sim.state.velocity.y - moonV.y);
    }
    sim.update(1 / 60);
    if (sim.state.crashed) break;
  }

  expect(sim.state.crashed, JSON.stringify({
    phase: sim.moonAutopilot.phase,
    elapsed: sim.state.elapsed,
    altitude: sim.state.altitude,
    stage: sim.state.currentStage
  })).toBe(false);
  expect(sim.state.landed, `未着陆 phase=${sim.moonAutopilot.phase} alt=${(sim.state.altitude / 1000).toFixed(0)}km`).toBe(true);
  expect(sim.state.currentStage, "分级未自动完成").toBe(2);
  expect(approachSpeed, "吸附月面之前已减速").toBeLessThan(5);
  expect(sim.controls.autopilot, "自动驾驶被意外关闭").toBe(true);
  for (const phase of ["ASCENT", "WAIT", "TLI", "CRUISE", "DESCENT"]) {
    expect(seenPhases.has(phase), `未经历相位 ${phase}，实际：${[...seenPhases].join(",")}`).toBe(true);
  }

  // 玩家真实等待时间预算：地月全程不得超过 5 分钟（60fps × 300s = 18000 帧）
  expect(frame, `全程真实耗时 ${(frame / 60).toFixed(0)}s 超过 5 分钟预算`).toBeLessThanOrEqual(18_000);

  // 着陆后再推进一帧：相位机必须转入 LANDED，供阶段指引显示着陆成功
  sim.update(1 / 60);
  expect(sim.moonAutopilot.phase).toBe("LANDED");
  sim.activateStage();
  expect(sim.state.ignited).toBe(false);
  expect(sim.state.throttle).toBe(0);
  sim.recover();
  expect(sim.state.landed).toBe(false);
  expect(sim.state.altitude).toBeLessThan(200_000);
  expect(sim.state.orbit.stable).toBe(true);
  expect(sim.state.throttle).toBe(0);
});
