import type { FlightPhase, FlightState } from "../simulation/types";
import { EARTH, MOON, MOON_SOI_RADIUS } from "../simulation/physics";

export function cloneFlight(state: FlightState): FlightState {
  return {
    ...state,
    position: { ...state.position },
    velocity: { ...state.velocity },
    orbit: { ...state.orbit }
  };
}

export function phaseForState(state: FlightState, freeFlight = false): FlightPhase {
  if (freeFlight) return "FREE_FLIGHT";
  if (state.orbit.stable) return "ORBIT";
  if (state.altitude >= 100_000) return state.currentStage >= 2 ? "INSERTION" : "SPACE";
  if (state.currentStage >= 1) return "STAGE_1";
  if (state.dynamicPressure >= 25_000) return "MAX_Q";
  if (state.altitude > 10) return "ASCENT";
  return "READY";
}

export class MissionController {
  phase: FlightPhase = "READY";
  freeFlight = false;
  private checkpoint: FlightState;

  constructor(initialState: FlightState) {
    this.checkpoint = cloneFlight(initialState);
  }

  update(state: FlightState): FlightPhase {
    this.phase = phaseForState(state, this.freeFlight);
    return this.phase;
  }

  onSeparation(state: FlightState): void {
    this.update(state);
    // 两次按键可能落在同一渲染帧。分离成功后就应能恢复到新级段。
    if (!this.freeFlight && state.altitude > 0 && state.prevRadialVel >= 0) this.saveCheckpoint(state);
  }

  onThrottleChange(state: FlightState, wasThrusting: boolean): void {
    // 短按可以在两个物理步之间收尽油门，未点火时调整刻度不构成关机。
    if (wasThrusting && state.ignited && state.throttle === 0 && state.orbit.stable
      && state.orbit.apoapsis + EARTH.radius < MOON.orbitRadius - MOON_SOI_RADIUS) {
      this.saveCheckpoint(state);
    }
  }

  finishStep(state: FlightState, previousPhase: FlightPhase, wasThrusting: boolean): FlightPhase {
    const phase = this.update(state);
    if (state.crashed || state.landed) return phase;
    // 回落穿过 100 km 时阶段会退回 STAGE_1，不能把坠落状态当成新里程碑。
    const milestone = phase !== previousPhase && (phase === "ORBIT" ||
      (state.prevRadialVel >= 0 && state.altitude > 0 && ["STAGE_1", "SPACE", "INSERTION"].includes(phase)));
    if (milestone) this.saveCheckpoint(state);
    else this.onThrottleChange(state, wasThrusting);
    return phase;
  }

  unlockFreeFlight(): void {
    this.freeFlight = true;
    this.phase = "FREE_FLIGHT";
  }

  snapshot() {
    return { phase: this.phase, freeFlight: this.freeFlight, checkpoint: cloneFlight(this.checkpoint) };
  }

  restore(snapshot: ReturnType<MissionController["snapshot"]>): void {
    this.phase = snapshot.phase;
    this.freeFlight = snapshot.freeFlight;
    this.saveCheckpoint(snapshot.checkpoint);
  }

  saveCheckpoint(state: FlightState): void {
    this.checkpoint = cloneFlight(state);
  }

  recover(_failedState: FlightState): FlightState {
    const restored = { ...cloneFlight(this.checkpoint), crashed: false };
    this.phase = phaseForState(restored, this.freeFlight);
    return restored;
  }
}
