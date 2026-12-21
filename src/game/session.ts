import type { RocketConfig } from "../simulation/types";
import { applyKeyAction, createControlState, nudgeFlightForKey } from "./controls";
import { FixedStepSimulator } from "./simulator";

type Action = { code: string; pressed: boolean } | { delta: number; frames: number };
interface FlightRecording {
  initial: ReturnType<FixedStepSimulator["snapshot"]>;
  actions: Action[];
}

/** 键盘、工具栏和无界面回放共用同一条指令通路。 */
export class FlightSession {
  private recording?: FlightRecording;

  constructor(readonly sim: FixedStepSimulator) {}

  record(): void {
    this.recording = { initial: this.sim.snapshot(), actions: [] };
  }

  stop(): FlightRecording {
    if (!this.recording) throw new Error("尚未开始记录飞行");
    const tape = this.recording;
    this.recording = undefined;
    return tape;
  }

  input(code: string, pressed = true): void {
    const sim = this.sim;
    this.recording?.actions.push({ code, pressed });
    if (!pressed) {
      if (code.startsWith("Arrow")) sim.controls = applyKeyAction(sim.controls, code, false);
      return;
    }
    if (code === "Escape" || code === "Blur") {
      sim.controls = { ...createControlState(), autopilot: sim.controls.autopilot };
      if (code === "Escape") sim.paused = !sim.paused;
    }
    else if (code === "Restart") sim.restart();
    else if (code === "Orbit") sim.enterFreeFlight();
    else if (code === "KeyR") sim.recover();
    else if (sim.paused || sim.state.landed) return;
    else if (code === "Space") sim.activateStage();
    else if (code === "KeyT" && sim.mission.freeFlight && !sim.controls.autopilot) sim.cycleTimeScale();
    else if (code === "KeyA" || code.startsWith("Arrow")) {
      sim.controls = applyKeyAction(sim.controls, code, true);
      sim.state = nudgeFlightForKey(sim.state, code);
    }
  }

  advance(delta: number): "orbit" | "landed" | "recovered" | undefined {
    if (!Number.isFinite(delta) || delta <= 0 || this.sim.paused || this.sim.state.landed) return;
    const actions = this.recording?.actions;
    if (actions) {
      const last = actions.at(-1);
      if (last && "delta" in last && last.delta === delta) last.frames++;
      else actions.push({ delta, frames: 1 });
    }
    const unlocked = this.sim.mission.freeFlight;
    this.sim.update(delta);
    if (this.sim.state.crashed) {
      this.sim.recover();
      return "recovered";
    }
    if (this.sim.state.landed) return "landed";
    if (!unlocked && this.sim.mission.freeFlight) return "orbit";
  }
}

export function replayFlight(config: RocketConfig, tape: FlightRecording): FixedStepSimulator {
  const run = new FlightSession(new FixedStepSimulator(config));
  run.sim.restore(tape.initial);
  for (const action of tape.actions) {
    if ("code" in action) run.input(action.code, action.pressed);
    else for (let i = 0; i < action.frames; i++) run.advance(action.delta);
  }
  return run.sim;
}
