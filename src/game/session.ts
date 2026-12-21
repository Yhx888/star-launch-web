import type { RocketConfig } from "../simulation/types";
import { dot, magnitude, normalize } from "../simulation/vector";
import { burnPreviewSeconds } from "../simulation/flight";
import { FlightPredictions } from "./prediction";
import { applyKeyAction, createControlState, isFlightKey, nudgeFlightForKey } from "./controls";
import { FixedStepSimulator } from "./simulator";
import { readRecording, RECORD_LIMIT, vehicleId, type FlightRecording } from "./recording";

/** 键盘、工具栏和无界面回放共用同一条指令通路。 */
export class FlightSession {
  private recording?: FlightRecording;
  private recordedFrames = 0;

  private readonly predictions: FlightPredictions;

  constructor(readonly sim: FixedStepSimulator) {
    this.predictions = new FlightPredictions(sim.config);
  }

  // 无界面推进和回放无需生成轨迹。只有呈现端请求时才采集本帧读数。
  frame(preview: boolean) {
    const { state, mission, controls, moonAutopilot, effectiveTimeScale } = this.sim;
    return {
      ...this.predictions.read(state, preview),
      phase: mission.phase,
      autopilot: controls.autopilot,
      pilotPhase: moonAutopilot.phase,
      wait: controls.autopilot && moonAutopilot.phase === "WAIT" ? moonAutopilot.waitSeconds(state) : undefined,
      speed: magnitude(state.velocity),
      verticalSpeed: dot(state.velocity, normalize(state.position)),
      timeScale: effectiveTimeScale,
      burnSeconds: burnPreviewSeconds(state.altitude)
    };
  }

  record(): void {
    this.recordedFrames = 0;
    this.recording = { version: 1, vehicle: vehicleId(this.sim.config), initial: this.sim.snapshot(), actions: [] };
  }

  stop(): FlightRecording {
    if (!this.recording) throw new Error("尚未开始记录飞行");
    const tape = this.recording;
    this.recording = undefined;
    if (this.recordedFrames > RECORD_LIMIT || tape.actions.length > RECORD_LIMIT) throw new Error("飞行记录超过容量上限");
    return tape;
  }

  input(code: string, pressed = true): void {
    const sim = this.sim;
    if (!isFlightKey(code)) return;
    if (this.recording && this.recording.actions.length <= RECORD_LIMIT) this.recording.actions.push({ code, pressed });
    if (!pressed) {
      if (code.startsWith("Arrow")) sim.setControls(applyKeyAction(sim.controls, code, false));
      return;
    }
    if (code === "Escape" || code === "Blur") {
      sim.setControls({ ...createControlState(), autopilot: sim.controls.autopilot });
      if (code === "Escape") sim.paused = !sim.paused;
    }
    else if (code === "Restart") sim.restart();
    else if (code === "Orbit") sim.enterFreeFlight();
    else if (code === "KeyR") sim.recover();
    else if (sim.paused || sim.state.landed) return;
    else if (code === "Space") sim.activateStage();
    else if (code === "KeyT" && sim.mission.freeFlight && !sim.controls.autopilot) sim.cycleTimeScale();
    else if (code === "KeyA" || code.startsWith("Arrow")) {
      sim.setControls(applyKeyAction(sim.controls, code, true));
      const before = sim.state;
      sim.state = nudgeFlightForKey(before, code);
      sim.mission.onThrottleChange(sim.state, before.throttle > 0);
    }
  }

  advance(delta: number): "orbit" | "landed" | "recovered" | undefined {
    if (!Number.isFinite(delta) || delta <= 0 || this.sim.paused || this.sim.state.landed) return;
    const actions = this.recording?.actions;
    if (actions && actions.length <= RECORD_LIMIT && ++this.recordedFrames <= RECORD_LIMIT) {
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

export function replayFlight(config: RocketConfig, input: unknown): FixedStepSimulator {
  const tape = readRecording(input, config);
  const run = new FlightSession(new FixedStepSimulator(config, tape.initial.state.gravityModel));
  run.sim.restore(tape.initial);
  for (const action of tape.actions) {
    if ("code" in action) run.input(action.code, action.pressed);
    else for (let i = 0; i < action.frames; i++) run.advance(action.delta);
  }
  return run.sim;
}
