export const FIXED_DT = 1 / 120;

/** 倍率按帧采样，帧中途自动驾驶的变速从下一帧生效。 */
export class FixedStepClock {
  pending = 0;

  advance(delta: number, scale: number, step: (dt: number) => boolean): void {
    if (!Number.isFinite(delta) || delta <= 0) return;
    this.pending += Math.min(delta, 0.1) * scale;
    // 整帧先换算成步数，避免连续减法把恰好 36 步的帧算成 35 步。
    const count = Math.min(1_200, Math.floor(this.pending / FIXED_DT + 1e-10));
    let completed = 0;
    while (completed < count) {
      completed++;
      if (!step(FIXED_DT)) break;
    }
    this.pending = Math.max(0, this.pending - completed * FIXED_DT);
  }
}
