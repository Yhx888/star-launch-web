import { massForStage } from "../simulation/flight";
import { orbitalElements } from "../simulation/orbit";
import { EARTH } from "../simulation/physics";
import { relativeMotion } from "../simulation/world";
import { FIXED_DT } from "./clock";
import { FLIGHT_PHASES, type FlightState, type RocketConfig } from "../simulation/types";
import { isFlightKey, type FlightKey } from "./controls";
import { PILOT_PHASES } from "./autopilot";
import { TIME_SCALES, type FixedStepSimulator } from "./simulator";

type Snapshot = ReturnType<FixedStepSimulator["snapshot"]>;
type Action = { code: FlightKey; pressed: boolean } | { delta: number; frames: number };
export interface FlightRecording {
  version: 1;
  vehicle: string;
  initial: Snapshot;
  actions: Action[];
}

export const RECORD_LIMIT = 120_000;

// 只比较影响仿真的配置。重命名或更换配色不应使历史记录失效。
export function vehicleId(config: RocketConfig): string {
  return JSON.stringify([config.payloadMass, ...config.stages.map(s =>
    [s.wetMass, s.thrust, s.dragCoefficient, s.referenceArea])]);
}

function validFlight(state: FlightState, config: RocketConfig): boolean {
  if (!state?.position || !state.velocity || !state.orbit || !Number.isInteger(state.currentStage)
    || !config.stages[state.currentStage] || state.mass !== massForStage(config, state.currentStage)
    || ![state.position.x, state.position.y, state.velocity.x, state.velocity.y, state.elapsed,
      state.initialMass, state.altitude, state.acceleration, state.dynamicPressure, state.prevRadialVel,
      state.angle, state.angularVelocity, state.throttle].every(Number.isFinite)
    || state.elapsed < 0 || state.elapsed + FIXED_DT === state.elapsed
    || state.dynamicPressure < 0 || state.acceleration < 0 || state.throttle < 0 || state.throttle > 1
    || (state.initialMass !== massForStage(config, 0) &&
      !(state.currentStage === config.stages.length - 1 && state.initialMass === state.mass))
    || ![state.ignited, state.crashed, state.landed].every(v => typeof v === "boolean")) return false;
  if (state.crashed || state.impact !== (state.landed ? "moon" : undefined)) return false;
  if (state.gravityModel !== undefined && state.gravityModel !== "patched" && state.gravityModel !== "perturbed") return false;
  const lunar = relativeMotion(state, "moon");
  if (state.altitude < -1e-5 || lunar.gap < -1e-5) return false;
  if (state.landed && (state.ignited || state.throttle !== 0 || lunar.gap > 1e-3 || lunar.speed > 1e-5)) return false;
  const height = Math.hypot(state.position.x, state.position.y) - EARTH.radius;
  if (!Number.isFinite(height) || Math.abs(height - state.altitude) > 1e-5) return false;
  const expected = orbitalElements(state);
  if (!Number.isFinite(expected.eccentricity) || !Number.isFinite(expected.periapsis)) return false;
  // 只有逃逸轨道的两个无穷值会在 JSON 往返后变为 null。
  return expected.stable === state.orbit.stable &&
    (["apoapsis", "periapsis", "semiMajorAxis", "eccentricity"] as const).every(key => {
      const actual = state.orbit[key];
      if (expected[key] === Infinity) return actual === Infinity || actual === null;
      return Number.isFinite(actual) && Math.abs(actual - expected[key]) <= 1e-8 * Math.max(1, Math.abs(expected[key]));
    });
}

function validSnapshot(s: Snapshot, config: RocketConfig): boolean {
  return !!s?.mission && !!s.controls && validFlight(s.state, config) && validFlight(s.mission.checkpoint, config)
    && !s.mission.checkpoint.landed && s.mission.checkpoint.elapsed <= s.state.elapsed
    && (s.mission.checkpoint.gravityModel ?? "perturbed") === (s.state.gravityModel ?? "perturbed")
    && [s.controls.autopilot, s.controls.throttleDown, s.controls.throttleUp, s.controls.turnLeft, s.controls.turnRight,
      s.mission.freeFlight, s.prevAutopilot, s.paused].every(v => typeof v === "boolean")
    && FLIGHT_PHASES.includes(s.previousPhase) && FLIGHT_PHASES.includes(s.mission.phase)
    && PILOT_PHASES.includes(s.pilotPhase) && TIME_SCALES.includes(s.timeScale)
    && Number.isFinite(s.accumulator) && s.accumulator >= 0 && s.accumulator <= 6.41;
}

export function readRecording(input: unknown, config: RocketConfig): Pick<FlightRecording, "initial" | "actions"> {
  if (!input || typeof input !== "object") throw new Error("飞行记录无效");
  const tape = input as Partial<FlightRecording>;
  // 旧版没有版本与火箭标识，仍须通过完整快照和指令校验。
  if ("version" in tape || "vehicle" in tape) {
    if (tape.version !== 1) throw new Error("不支持的回放版本");
    if (tape.vehicle !== vehicleId(config)) throw new Error("回放与火箭配置不匹配");
  }
  if (!tape.initial || !validSnapshot(tape.initial, config)) throw new Error("回放快照无效");
  if (!Array.isArray(tape.actions) || tape.actions.length > RECORD_LIMIT) throw new Error("回放指令表无效");
  let frames = 0;
  for (const action of tape.actions) {
    if (!action || typeof action !== "object") throw new Error("回放指令无效");
    if ("code" in action) {
      if (!isFlightKey(action.code) || typeof action.pressed !== "boolean" || "frames" in action || "delta" in action)
        throw new Error("回放按键指令无效");
    } else {
      if (!Number.isSafeInteger(action.frames) || action.frames < 1 || !Number.isFinite(action.delta)
          || action.delta <= 0 || "pressed" in action) throw new Error("回放时间指令无效");
      frames += action.frames;
      if (frames > RECORD_LIMIT) throw new Error("回放帧数超过上限");
    }
  }
  return { initial: tape.initial, actions: tape.actions };
}
