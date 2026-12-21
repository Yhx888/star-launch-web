import { AUTOPILOT_THROTTLE_CAP, MoonMissionAutopilot, shortestAngleDifference, THROTTLE_RATE } from "./autopilot";
import { createControlState } from "./controls";
import { MissionController } from "./mission";
import { createInitialFlightState, massForStage, predictFlightPath, separateStage, stepFlight } from "../simulation/flight";
import { circularOrbitSpeed, orbitalElements } from "../simulation/orbit";
import { EARTH, MOON, MOON_SOI_RADIUS } from "../simulation/physics";
import type { ControlInput, FlightPhase, FlightState, RocketConfig, Vector2 } from "../simulation/types";

const FIXED_DT = 1 / 120;
// 发射段以三倍速推进，短按仍需保持小幅可控。
const MANUAL_TORQUE = 0.15;
const MANUAL_THROTTLE_RATE = 0.18;
const AUTOPILOT_TORQUE = 4.5;
// 从点火到稳定入轨固定使用 3× 航程节奏（AGENTS.md 3.1），缩短等待但不改变 SI 物理
const ACTIVE_FLIGHT_RATE = 3;

export class FixedStepSimulator {
  state: FlightState;
  controls: ControlInput = createControlState();
  paused = false;
  timeScale = 1;
  readonly mission: MissionController;
  readonly moonAutopilot: MoonMissionAutopilot;
  private accumulator = 0;
  private previousPhase: FlightPhase = "READY";
  private prevAutopilot = false;

  constructor(readonly config: RocketConfig) {
    this.state = createInitialFlightState(config);
    this.mission = new MissionController(this.state);
    this.moonAutopilot = new MoonMissionAutopilot(config);
  }

  snapshot() {
    return {
      state: structuredClone(this.state), controls: { ...this.controls }, paused: this.paused,
      timeScale: this.timeScale, accumulator: this.accumulator, previousPhase: this.previousPhase,
      prevAutopilot: this.prevAutopilot, pilotPhase: this.moonAutopilot.phase, mission: this.mission.snapshot()
    };
  }

  restore(snapshot: ReturnType<FixedStepSimulator["snapshot"]>): void {
    const copy = structuredClone(snapshot);
    // 逃逸轨道的正无穷在 JSON 往返后变为 null，按原始位置与速度还原根数。
    for (const state of [copy.state, copy.mission.checkpoint]) {
      if (state.orbit.apoapsis === null) state.orbit = orbitalElements(state);
    }
    this.state = copy.state;
    this.controls = copy.controls;
    this.paused = copy.paused;
    this.timeScale = copy.timeScale;
    this.accumulator = copy.accumulator;
    this.previousPhase = copy.previousPhase;
    this.prevAutopilot = copy.prevAutopilot;
    this.moonAutopilot.phase = copy.pilotPhase;
    this.mission.restore(copy.mission);
  }

  get effectiveTimeScale(): number {
    return this.mission.freeFlight ? this.timeScale : ACTIVE_FLIGHT_RATE;
  }

  ignite(): void {
    this.state = { ...this.state, ignited: true, throttle: 1 };
  }

  activateStage(): void {
    if (this.state.landed || this.paused) return;
    if (!this.state.ignited) {
      this.ignite();
      return;
    }
    this.state = separateStage(this.state, this.config);
    this.mission.update(this.state);
  }

  restart(): void {
    this.state = createInitialFlightState(this.config);
    this.controls = createControlState();
    this.accumulator = 0;
    this.timeScale = 1;
    this.paused = false;
    this.previousPhase = "READY";
    this.prevAutopilot = false;
    this.moonAutopilot.phase = "ASCENT";
    this.mission.freeFlight = false;
    this.mission.update(this.state);
    this.mission.saveCheckpoint(this.state);
  }

  enterFreeFlight(): void {
    const altitude = 150_000;
    const radius = EARTH.radius + altitude;
    const position = { x: 0, y: radius };
    const velocity = { x: circularOrbitSpeed(radius), y: 0 };
    const currentStage = this.config.stages.length - 1;
    const mass = massForStage(this.config, currentStage);
    this.state = {
      ...createInitialFlightState(this.config),
      position,
      velocity,
      angle: 0,
      angularVelocity: 0,
      altitude,
      currentStage,
      mass,
      initialMass: mass,
      orbit: orbitalElements({ position, velocity })
    };
    this.accumulator = 0;
    this.timeScale = 1;
    this.mission.freeFlight = true;
    this.mission.update(this.state);
    this.mission.saveCheckpoint(this.state);
    this.moonAutopilot.sync(this.state);
  }

  recover(): void {
    this.state = this.mission.recover(this.state);
    this.timeScale = 1;
    this.accumulator = 0;
    this.moonAutopilot.sync(this.state);
  }

