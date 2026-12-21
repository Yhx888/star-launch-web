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

test("发射台等待不消耗航程或改变月球相位，点火和自动驾驶都能唤醒模拟", () => {
  for (const key of ["Space", "KeyA"]) {
    const game = new FlightGame(config, false);
    game.command("EnterLaunch");
    game.command("CloseHelp");
    const initial = game.session.sim.snapshot();
    expect(game.running).toBe(false);
    for (let n = 0; n < 1000; n++) game.advance(0.1);
    expect(game.session.sim.snapshot()).toEqual(initial);
    game.command(key);
    expect(game.running).toBe(true);
    game.advance(1 / 60);
    expect(game.session.sim.state.altitude).toBeGreaterThan(0);
  }
});

test("方向键接管立即替换自动驾驶提示，普通手动调整不重复提示", () => {
  const game = new FlightGame(config, true);
  game.command("Orbit");
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
    expect(game.command("KeyA")).toBe("automatic");
    expect(game.command(key)).toBe("manual");
    game.command(key, false);
    expect(game.command(key)).toBeUndefined();
    game.command(key, false);
  }
});

test("接管高倍率巡航立即回到一倍，下一次手动调速不会被首个物理步吞掉", () => {
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyA"]) {
    const game = new FlightGame(config, true);
    game.command("Orbit");
    game.command("KeyA");
    game.advance(1 / 60);
    expect(game.frame().timeScale).toBe(64);
    game.command(key);
    expect(game.frame().timeScale).toBe(1);
    game.command("KeyT");
    game.advance(1 / 60);
    expect(game.frame().timeScale).toBe(2);
  }
});

test("同一帧分级和恢复不能退回发射台，恢复释放持续的方向键", () => {
  const game = new FlightGame(config, false);
  game.command("EnterLaunch");
  game.command("CloseHelp");
  game.command("Space");
  const sim = game.session.sim;
  for (let i = 0; i < 1500 && sim.state.altitude < 35_000; i++) game.advance(1 / 60);
  game.command("Space");
  const stage = sim.snapshot().state;
  game.command("ArrowDown");
  game.command("ArrowLeft");
  game.command("KeyR");
  expect(sim.state.currentStage).toBe(1);
  expect(sim.state).toEqual(stage);
  expect(sim.controls.throttleDown || sim.controls.turnLeft).toBe(false);
  game.advance(1 / 60);
  expect(sim.state.altitude).toBeGreaterThan(stage.altitude);
});

test("下落穿过太空边界不覆盖上升时能继续点火的检查点", () => {
  const game = new FlightGame(config, false);
  game.command("EnterLaunch");
  game.command("CloseHelp");
  game.command("Space");
  const sim = game.session.sim;
  for (let i = 0; i < 2000 && sim.state.altitude < 35_000; i++) game.advance(1 / 60);
  game.command("Space");
  let recovered = false;
  for (let i = 0; i < 12_000 && !recovered; i++) recovered = game.advance(1 / 60) === "recovered";
  expect(recovered).toBe(true);
  expect(sim.state.altitude).toBeGreaterThanOrEqual(100_000);
  expect(sim.state.prevRadialVel).toBeGreaterThan(0);
  expect(sim.state.ignited).toBe(false);
});

test("轨道微调最后一次短按收油与持续收油一样保存新轨道，同帧恢复和回放都不丢失", () => {
  const game = new FlightGame(config, true);
  game.command("Orbit");
  game.session.record();
  const sim = game.session.sim;
  game.command("Space");
  game.command("ArrowDown");
  for (let frame = 0; frame < 69; frame++) game.advance(1 / 60);
  game.command("ArrowDown", false);
  expect(sim.state.throttle).toBeGreaterThan(0);
  expect(sim.state.throttle).toBeLessThan(0.02);
  game.command("ArrowDown");
  game.command("ArrowDown", false);
  const stopped = sim.snapshot().state;
  expect(stopped.throttle).toBe(0);
  expect(stopped.orbit.stable).toBe(true);
  expect(stopped.orbit.apoapsis).toBeGreaterThan(450_000);
  game.command("KeyR");
  expect(sim.state).toEqual(stopped);
  const tape = JSON.parse(JSON.stringify(game.session.stop()));
  expect(replayFlight(config, tape).snapshot()).toEqual(sim.snapshot());
});

test("未点火时只调整油门刻度不应覆盖已有轨道检查点", () => {
  const game = new FlightGame(config, true);
  game.command("Orbit");
  const original = game.session.sim.snapshot().state;
  game.advance(0.1);
  game.command("ArrowUp");
  game.advance(0.1);
  game.command("ArrowUp", false);
  game.command("ArrowDown");
  game.advance(0.1);
  game.command("KeyR");
  expect(game.session.sim.state).toEqual(original);
});
