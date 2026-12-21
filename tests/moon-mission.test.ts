import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { shortestAngleDifference, shouldStage } from "../src/game/autopilot";
import { FixedStepSimulator } from "../src/game/simulator";
import { EARTH, MOON, MOON_SOI_RADIUS, moonPosition } from "../src/simulation/physics";
import type { Vector2 } from "../src/simulation/types";

// —— 地月全程自主探针：发射→入轨→等待相位窗口→TLI→SOI 捕获→动力下降→月面接地 ——
// 该测试用真实控制通路（自动驾驶 + 手动键控语义）驱动模拟器，暴露全流程问题。

function wrapAngle(angle: number): number {
  const w = angle % (2 * Math.PI);
  return w > Math.PI ? w - 2 * Math.PI : w < -Math.PI ? w + 2 * Math.PI : w;
}

function moonVelocity(time: number): Vector2 {
  const angle = MOON.initialAngle + MOON.angularSpeed * time;
  const speed = MOON.angularSpeed * MOON.orbitRadius;
  return { x: -Math.sin(angle) * speed, y: Math.cos(angle) * speed };
}

function magnitude(v: Vector2): number {
  return Math.hypot(v.x, v.y);
}

/** 手动语义的姿态环：按住 ←/→ 使角速度逼近期望值 */
function steerTowards(sim: FixedStepSimulator, targetAngle: number): void {
  const diff = shortestAngleDifference(sim.state.angle, targetAngle);
  const desiredOmega = Math.max(-0.16, Math.min(0.16, diff * 0.6));
  sim.controls.turnLeft = sim.state.angularVelocity < desiredOmega - 0.004;
  sim.controls.turnRight = sim.state.angularVelocity > desiredOmega + 0.004;
}

/** 手动语义的油门环：按住 ↑/↓ 逼近目标油门 */
function throttleTowards(sim: FixedStepSimulator, target: number): void {
  sim.controls.throttleUp = sim.state.throttle < target - 0.01;
  sim.controls.throttleDown = sim.state.throttle > target + 0.01;
}

