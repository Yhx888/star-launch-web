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

  // 分级指令能提前改变界面阶段，检查点只比较相邻两个已积分的物理步。
  finishStep(state: FlightState, previousPhase: FlightPhase, wasThrusting: boolean): FlightPhase {
    const phase = this.update(state);
    const shutdown = wasThrusting && state.throttle === 0 && state.orbit.stable
      && state.orbit.apoapsis + EARTH.radius < MOON.orbitRadius - MOON_SOI_RADIUS;
    const milestone = phase !== previousPhase && ["STAGE_1", "SPACE", "INSERTION", "ORBIT"].includes(phase);
    if (!state.crashed && !state.landed && (shutdown || milestone)) this.saveCheckpoint(state);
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
