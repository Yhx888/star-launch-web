import * as THREE from "three";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import type { Vector2 } from "../simulation/types";
import { projectScenePoint } from "./projection";

function sampleIndex(index: number, count: number, length: number): number {
  if (length <= count) return index;
  return count === 1 ? length - 1 : Math.round(index * (length - 1) / (count - 1));
}

export function sampleTrajectoryPoints<T>(points: readonly T[], capacity: number): T[] {
  const count = Math.max(0, Math.floor(capacity));
  if (count === 0 || points.length === 0) return [];
  if (points.length <= count) return [...points];
  return Array.from({ length: count }, (_, i) => points[sampleIndex(i, count, points.length)]!);
}

export function writeTrailBuffer(points: THREE.Vector3[], geometry: THREE.BufferGeometry): void {
  const attribute = geometry.getAttribute("position") as THREE.BufferAttribute;
  const count = Math.min(points.length, attribute.count);
  for (let index = 0; index < count; index += 1) {
    const point = points[index];
    if (point) attribute.setXYZ(index, point.x, point.y, point.z);
  }
  attribute.needsUpdate = true;
  geometry.setDrawRange(0, count);
  // Three.js 不会随动态顶点自动更新包围球，旧范围会让高空轨迹被整个剔除。
  geometry.boundingSphere ??= new THREE.Sphere();
  geometry.boundingSphere.setFromPoints(points);
}

const PATH_CAPACITY = 1040;

/** WebGL 原生线宽常被限制成一个像素，用固定数量的实例化线段保持屏幕线宽。 */
export class OrbitLine extends Line2 {
  private readonly pool: THREE.Vector3[] = [];
  private readonly projected: THREE.Vector3[] = [];

  constructor(color: number, opacity: number) {
    const geometry = new LineGeometry().setPositions(new Float32Array(PATH_CAPACITY * 3));
    super(geometry, new LineMaterial({ color, linewidth: 1.8, opacity, transparent: true, alphaToCoverage: true }));
    const start = geometry.getAttribute("instanceStart") as THREE.InterleavedBufferAttribute;
    start.data.setUsage(THREE.DynamicDrawUsage);
    geometry.instanceCount = 0;
  }

  /** 返回本帧有效的投影点，下一帧覆盖。每条线最多分配 PATH_CAPACITY 个向量。 */
  project(path: readonly Vector2[]): readonly THREE.Vector3[] {
    const count = Math.min(path.length, PATH_CAPACITY);
    this.visible = count > 1;
    this.projected.length = count;
    for (let i = 0; i < count; i++) {
      const p = path[sampleIndex(i, count, path.length)]!;
      const out = this.pool[i] ??= new THREE.Vector3();
      this.projected[i] = projectScenePoint(p, 0, true, out);
    }
    this.updatePath(this.projected);
    return this.projected;
  }

  updatePath(points: THREE.Vector3[]): void {
    const start = this.geometry.getAttribute("instanceStart");
    const end = this.geometry.getAttribute("instanceEnd");
    this.geometry.instanceCount = Math.max(0, Math.min(points.length - 1, start.count));
    for (let i = 0; i < this.geometry.instanceCount; i++) {
      const a = points[i]!, b = points[i + 1]!;
      start.setXYZ(i, a.x, a.y, a.z);
      end.setXYZ(i, b.x, b.y, b.z);
    }
    // 两个属性共用同一块交错缓冲区。
    start.needsUpdate = true;
    this.geometry.boundingSphere ??= new THREE.Sphere();
    this.geometry.boundingSphere.setFromPoints(points);
  }
}
