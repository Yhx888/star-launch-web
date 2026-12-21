import { expect, test } from "vitest";
import config from "../src/data/rocket.json";
import { FlightGame } from "../src/game/application";
import { replayFlight } from "../src/game/session";

test("入口、手册、暂停由同一状态机阻断模拟和误触，返回时恢复原菜单", () => {
  const game = new FlightGame(config, false);
  const initial = game.session.sim.snapshot();
  for (const code of ["Orbit", "Space", "Escape", "KeyM", "KeyA", "Restart", "ArrowRight"]) game.command(code);
  game.advance(0.1);
  expect(game.screen).toBe("title");
  expect(game.session.sim.snapshot()).toEqual(initial);
  game.command("EnterLaunch");
  expect(game.screen).toBe("help");
  game.command("Space");
  game.advance(0.1);
  expect(game.session.sim.state.ignited).toBe(false);
  game.command("CloseHelp");
  game.command("Space");
  game.command("Space", true, true);
  expect(game.session.sim.state.currentStage).toBe(0);
  game.command("ArrowRight");
  game.advance(1 / 60);
  game.command("Escape");
  expect(game.session.sim.controls.turnRight).toBe(false);
  const paused = game.session.sim.snapshot();
  game.command("Help");
  game.command("Escape");
  expect(game.screen).toBe("pause");
  for (const key of ["KeyR", "KeyT", "ArrowLeft", "Space", "KeyA", "KeyM", "Burn"]) game.command(key);
  game.advance(99);
  expect(game.session.sim.snapshot()).toEqual(paused);
  expect(game.mapMode || game.burnPreview).toBe(false);
  expect(game.command("Recover")).toBe("restored");
  expect(game.screen).toBe("flight");
  expect(game.session.sim.state.elapsed).toBe(0);
});

test("返回轨道、地图、倍率与重发都可脱离页面执行，界面操作不污染回放", () => {
  const game = new FlightGame(config, true);
  game.session.record();
  expect(game.command("Orbit")).toBe("enteredOrbit");
  game.command("KeyM");
  game.command("Space");
  game.command("Burn");
  game.command("KeyT");
  game.advance(1 / 60);
  expect(game.session.sim.effectiveTimeScale).toBe(2);
  expect(game.mapMode && game.burnPreview).toBe(true);
  expect(game.frame().burn).toBeDefined();
  game.command("KeyA");
  expect(game.command("KeyT")).toBe("automaticSpeed");
  game.command("ArrowLeft");
  game.command("Blur");
  expect(game.session.sim.controls.turnLeft || game.session.sim.controls.autopilot).toBe(false);
  const tape = game.session.stop();
  expect(replayFlight(config, JSON.parse(JSON.stringify(tape))).snapshot()).toEqual(game.session.sim.snapshot());
  expect(tape.actions).not.toContainEqual({ code: "KeyM", pressed: true });
  game.command("Escape");
  expect(game.command("Restart")).toBe("restarted");
  expect(game.mapMode || game.burnPreview || game.session.sim.paused).toBe(false);
  expect(game.session.sim.state.currentStage).toBe(0);
});

test("同一入口驱动全程，有且仅有一次解锁和着陆事件，着陆后禁止改动操纵器", () => {
  const game = new FlightGame(config, false);
  game.command("EnterLaunch");
  game.command("Escape");
  game.command("KeyA");
  const events = [];
  for (let n = 0; n < 18_000 && game.running; n++) {
    const event = game.advance(1 / 60);
    if (event) events.push(event);
  }
  expect(events).toEqual(["orbit", "landed"]);
  const landed = game.session.sim.snapshot();
  for (const code of ["Space", "KeyT", "KeyA", "ArrowUp"]) game.command(code);
  expect(game.session.sim.snapshot()).toEqual(landed);
  game.command("KeyR");
  expect(game.running).toBe(true);
  expect(game.session.sim.state.orbit.stable).toBe(true);
});
