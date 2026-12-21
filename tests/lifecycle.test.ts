import { expect, test, vi } from "vitest";
import { FrameLoop } from "../src/platform/frameLoop";

function harness() {
  let id = 0;
  const pending = new Map<number, FrameRequestCallback>();
  const scheduler = {
    requestAnimationFrame(callback: FrameRequestCallback) { pending.set(++id, callback); return id; },
    cancelAnimationFrame(key: number) { pending.delete(key); }
  };
  const render = vi.fn((_delta: number) => true);
  const loop = new FrameLoop(scheduler, render);
  function flush(now: number) {
    const frames = [...pending.values()];
    pending.clear();
    for (const frame of frames) frame(now);
  }
  return { loop, render, flush, pending };
}

test("重复唤醒仅安排一帧，静态画面停止，恢复首帧不补算暂停时间", () => {
  const { loop, pending, flush, render } = harness();
  loop.invalidate();
  loop.invalidate();
  expect(pending.size).toBe(1);
  flush(1000);
  render.mockReturnValueOnce(false);
  flush(1025);
  expect(render.mock.calls).toEqual([[0], [0.025]]);
  expect(pending.size).toBe(0);
  loop.invalidate();
  flush(50000);
  expect(render).toHaveBeenLastCalledWith(0);
});

test("隐藏、页面缓存和 WebGL 丢失可重叠，全部解除后才恢复，销毁后永不复活", () => {
  const { loop, pending, flush, render } = harness();
  loop.invalidate();
  flush(100);
  loop.suspend("hidden", true);
  loop.suspend("graphics", true);
  loop.suspend("cache", true);
  loop.suspend("hidden", false);
  loop.suspend("cache", false);
  loop.invalidate();
  expect(pending.size).toBe(0);
  loop.suspend("graphics", false);
  flush(90000);
  expect(render.mock.calls).toEqual([[0], [0]]);
  loop.dispose();
  loop.dispose();
  loop.suspend("hidden", false);
  loop.invalidate();
  expect(pending.size).toBe(0);
});

test("人工逐帧与实时调度互斥，阻塞期间不能通过诊断接口推进", () => {
  const { loop, pending, render, flush } = harness();
  loop.invalidate();
  expect(() => loop.step()).toThrow();
  loop.setManual(true);
  expect(pending.size).toBe(0);
  loop.step();
  expect(render).toHaveBeenLastCalledWith(1 / 60);
  loop.suspend("graphics", true);
  expect(() => loop.step()).toThrow();
  loop.suspend("graphics", false);
  loop.setManual(false);
  flush(12000);
  expect(render).toHaveBeenLastCalledWith(0);
  loop.dispose();
  expect(() => loop.step()).toThrow();
});
