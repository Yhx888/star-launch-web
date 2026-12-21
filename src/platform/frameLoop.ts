type StopReason = "hidden" | "cache" | "graphics";
type Scheduler = Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame">;

/** 仅由这里拥有动画帧。静态界面按需重画，恢复时重新建立时间基准。 */
export class FrameLoop {
  private readonly reasons = new Set<StopReason>();
  private handle?: number;
  private previous?: number;
  private manual = false;
  private disposed = false;

  constructor(private readonly scheduler: Scheduler, private readonly draw: (delta: number) => boolean) {}

  get blocked() { return this.disposed || this.reasons.size > 0; }

  private cancel(): void {
    if (this.handle !== undefined) this.scheduler.cancelAnimationFrame(this.handle);
    this.previous = this.handle = undefined;
  }

  private frame = (time: number): void => {
    this.handle = undefined;
    if (this.blocked || this.manual) return;
    const delta = this.previous === undefined ? 0 : Math.max(0, time - this.previous) / 1000;
    this.previous = time;
    if (this.draw(delta)) this.invalidate();
    else this.previous = undefined;
  };

  invalidate(): void {
    if (this.blocked || this.handle !== undefined) return;
    if (this.manual) this.draw(0);
    else this.handle = this.scheduler.requestAnimationFrame(this.frame);
  }

  suspend(reason: StopReason, active: boolean): void {
    if (this.disposed || active === this.reasons.has(reason)) return;
    if (active) {
      this.reasons.add(reason);
      this.cancel();
    } else {
      this.reasons.delete(reason);
      this.invalidate();
    }
  }

  setManual(active: boolean): void {
    if (this.disposed || this.manual === active) return;
    this.cancel();
    this.manual = active;
    if (!active) this.invalidate();
  }

  step(): void {
    if (!this.manual || this.blocked) throw new Error("逐帧模式未启用或页面已挂起");
    this.draw(1 / 60);
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
  }
}
