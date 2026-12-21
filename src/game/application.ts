import type { RocketConfig } from "../simulation/types";
import { isFlightKey } from "./controls";
import { FlightSession } from "./session";
import { FixedStepSimulator } from "./simulator";

export type Screen = "title" | "help" | "flight" | "pause";
export type GameEvent = "guide" | "enteredOrbit" | "ignited" | "separated" | "lastStage"
  | "automatic" | "manual" | "automaticSpeed" | "speedLocked" | "restored" | "restarted"
  | "orbit" | "landed" | "recovered";

/** 键盘和工具栏只提交指令。菜单状态不依赖 DOM 显隐，物理回放只记录实际下发的操作。 */
export class FlightGame {
  readonly session: FlightSession;
  private activeScreen: Screen = "title";
  private returnFromHelp: Screen = "flight";
  private map = false;
  private burn = false;

  constructor(config: RocketConfig, readonly orbitUnlocked: boolean) {
    this.session = new FlightSession(new FixedStepSimulator(config, "patched"));
  }

  get screen() { return this.activeScreen; }
  get running() {
    const { state, controls } = this.session.sim;
    // 发射前的等候不应消耗转移窗口。分级后的无动力滑行仍需推进。
    return this.screen === "flight" && !state.landed &&
      (state.ignited || state.elapsed > 0 || state.altitude > 0 || controls.autopilot);
  }
  get mapMode() { return this.map; }
  get burnPreview() { return this.burn; }

  private show(next: Screen): void {
    const pause = next === "pause" || next === "help";
    if (pause !== this.session.sim.paused) this.session.input("Escape");
    this.activeScreen = next;
  }

  command(code: string, pressed = true, repeat = false): GameEvent | undefined {
    const { session } = this;
    const { sim } = session;
    if (!pressed || code === "Blur") {
      if (code === "Blur" || code.startsWith("Arrow")) session.input(code, pressed);
      return;
    }
    if (repeat) return;
    if (this.screen === "title") {
      if (code === "EnterLaunch") {
        this.show("help");
        return "guide";
      }
      if (code === "Orbit" && this.orbitUnlocked) {
        session.input("Orbit");
        this.show("flight");
        return "enteredOrbit";
      }
      return;
    }
    if (this.screen === "help") {
      if (code === "CloseHelp" || code === "Escape") this.show(this.returnFromHelp);
      return;
    }
    if (code === "Help") {
      this.returnFromHelp = this.screen;
      this.show("help");
      return;
    }
    if (code === "Escape") {
      this.show(this.screen === "pause" ? "flight" : "pause");
      return;
    }
    if (this.screen === "pause") {
      if (code === "Resume") this.show("flight");
      if (code === "Restart") {
        session.input("Restart");
        this.map = this.burn = false;
        this.show("flight");
        return "restarted";
      }
      if (code === "Recover") {
        session.input("KeyR");
        this.show("flight");
        return "restored";
      }
      return;
    }
    if (code === "KeyM") {
      this.map = !this.map;
      return;
    }
    if (code === "KeyR") {
      session.input(code);
      return "restored";
    }
    if (sim.state.landed) return;
    switch (code) {
      case "Burn":
        if (sim.state.ignited && sim.state.throttle > 0) this.burn = !this.burn;
        return;
      case "Space":
        if (sim.state.ignited && sim.state.currentStage === sim.config.stages.length - 1) return "lastStage";
        session.input(code);
        return sim.state.ignited ? "ignited" : "separated";
      case "KeyA":
        session.input(code);
        return sim.controls.autopilot ? "automatic" : "manual";
      case "KeyT":
        if (sim.controls.autopilot) return "automaticSpeed";
        if (!sim.mission.freeFlight) return "speedLocked";
        session.input(code);
        return;
      default:
        if (isFlightKey(code) && code.startsWith("Arrow")) {
          const wasAutomatic = sim.controls.autopilot;
          session.input(code);
          if (wasAutomatic && !sim.controls.autopilot) return "manual";
        }
    }
  }

  advance(delta: number) {
    if (this.running) return this.session.advance(delta);
  }

  frame() {
    return this.session.frame(this.burn);
  }
}
