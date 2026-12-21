import { EARTH, MOON, moonPosition } from "./physics";
import type { Motion } from "./types";

export type Body = "earth" | "moon";

export function relativeMotion(s: Motion, body: Body) {
  const moon = body === "moon" ? moonPosition(s.elapsed) : undefined;
  const x = s.position.x - (moon?.x ?? 0);
  const y = s.position.y - (moon?.y ?? 0);
  const vx = s.velocity.x + (moon?.y ?? 0) * MOON.angularSpeed;
  const vy = s.velocity.y - (moon?.x ?? 0) * MOON.angularSpeed;
  return {
    gap: Math.hypot(x, y) - (moon ? MOON.radius : EARTH.radius),
    radial: x * vx + y * vy,
    speed: Math.hypot(vx, vy)
  };
}

// 用调用方的积分器在同一物理步内定位事件。返回边界外最后一个安全样本。
export function boundary<T extends Motion>(dt: number, at: (offset: number) => T, reached: (p: T) => boolean): T {
  let lo = 0, hi = dt;
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) / 2;
    if (reached(at(mid))) hi = mid;
    else lo = mid;
  }
  return at(lo);
}

export function traceStep<T extends Motion>(
  from: Motion, to: T, at: (offset: number) => T, trackApproach = false
): { sample: T; impact?: Body; closest?: T } {
  let sample = to;
  let impact: Body | undefined, closest: T | undefined;
  for (const body of ["earth", "moon"] as const) {
    const end = relativeMotion(sample, body);
    const dt = sample.elapsed - from.elapsed;
    const track = trackApproach && body === "moon";
    // 普通实飞步远短于到达表面的时间，只在可能触地时细查。
    if (!track && end.gap > (end.speed + 100) * dt) continue;
    let hi = dt;
    if (end.gap > 0) {
      if (end.radial < 0 || relativeMotion(from, body).radial >= 0) continue;
      // 两端都在表面外仍可能掠入天体。先求相对径向速度的零点。
      const near = boundary(dt, at, p => relativeMotion(p, body).radial >= 0);
      if (relativeMotion(near, body).gap > 0) {
        if (track) closest = near;
        continue;
      }
      hi = near.elapsed - from.elapsed;
    } else if (end.gap === 0 && end.radial >= 0) continue;
    sample = boundary(hi, at, p => relativeMotion(p, body).gap <= 0);
    impact = body;
  }
  return { sample, impact, closest };
}