  cycleTimeScale(): number {
    const ladder = [1, 2, 4, 16, 64];
    const index = ladder.indexOf(this.timeScale);
    this.timeScale = ladder[(index + 1) % ladder.length] ?? 1;
    return this.timeScale;
  }

  predictForward(horizon: number, dt: number): Vector2[] {
    return predictFlightPath(this.state, this.config, horizon, dt);
  }

  update(frameDelta: number): void {
    if (this.paused || !Number.isFinite(frameDelta) || frameDelta <= 0) return;
    // 月面软着陆后冻结仿真：不再响应油门/姿态输入，避免 HUD 与着陆状态矛盾；恢复/重发仍可用
    if (this.state.landed) {
      this.moonAutopilot.phase = "LANDED";
      return;
    }
    // 在计入本帧前退出自动加速，避免接管的第一个按键被放大 64 倍。
    if (this.prevAutopilot && !this.controls.autopilot) this.timeScale = 1;
    this.accumulator += Math.min(frameDelta, 0.1) * this.effectiveTimeScale;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 1_200) {
      const wasThrusting = this.state.throttle > 0;
      this.applyControls(FIXED_DT);
      this.state = stepFlight(this.state, this.config, FIXED_DT);
      const phase = this.mission.update(this.state);
      // 入轨瞬间仍可能有余推力，关机后的稳定轨道更适合用作恢复点。
      const shutdown = wasThrusting && this.state.throttle === 0 && this.state.orbit.stable
        && this.state.orbit.apoapsis + EARTH.radius < MOON.orbitRadius - MOON_SOI_RADIUS;
      const milestone = phase !== this.previousPhase && ["STAGE_1", "SPACE", "INSERTION", "ORBIT"].includes(phase);
      if (!this.state.crashed && !this.state.landed && (shutdown || milestone)) {
        this.mission.saveCheckpoint(this.state);
      }
      this.previousPhase = phase;
      this.accumulator -= FIXED_DT;
      steps += 1;
      // 着陆瞬间终止本帧剩余步进，避免控制环在冻结状态上残留油门
      if (this.state.landed || this.state.crashed) break;
    }
    if (this.state.landed) this.moonAutopilot.phase = "LANDED";
    if (this.state.orbit.stable && !this.state.crashed && !this.mission.freeFlight) this.mission.unlockFreeFlight();
  }

  private applyControls(dt: number): void {
    if (this.controls.autopilot) {
      // 开启瞬间从当前飞行状态推断相位，避免沿用上一次任务的残留相位
      if (!this.prevAutopilot) this.moonAutopilot.sync(this.state);
      this.prevAutopilot = true;
      const plan = this.moonAutopilot.plan(this.state);
      if (plan.stage) {
        this.activateStage();
        this.activateStage();
      } else if (plan.ignite && !this.state.ignited) {
        this.ignite();
      }
      // 自由飞行阶段由自动驾驶接管时间倍率，入轨前保持航程节奏
      if (this.mission.freeFlight) this.timeScale = plan.timeScale;

      let angularVelocity = this.state.angularVelocity;
      let throttle = this.state.throttle;
      const difference = shortestAngleDifference(this.state.angle, plan.targetAngle);
      const targetAngularVelocity = difference * 0.8;
      const torque = (targetAngularVelocity - angularVelocity) * 3.0;
      angularVelocity += Math.max(-AUTOPILOT_TORQUE * dt, Math.min(AUTOPILOT_TORQUE * dt, torque * dt));
      throttle += Math.max(-THROTTLE_RATE * dt, Math.min(THROTTLE_RATE * dt, plan.throttle - throttle));
      this.state = {
        ...this.state,
        angularVelocity,
        throttle: Math.min(AUTOPILOT_THROTTLE_CAP, Math.max(0, throttle))
      };
      return;
    }

    this.prevAutopilot = false;
    let angularVelocity = this.state.angularVelocity;
    let throttle = this.state.throttle;
    const turnAxis = Number(this.controls.turnLeft) - Number(this.controls.turnRight);
    const throttleAxis = Number(this.controls.throttleUp) - Number(this.controls.throttleDown);
    angularVelocity += turnAxis * MANUAL_TORQUE * dt;
    // 轨道级推重比高，降落时需能迅速结束制动，避免收油期间重新升空。
    const rate = this.mission.freeFlight && throttleAxis < 0 ? THROTTLE_RATE : MANUAL_THROTTLE_RATE;
    throttle += throttleAxis * rate * dt;

    this.state = {
      ...this.state,
      angularVelocity,
      throttle: Math.min(1, Math.max(0, throttle))
    };
  }
}
