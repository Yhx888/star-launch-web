import type { GameEvent, Screen } from "../game/application";
import type { ControlInput } from "../simulation/types";
import { byId } from "./hud";

const notices: Record<Exclude<GameEvent, "ignited" | "restarted">, [string, number?]> = {
  guide: ["飞行指引已开启"],
  enteredOrbit: ["稳定轨道 · 自由飞行"],
  orbit: ["稳定轨道达成 · 环绕飞行已解锁", 5000],
  landed: ["月面软着陆成功 · 任务完成", 6000],
  recovered: ["航迹已恢复至最近检查点", 3200],
  restored: ["已返回最近检查点"],
  lastStage: ["已是最末级 · 无需再分离"],
  separated: ["级段分离完成"],
  automatic: ["自动驾驶已接管"],
  manual: ["已切换手动驾驶"],
  automaticSpeed: ["自动驾驶正在调速，按 A 切回手动"],
  speedLocked: ["稳定入轨后可调整时间倍率"]
};

export function createShell(unlocked: boolean) {
  const notice = byId("notice");
  const gate = byId("launch-gate");
  const menus = { title: gate, pause: byId("pause-menu"), help: byId("help-menu") };
  let previousScreen: Screen | undefined;
  let returnFocus: HTMLElement | null = null;
  const map = byId("map-button");
  const pause = byId("pause-button");
  byId("orbit-button").hidden = !unlocked;
  let timer: number | undefined;

  function dismiss(): void {
    window.clearTimeout(timer);
    notice.style.opacity = "0";
    notice.setAttribute("aria-hidden", "true");
  }

  function notify(text: string, duration = 2400): void {
    window.clearTimeout(timer);
    notice.setAttribute("aria-hidden", "false");
    notice.textContent = text;
    notice.style.opacity = "1";
    timer = window.setTimeout(dismiss, duration);
  }

  function report(event: GameEvent, stageName: string): void {
    if (event === "restarted") {
      dismiss();
      notice.textContent = "";
    } else if (event === "ignited") notify(stageName + "点火");
    else notify(...notices[event]);
  }

  function update(screen: Screen, mapMode: boolean, controls: ControlInput): void {
    if (previousScreen !== screen) {
      if (previousScreen === "flight") returnFocus = document.activeElement as HTMLElement | null;
      gate.classList.toggle("hidden", screen !== "title");
      menus.pause.hidden = screen !== "pause";
      menus.help.hidden = screen !== "help";
      // aria-modal 本身不会阻止 Tab 进入弹窗下方的驾驶按钮。
      for (const child of byId("game-shell").children) {
        (child as HTMLElement).inert = screen !== "flight" && child !== menus[screen];
      }
      if (screen === "help") byId("close-help-button").focus();
      if (screen === "pause") byId("resume-button").focus();
      if (screen === "flight") returnFocus?.focus();
      previousScreen = screen;
    }
    pause.title = screen === "pause" ? "继续" : "暂停";
    pause.setAttribute("aria-label", pause.title);
    map.hidden = screen === "title";
    map.title = mapMode ? "返回火箭视角（M）" : "查看全局航线（M）";
    map.setAttribute("aria-pressed", String(mapMode));
    byId("map-mode-label").textContent = mapMode ? "火箭" : "地图";
    byId("key-up").classList.toggle("active", controls.throttleUp);
    byId("key-down").classList.toggle("active", controls.throttleDown);
    byId("key-left").classList.toggle("active", controls.turnLeft);
    byId("key-right").classList.toggle("active", controls.turnRight);
  }

  return { update, report, dismiss, notify };
}
