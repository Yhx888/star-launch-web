import type { ControlInput, FlightState } from "../simulation/types";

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
