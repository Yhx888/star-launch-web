import type { Motion, Vector2 } from "../simulation/types";
import type { Trajectory } from "../simulation/transfer";
import { MOON_SOI_RADIUS, moonPosition, moonVelocity } from "../simulation/physics";

function smooth(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

/** 整次预报使用同一参考系。高速飞掠保持地心惯性系，着陆时相对月面显示。 */
export function trajectoryFrame(state: Motion) {
  const start = moonPosition(state.elapsed);
  const speed = moonVelocity(state.elapsed);
  const d = Math.hypot(state.position.x - start.x, state.position.y - start.y);
  const v = Math.hypot(state.velocity.x - speed.x, state.velocity.y - speed.y);
  const follow = smooth((MOON_SOI_RADIUS - d) / 3_000_000) * smooth((8_000 - v) / 3_000);
  const epoch = (t: number) => state.elapsed + (t - state.elapsed) * (1 - follow);
  const project = (p: Vector2, t: number, moon: Vector2) => {
    if (!follow) return p;
    const center = follow === 1 ? start : moonPosition(epoch(t));
    return { x: p.x + (center.x - moon.x), y: p.y + (center.y - moon.y) };
  };
  // 投影只生成显示坐标，保留原始时间、速度和惯性系位置用于事件判定与回放。
  const forward = (path: Trajectory) => !follow ? path.points : path.samples.map(s =>
    project(s.position, s.elapsed, moonPosition(s.elapsed)));
  const backward = (points: Vector2[]) => {
    if (!follow || !points.length) return points;
    if (follow === 1) return [];
    const end = (points.length - 1) * (1 - follow);
    const i = Math.floor(end);
    const a = points[i]!, b = points[i + 1] ?? a;
    return [...points.slice(0, i + 1), { x: a.x + (b.x - a.x) * (end - i), y: a.y + (b.y - a.y) * (end - i) }];
  };
  return { forward, backward, epoch };
}