test("地月全程：发射→入轨→奔月→月面软着陆", { timeout: 240_000 }, () => {
  const sim = new FixedStepSimulator(rocketConfig);
  const issues: string[] = [];
  const log: string[] = [];
  const note = (msg: string) => log.push(`[t=${sim.state.elapsed.toFixed(0)}s] ${msg}`);

  // —— 第 1 段：自动驾驶发射入轨（玩家确认分级） ——
  sim.controls.autopilot = true;
  sim.ignite();
  const staged = new Set<number>();
  for (let frame = 0; frame < 120_000 && !sim.state.orbit.stable; frame += 1) {
    const stage = sim.state.currentStage;
    if (shouldStage(stage, sim.state.altitude) && !staged.has(stage)) {
      staged.add(stage);
      sim.activateStage();
      sim.activateStage();
      note(`分级 ${stage} → ${sim.state.currentStage}`);
    }
    sim.update(1 / 60);
    if (sim.state.crashed) break;
  }
  expect(sim.state.crashed, "发射段坠毁").toBe(false);
  expect(sim.state.orbit.stable, "未能进入稳定轨道").toBe(true);
  note(`入轨 apo=${(sim.state.orbit.apoapsis / 1000).toFixed(0)}km peri=${(sim.state.orbit.periapsis / 1000).toFixed(0)}km`);

  // 入轨方向诊断：角动量符号应与月球公转方向一致（同为顺时针）
  const h = sim.state.position.x * sim.state.velocity.y - sim.state.position.y * sim.state.velocity.x;
  if (Math.sign(h) !== Math.sign(MOON.angularSpeed)) {
    issues.push(`轨道方向与月球公转方向相反（h=${h.toExponential(2)}，月球ω=${MOON.angularSpeed.toExponential(2)}），地月转移为迎头交会`);
  }

  // 模拟 main.ts 达成稳定轨道后解锁自由飞行
  sim.mission.unlockFreeFlight();
  sim.controls.autopilot = false;
  sim.controls = { ...sim.controls, turnLeft: false, turnRight: false, throttleUp: false, throttleDown: false };

  // 先把油门收回零，避免入轨时残留油门在高倍率下持续加速
  let shutdownFrames = 0;
  while (sim.state.throttle > 0 && shutdownFrames < 3_000) {
    sim.controls.throttleUp = false;
    sim.controls.throttleDown = true;
    sim.update(1 / 60);
    shutdownFrames += 1;
  }
  sim.controls.throttleDown = false;
  expect(sim.state.throttle, "入轨后未能收回油门").toBe(0);

  // —— 第 2 段：等待奔月相位窗口 ——
  const phaseError = (): number => {
    const r1 = magnitude(sim.state.position);
    const a = (r1 + MOON.orbitRadius) / 2;
    const transferTime = Math.PI * Math.sqrt(a ** 3 / EARTH.mu);
    const rocketAngle = Math.atan2(sim.state.position.y, sim.state.position.x);
    const moonAtArrival = MOON.initialAngle + MOON.angularSpeed * (sim.state.elapsed + transferTime);
    return wrapAngle(moonAtArrival - (rocketAngle + Math.PI));
  };

  sim.timeScale = 64;
  let coastFrames = 0;
  while (Math.abs(phaseError()) > 0.12 && coastFrames < 40_000) {
    throttleTowards(sim, 0);
    sim.update(1 / 60);
    coastFrames += 1;
    if (sim.state.crashed) break;
  }
  expect(sim.state.crashed, "等待窗口期间坠毁").toBe(false);
  expect(Math.abs(phaseError()), "未等到奔月相位窗口").toBeLessThanOrEqual(0.12);
  note(`接近窗口 phaseError=${phaseError().toFixed(3)}`);

  // 精确逼近窗口：1× 下预对准顺行方向
  sim.timeScale = 1;
  let alignFrames = 0;
  while (Math.abs(phaseError()) > 0.02 && alignFrames < 30_000) {
    const prograde = Math.atan2(sim.state.velocity.y, sim.state.velocity.x);
    steerTowards(sim, prograde);
    throttleTowards(sim, 0);
    sim.update(1 / 60);
    alignFrames += 1;
  }
  note(`窗口到达 phaseError=${phaseError().toFixed(3)}`);

  // —— 第 3 段：TLI 点火，将远地点抬升至月球轨道半径 ——
  const apoapsisTargetAltitude = MOON.orbitRadius * 0.99 - EARTH.radius;
  let burnFrames = 0;
  while (sim.state.orbit.apoapsis < apoapsisTargetAltitude && burnFrames < 40_000) {
    const prograde = Math.atan2(sim.state.velocity.y, sim.state.velocity.x);
    steerTowards(sim, prograde);
    throttleTowards(sim, 1);
    sim.update(1 / 60);
    burnFrames += 1;
    if (sim.state.crashed) break;
  }
  throttleTowards(sim, 0);
  expect(sim.state.orbit.apoapsis, "TLI 未能抬升远地点").toBeGreaterThanOrEqual(apoapsisTargetAltitude);
  note(`TLI 完成 apo=${(sim.state.orbit.apoapsis / 1e6).toFixed(2)}Mm 速度=${magnitude(sim.state.velocity).toFixed(0)}m/s`);

  // —— 第 4 段：滑行至月球 SOI ——
  const distanceToMoonCenter = (): number => {
    const moon = moonPosition(sim.state.elapsed);
    return Math.hypot(sim.state.position.x - moon.x, sim.state.position.y - moon.y);
  };
  let cruiseFrames = 0;
  let minMoonDistance = Number.POSITIVE_INFINITY;
  let minMoonDistanceTime = 0;
  while (distanceToMoonCenter() > MOON_SOI_RADIUS * 0.95 && cruiseFrames < 120_000) {
    throttleTowards(sim, 0);
    sim.controls.turnLeft = false;
    sim.controls.turnRight = false;
    const dist = distanceToMoonCenter();
    if (dist < minMoonDistance) {
      minMoonDistance = dist;
      minMoonDistanceTime = sim.state.elapsed;
    }
    sim.timeScale = dist > MOON_SOI_RADIUS * 2 ? 64 : 16;
    sim.update(1 / 60);
    cruiseFrames += 1;
    if (sim.state.crashed) {
      issues.push(`滑行段意外坠毁 alt=${(sim.state.altitude / 1000).toFixed(0)}km distMoon=${(dist / 1000).toFixed(0)}km`);
      break;
    }
    if (!Number.isFinite(sim.state.altitude)) {
      issues.push("滑行段出现非有限高度");
      break;
    }
  }
  expect(sim.state.crashed, "滑行段坠毁").toBe(false);
  note(`巡航最近月心距=${(minMoonDistance / 1000).toFixed(0)}km @t=${minMoonDistanceTime.toFixed(0)}s，结束距离=${(distanceToMoonCenter() / 1e6).toFixed(1)}Mm`);
  console.log(log.join("\n"));
  expect(distanceToMoonCenter(), "未能进入月球 SOI").toBeLessThanOrEqual(MOON_SOI_RADIUS);
  {
    const relV = { x: sim.state.velocity.x - moonVelocity(sim.state.elapsed).x, y: sim.state.velocity.y - moonVelocity(sim.state.elapsed).y };
    note(`进入 SOI 相对速度=${magnitude(relV).toFixed(0)}m/s`);
    // 缩距地月系下尾追交会的物理下限约 1.3km/s，叠加月球引力加速后 3–4km/s 属正常；超过 5km/s 才说明交会几何异常
    if (magnitude(relV) > 5_000) {
      issues.push(`SOI 进入相对速度异常（${magnitude(relV).toFixed(0)} m/s），疑似迎头交会或相位窗口失效`);
    }
  }

  // —— 第 5 段：动力下降与软着陆 ——
  sim.timeScale = 1;
  const stageThrust = rocketConfig.stages[sim.state.currentStage]!.thrust;
  let landingFrames = 0;
  let lastRelSpeed = Number.POSITIVE_INFINITY;
  let lastMoonAltitude = Number.POSITIVE_INFINITY;
  let touched = false;
  while (landingFrames < 600_000) {
    const moon = moonPosition(sim.state.elapsed);
    const rel = { x: sim.state.position.x - moon.x, y: sim.state.position.y - moon.y };
    const relV = {
      x: sim.state.velocity.x - moonVelocity(sim.state.elapsed).x,
      y: sim.state.velocity.y - moonVelocity(sim.state.elapsed).y
    };
    const moonAltitude = magnitude(rel) - MOON.radius;
    const relSpeed = magnitude(relV);
    const up = { x: rel.x / magnitude(rel), y: rel.y / magnitude(rel) };
    const verticalSpeed = relV.x * up.x + relV.y * up.y;
    lastRelSpeed = relSpeed;
    lastMoonAltitude = moonAltitude;

    if (sim.state.crashed) {
      touched = true;
      break;
    }
    if (sim.state.landed) {
      touched = true;
      note(`软着陆 relSpeed=${relSpeed.toFixed(1)}m/s vVert=${verticalSpeed.toFixed(1)}m/s`);
      break;
    }

    const gravityMoon = MOON.mu / ((moonAltitude + MOON.radius) ** 2);
    const aEff = 0.5 * (stageThrust / sim.state.mass);
    // 目标下降速度（纯径向，同时抑制切向漂移）：远处允许快降，近面按保守刹车剖面收敛到 3 m/s
    // 手动探针的转向/油门爬坡滞后于产品闭环，剖面系数比产品 descentPlan（0.55）更保守
    const targetDescent = Math.min(3_000, Math.max(3, 0.35 * Math.sqrt(2 * aEff * Math.max(moonAltitude - 25, 0))));
    // 高空段加速仿真，近面回到 1× 保证控制精度
    sim.timeScale = moonAltitude > 1_200_000 ? 64 : moonAltitude > 200_000 ? 16 : moonAltitude > 40_000 ? 4 : 1;
    const desiredV = { x: -up.x * targetDescent, y: -up.y * targetDescent };
    const error = { x: desiredV.x - relV.x, y: desiredV.y - relV.y };
    const errMag = magnitude(error);
    const hover = (sim.state.mass * gravityMoon) / stageThrust;
    if (moonAltitude < 5_000) {
      // 末端进近：限幅下降速度并禁止向下推力，
      // 避免手动转向限速下误差矢量翻转导致姿态来回翻腾
      const d = Math.min(60, targetDescent);
      const desiredTerm = { x: -up.x * d, y: -up.y * d };
      const errTerm = { x: desiredTerm.x - relV.x, y: desiredTerm.y - relV.y };
      if (errTerm.x * up.x + errTerm.y * up.y <= 0) {
        // 需要加速下降：交给月球重力，保持指向法向不翻转
        steerTowards(sim, Math.atan2(up.y, up.x));
        throttleTowards(sim, 0);
      } else {
        const dir = Math.atan2(errTerm.y, errTerm.x);
        steerTowards(sim, dir);
        const aligned = Math.cos(shortestAngleDifference(sim.state.angle, dir)) > 0.86;
        throttleTowards(sim, aligned ? Math.min(0.85, hover + magnitude(errTerm) * 0.08) : 0);
      }
      sim.update(1 / 60);
      landingFrames += 1;
      continue;
    }
    const thrustDir = Math.atan2(error.y, error.x);
    steerTowards(sim, thrustDir);
    // 仅在推力方向与需求大致对齐时才加油，避免转向期间反向加速
    const alignment = Math.cos(shortestAngleDifference(sim.state.angle, thrustDir));
    if (alignment > 0.86) {
      throttleTowards(sim, Math.min(0.85, hover + errMag * 0.08));
    } else {
      throttleTowards(sim, 0);
    }
    sim.update(1 / 60);
    landingFrames += 1;
  }

  note(`着陆循环结束 touched=${touched} landed=${sim.state.landed} crashed=${sim.state.crashed} relSpeed=${lastRelSpeed.toFixed(1)} moonAlt=${lastMoonAltitude.toFixed(1)}`);
  if (sim.state.crashed) {
    issues.push(`未能软着陆，接触月面时被判定为坠毁（relSpeed=${lastRelSpeed.toFixed(1)} m/s）`);
  }
  if (!touched) {
    issues.push(`未能接触月面 moonAlt=${(lastMoonAltitude / 1000).toFixed(1)}km relSpeed=${lastRelSpeed.toFixed(0)}m/s`);
  }

  // 输出诊断
  console.log(log.join("\n"));
  if (issues.length > 0) console.log("发现问题：\n" + issues.map((s, i) => `${i + 1}. ${s}`).join("\n"));

  expect(touched, "全程未能到达月面").toBe(true);
  expect(sim.state.landed, "未能软着陆（被判定坠毁）").toBe(true);
  expect(issues, issues.join("；")).toEqual([]);

  // 着陆后仿真冻结：持续按住油门/姿态键不得改变任何飞行状态
  sim.controls.throttleUp = true;
  sim.controls.turnLeft = true;
  const frozen = sim.state;
  for (let i = 0; i < 240; i += 1) sim.update(1 / 60);
  expect(sim.state, "着陆后状态仍在变化").toBe(frozen);
  expect(sim.state.throttle, "着陆后油门被控制环抬升").toBe(0);
});
