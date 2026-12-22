import { afterEach, expect, test, vi } from "vitest";
import { createShell } from "../src/ui/shell";
import { createControlState } from "../src/game/controls";

function screen() {
  const elements = new Map<string, ReturnType<typeof element>>();
  let active: ReturnType<typeof element> | undefined;
  function element(id: string) {
    const attrs = new Map<string, string>();
    return {
      id, hidden: false, inert: false, textContent: "", style: {}, classList: { toggle: vi.fn() },
      children: [] as unknown[],
      setAttribute(name: string, value: string) { attrs.set(name, value); },
      getAttribute(name: string) { return attrs.get(name); },
      focus() { active = this; }
    };
  }
  function get(id: string) {
    if (!elements.has(id)) elements.set(id, element(id));
    return elements.get(id)!;
  }
  get("game-shell").children = ["launch-gate", "help-menu", "pause-menu", "tool-rail", "map-legend", "notice"].map(get);
  vi.stubGlobal("document", { getElementById: get, get activeElement() { return active; } });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  return { shell: createShell(false), get, focused: () => active?.id };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("显卡初始化失败时入口提供恢复办法，不会一直停在准备中", async () => {
  const { get } = screen();
  vi.doMock("lucide", async () => ({
    ...await vi.importActual<typeof import("lucide")>("lucide"), createIcons: vi.fn()
  }));
  vi.doMock("../src/render/scene", () => ({
    FlightScene: class { constructor() { throw new Error("WebGL 不可用"); } }
  }));
  try {
    await expect(import("../src/main")).rejects.toThrow("WebGL 不可用");
    expect(get("launch-status").textContent).toContain("WebGL 2");
    expect(get("launch-status").textContent).toContain("刷新");
  } finally {
    vi.doUnmock("lucide");
    vi.doUnmock("../src/render/scene");
  }
});

test("暂停和手册只允许当前菜单获得焦点，返回时恢复键盘操作位置", () => {
  const { shell, get, focused } = screen();
  const update = (mode: Parameters<typeof shell.update>[0]) => shell.update(mode, false, createControlState());
  update("title");
  expect(get("tool-rail").inert).toBe(true);
  update("help");
  expect(focused()).toBe("close-help-button");
  expect(get("map-legend").inert).toBe(true);
  update("flight");
  get("map-button").focus();
  update("pause");
  expect(focused()).toBe("resume-button");
  expect(get("tool-rail").inert).toBe(true);
  expect(get("pause-menu").inert).toBe(false);
  get("recover-button").focus();
  update("pause");
  expect(focused()).toBe("recover-button");
  update("flight");
  expect(focused()).toBe("map-button");
  expect(get("tool-rail").inert || get("map-legend").inert).toBe(false);
});

test("通知到时退出读屏，重新发射立即撤销上局着陆提示并允许下一次点火播报", () => {
  vi.useFakeTimers();
  const { shell, get } = screen();
  const notice = get("notice");
  shell.report("landed", "");
  expect(notice.textContent).toContain("着陆");
  vi.advanceTimersByTime(6000);
  expect(notice.getAttribute("aria-hidden")).toBe("true");
  shell.report("landed", "");
  shell.report("restarted", "");
  expect(notice.textContent).toBe("");
  expect(vi.getTimerCount()).toBe(0);
  shell.report("ignited", "一级");
  expect(notice.getAttribute("aria-hidden")).toBe("false");
  expect(notice.textContent).toBe("一级点火");
  shell.dismiss();
});
