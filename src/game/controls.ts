import type { ControlInput, FlightState } from "../simulation/types";
import { AUTOPILOT_THROTTLE_CAP, shortestAngleDifference, THROTTLE_RATE, type AutopilotPlan } from "./autopilot";

export const FLIGHT_KEYS = [
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyA", "KeyR", "KeyT",
  "Escape", "Restart", "Orbit", "Blur"
] as const;
export type FlightKey = typeof FLIGHT_KEYS[number];

export function isFlightKey(code: string): code is FlightKey {
  return FLIGHT_KEYS.some(key => key === code);
}

const MANUAL_TORQUE = 0.15;
const MANUAL_THROTTLE_RATE = 0.18;
const AUTOPILOT_TORQUE = 4.5;

export function createControlState(): ControlInput {
  return {
    turnLeft: false,
    turnRight: false,
    throttleUp: false,
    throttleDown: false,
    autopilot: false
  };
}

export function applyKeyAction(controls: ControlInput, code: string, pressed: boolean): ControlInput {
  const next = { ...controls };
  if (code === "ArrowLeft") next.turnLeft = pressed;
  if (code === "ArrowRight") next.turnRight = pressed;
  if (code === "ArrowUp") next.throttleUp = pressed;
  if (code === "ArrowDown") next.throttleDown = pressed;
  if (code.startsWith("Arrow") && pressed) next.autopilot = false;
  if (code === "KeyA" && pressed) next.autopilot = !next.autopilot;
  return next;
}

export function nudgeFlightForKey(state: FlightState, code: string): FlightState {
  // 油门微调量刻意压小，配合手动渐变速率实现精准控制
  if (code === "ArrowUp") return { ...state, throttle: Math.min(1, state.throttle + 0.02) };
  if (code === "ArrowDown") return { ...state, throttle: Math.max(0, state.throttle - 0.02) };
  if (code === "ArrowLeft") return { ...state, angle: state.angle + 0.018 };
  if (code === "ArrowRight") return { ...state, angle: state.angle - 0.018 };
  return state;
}

export function acceptsFlightKeyWhilePaused(code: string): boolean {
  return code === "Escape";
}

export function controlResponse(
  state: FlightState, keys: ControlInput, dt: number, freeFlight: boolean,
  plan?: Pick<AutopilotPlan, "targetAngle" | "throttle">
): FlightState {
  let { angularVelocity, throttle } = state;
  if (plan) {
    const target = shortestAngleDifference(state.angle, plan.targetAngle) * 0.8;
    const torque = (target - angularVelocity) * 3;
    angularVelocity += Math.max(-AUTOPILOT_TORQUE * dt, Math.min(AUTOPILOT_TORQUE * dt, torque * dt));
    throttle += Math.max(-THROTTLE_RATE * dt, Math.min(THROTTLE_RATE * dt, plan.throttle - throttle));
  } else {
    const turn = Number(keys.turnLeft) - Number(keys.turnRight);
    const axis = Number(keys.throttleUp) - Number(keys.throttleDown);
    angularVelocity += turn * MANUAL_TORQUE * dt;
    // 轨道级推重比高，降落时需能迅速结束制动，避免收油期间重新升空。
    const rate = freeFlight && axis < 0 ? THROTTLE_RATE : MANUAL_THROTTLE_RATE;
    throttle += axis * rate * dt;
  }
  return { ...state, angularVelocity, throttle: Math.min(plan ? AUTOPILOT_THROTTLE_CAP : 1, Math.max(0, throttle)) };
}
