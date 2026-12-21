import { EARTH, MOON, MOON_SOI_RADIUS, ANGULAR_DAMPING, distanceToMoonSurface, gravityAcceleration, moonPerturbationAcceleration, moonPosition, moonVelocity } from "./physics";
import type { FlightState, OrbitalElements, Vector2 } from "./types";
import { dot, magnitude } from "./vector";

export function circularOrbitSpeed(radius: number): number {
  return Math.sqrt(EARTH.mu / radius);
}

export function predictBallisticTrajectory(
  initialPosition: Vector2,
  initialVelocity: Vector2,
  duration: number,
  steps: number,
  sustainedAcceleration: Vector2 = { x: 0, y: 0 },
  startTime = 0
): Vector2[] {
  const stepCount = Math.max(1, Math.floor(steps));
  const dt = Math.max(0, duration) / stepCount;
  const points: Vector2[] = [{ ...initialPosition }];
  let position = { ...initialPosition };
  let velocity = { ...initialVelocity };
  // 预测全程冻结月球在起始时刻：引力与撞月截断都对应画面上的月球，
  // 避免轨迹线视觉上穿过月体却不截断的时间错位
  const accelerationAt = (point: Vector2): Vector2 => {
    const gravity = gravityAcceleration(point);
    const moon = moonPerturbationAcceleration(point, startTime);
    return {
      x: gravity.x + moon.x + sustainedAcceleration.x,
      y: gravity.y + moon.y + sustainedAcceleration.y
    };
  };
  let acceleration = accelerationAt(position);

  for (let index = 0; index < stepCount; index += 1) {
    const nextPosition = {
      x: position.x + velocity.x * dt + acceleration.x * dt * dt / 2,
      y: position.y + velocity.y * dt + acceleration.y * dt * dt / 2
    };
    if (magnitude(nextPosition) < EARTH.radius || distanceToMoonSurface(nextPosition, startTime) < 0) break;
    const nextAcceleration = accelerationAt(nextPosition);
    velocity = {
      x: velocity.x + (acceleration.x + nextAcceleration.x) * dt / 2,
      y: velocity.y + (acceleration.y + nextAcceleration.y) * dt / 2
    };
    position = nextPosition;
    acceleration = nextAcceleration;
    points.push({ ...position });
  }

  return points;
}

export function predictPoweredTrajectory(
  initialPosition: Vector2,
  initialVelocity: Vector2,
  duration: number,
  steps: number,
  thrustAccel: number,
  initialAngle: number,
  angularVelocity: number,
  startTime = 0
): Vector2[] {
  const stepCount = Math.max(1, Math.floor(steps));
  const dt = Math.max(0, duration) / stepCount;
  const points: Vector2[] = [{ ...initialPosition }];
  let position = { ...initialPosition };
  let velocity = { ...initialVelocity };
  let angle = initialAngle;
  // 角速度按飞行同样的姿态阻尼衰减，否则瞬时转向会被外推成持续旋转，预测线随按键剧烈摆动
  let omega = angularVelocity;

  for (let index = 0; index < stepCount; index += 1) {
    const gravity = gravityAcceleration(position);
    // 与弹道预测一致：冻结月球在起始时刻
    const moon = moonPerturbationAcceleration(position, startTime);
    const acceleration = {
      x: gravity.x + moon.x + Math.cos(angle) * thrustAccel,
      y: gravity.y + moon.y + Math.sin(angle) * thrustAccel
    };
    const nextPosition = {
      x: position.x + velocity.x * dt + acceleration.x * dt * dt / 2,
      y: position.y + velocity.y * dt + acceleration.y * dt * dt / 2
    };
    if (magnitude(nextPosition) < EARTH.radius || distanceToMoonSurface(nextPosition, startTime) < 0) break;
    // 大步长下用指数形式保持稳定，小步长时与飞行积分的 (1 - d*dt) 一致
    omega *= Math.exp(-ANGULAR_DAMPING * dt);
    const nextAngle = angle + omega * dt;
    const nextGravity = gravityAcceleration(nextPosition);
    const nextMoon = moonPerturbationAcceleration(nextPosition, startTime);
    const nextAcceleration = {
      x: nextGravity.x + nextMoon.x + Math.cos(nextAngle) * thrustAccel,
      y: nextGravity.y + nextMoon.y + Math.sin(nextAngle) * thrustAccel
    };
    velocity = {
      x: velocity.x + (acceleration.x + nextAcceleration.x) * dt / 2,
      y: velocity.y + (acceleration.y + nextAcceleration.y) * dt / 2
    };
    position = nextPosition;
    angle = nextAngle;
    points.push({ ...position });
  }

  return points;
}

/** 圆锥曲线采样点数：整圈椭圆或双曲线可见分支的分辨率 */
const CONIC_SAMPLES = 720;
/** 双曲线与超大椭圆的显示半径上限：约三倍月球轨道，远于此的弧段没有玩法意义 */
const CONIC_MAX_RADIUS = MOON.orbitRadius * 3;
/** patch 段数上限：地心→月心→地心已覆盖玩法场景，再留一段防御二次遭遇 */
const MAX_CONIC_PATCHES = 4;

interface ConicSegment {
  points: Vector2[];
  end: "closed" | "impact" | "limit" | "boundary" | "radial";
  exitPosition?: Vector2;
  exitVelocity?: Vector2;
  encounterTime?: number;
}

export interface FlightPath {
  points: Vector2[];
  encounterTime?: number;
}

// 从近拱点到指定真近点角的飞行时间。椭圆角度跨过 ±π 时保留整圈数。
function timeFromPeriapsis(f: number, e: number, p: number, mu: number): number {
  if (Math.abs(1 - e) < 1e-7) {
    const d = Math.tan(f / 2);
    return 0.5 * Math.sqrt(p ** 3 / mu) * (d + d ** 3 / 3);
  }
  const a = p / Math.abs(1 - e * e);
  const scale = Math.sqrt(a ** 3 / mu);
  if (e > 1) {
    const sinh = Math.sqrt(e * e - 1) * Math.sin(f) / (1 + e * Math.cos(f));
    return (e * sinh - Math.asinh(sinh)) * scale;
  }
  const angle = Math.atan2(Math.sqrt(1 - e * e) * Math.sin(f), e + Math.cos(f));
  const unwrapped = angle + Math.round((f - angle) / (2 * Math.PI)) * 2 * Math.PI;
  return (unwrapped - e * Math.sin(angle)) * scale;
}

/**
 * 绕单一中心天体的二体圆锥曲线采样段：采样到影响球边界（boundary）、
 * 撞击面（impact）、半径上限（limit）或整圈闭合（closed）。
 * 位置为惯性系坐标（中心画在冻结位置），速度由调用方给定参考系：
 * 地心段用惯性速度，月心段用相对月球速度，出射速度保持同一参考系。
 */
function sampleConicSegment(
  center: Vector2,
  mu: number,
  startPosition: Vector2,
  startVelocity: Vector2,
  samples: number,
  impactRadius: number,
  crossesBoundary: (point: Vector2) => boolean,
  maxRadius: number,
  departureTime?: number,
  lunarTimes?: number[]
): ConicSegment {
  const relX = startPosition.x - center.x;
  const relY = startPosition.y - center.y;
  const r0 = Math.hypot(relX, relY);
  const angularMomentum = relX * startVelocity.y - relY * startVelocity.x;
  const points: Vector2[] = [{ ...startPosition }];
  if (Math.abs(angularMomentum) < 1) return { points, end: "radial" };

  // 2D 二体根数（与 Orbiter Element.cpp 的状态矢量→根数同式，中心可为地球或月球）
  const speedSquared = dot(startVelocity, startVelocity);
  const radialTerm = relX * startVelocity.x + relY * startVelocity.y;
  const factor = speedSquared - mu / r0;
  let eccX = (factor * relX - radialTerm * startVelocity.x) / mu;
  let eccY = (factor * relY - radialTerm * startVelocity.y) / mu;
  const eccentricity = Math.hypot(eccX, eccY);
  // 近圆轨道偏心率矢量方向数值不稳：以当前位置方向为近拱点参考
  if (eccentricity < 1e-8) {
    eccX = relX / r0;
    eccY = relY / r0;
  }
  const periapsisAngle = Math.atan2(eccY, eccX);
  const semiLatusRectum = angularMomentum * angularMomentum / mu;
  // h 的符号即运动方向：位置极角 = 近拱点角 + dir·真近点角
  const direction = Math.sign(angularMomentum);
  const absMomentum = Math.abs(angularMomentum);
  const rawAnomaly = Math.atan2(relY, relX) - periapsisAngle;
  const trueAnomaly0 = wrapAngle(direction * rawAnomaly);

  const pointAt = (trueAnomaly: number): Vector2 => {
    const radius = semiLatusRectum / (1 + eccentricity * Math.cos(trueAnomaly));
    const polarAngle = periapsisAngle + direction * trueAnomaly;
    return { x: center.x + radius * Math.cos(polarAngle), y: center.y + radius * Math.sin(polarAngle) };
  };
  // 径向 (μ/h)e·sinθ、横向 h/r，按运动方向旋回调用方参考系（不叠加中心速度，由调用方换算）
  const velocityAt = (trueAnomaly: number): Vector2 => {
    const radius = semiLatusRectum / (1 + eccentricity * Math.cos(trueAnomaly));
    const polarAngle = periapsisAngle + direction * trueAnomaly;
    const radial = (mu / absMomentum) * eccentricity * Math.sin(trueAnomaly);
    const transverse = absMomentum / radius;
    return {
      x: radial * Math.cos(polarAngle) - direction * transverse * Math.sin(polarAngle),
      y: radial * Math.sin(polarAngle) + direction * transverse * Math.cos(polarAngle)
    };
  };
  const relRadiusOf = (point: Vector2): number => Math.hypot(point.x - center.x, point.y - center.y);
  const belowSurface = (point: Vector2): boolean => relRadiusOf(point) < impactRadius;
  // 只有能飞到月球影响球的首段地心轨道需要逐点求解交会时间。
  const moving = departureTime !== undefined &&
    semiLatusRectum >= (MOON.orbitRadius - MOON_SOI_RADIUS) * (1 - eccentricity);
  const epoch = moving || lunarTimes ? (departureTime ?? 0) - timeFromPeriapsis(trueAnomaly0, eccentricity, semiLatusRectum, mu) : 0;
  const timeAt = (f: number) => epoch + timeFromPeriapsis(f, eccentricity, semiLatusRectum, mu);
  const boundary = moving ? (point: Vector2, f: number) => {
    if (magnitude(point) < MOON.orbitRadius - MOON_SOI_RADIUS) return false;
    const center = moonPosition(timeAt(f));
    return Math.hypot(point.x - center.x, point.y - center.y) < MOON_SOI_RADIUS;
  } : crossesBoundary;

  // 在真近点角区间上二分事件（换段/撞击）：safe 在事件外侧、event 在事件内侧
  const bisectAnomaly = (
    safeAnomaly: number,
    eventAnomaly: number,
    isEvent: (point: Vector2, anomaly: number) => boolean
  ): { safe: number; event: number } => {
    let safe = safeAnomaly;
    let event = eventAnomaly;
    for (let iteration = 0; iteration < 48; iteration += 1) {
      const mid = (safe + event) / 2;
      if (isEvent(pointAt(mid), mid)) event = mid; else safe = mid;
    }
    return { safe, event };
  };

  // 处理一个新采样：换段点推入边界内侧供下一段接管，撞击点推入表面外侧不穿透
  const handleSample = (previousAnomaly: number, anomaly: number): ConicSegment | undefined => {
    const candidate = pointAt(anomaly);
    if (boundary(candidate, anomaly)) {
      const { event } = bisectAnomaly(previousAnomaly, anomaly, boundary);
      const exitPosition = pointAt(event);
      lunarTimes?.push(timeAt(event));
      points.push(exitPosition);
      return { points, end: "boundary", exitPosition, exitVelocity: velocityAt(event),
        encounterTime: moving ? timeAt(event) : undefined };
    }
    if (belowSurface(candidate)) {
      const { safe } = bisectAnomaly(previousAnomaly, anomaly, belowSurface);
      lunarTimes?.push(timeAt(safe));
      points.push(pointAt(safe));
      return { points, end: "impact" };
    }
    lunarTimes?.push(timeAt(anomaly));
    points.push(candidate);
    return undefined;
  };

  if (eccentricity < 1) {
    // 椭圆：偏近点角均匀采样整圈；真近点角随采样解缠绕保持单调，供事件二分使用
    const eccAnomaly0 = 2 * Math.atan(Math.sqrt((1 - eccentricity) / (1 + eccentricity)) * Math.tan(trueAnomaly0 / 2));
    let previousAnomaly = trueAnomaly0;
    for (let index = 1; index <= samples; index += 1) {
      const eccAnomaly = eccAnomaly0 + (2 * Math.PI * index) / samples;
      let trueAnomaly = 2 * Math.atan(Math.sqrt((1 + eccentricity) / (1 - eccentricity)) * Math.tan(eccAnomaly / 2));
      while (trueAnomaly < previousAnomaly) trueAnomaly += 2 * Math.PI;
      const ended = handleSample(previousAnomaly, trueAnomaly);
      if (ended) return ended;
      previousAnomaly = trueAnomaly;
    }
    // 整圈完成：末点与首点浮点级重合，强制闭合消除采样重构残差
    points[points.length - 1] = { ...points[0]! };
    return { points, end: "closed" };
  }

  // 双曲线/抛物线：真近点角采样到渐近线附近，由半径上限与事件截断
  const anomalyLimit = Math.acos(-1 / eccentricity);
  const anomalyEnd = anomalyLimit * 0.9999;
  if (trueAnomaly0 >= anomalyEnd) return { points, end: "limit" };
  let previousAnomaly = trueAnomaly0;
  for (let index = 1; index <= samples; index += 1) {
    const trueAnomaly = trueAnomaly0 + ((anomalyEnd - trueAnomaly0) * index) / samples;
    const ended = handleSample(previousAnomaly, trueAnomaly);
    if (ended) return ended;
    // 半径上限仅限双曲线分支：束缚椭圆无论多大都画整圈
    if (relRadiusOf(points[points.length - 1]!) > maxRadius) return { points, end: "limit" };
    previousAnomaly = trueAnomaly;
  }
  return { points, end: "limit" };
}

/**
 * 滑行段分段圆锥曲线预测（patched conics，仿 SFS / KSP 的影响球分段展示）：
 * - 影响球外为地心二体段；影响球内在月球随动坐标系里用相对月球速度求
 *   月心二体段（相对轨迹画回冻结月心），每段都是干净的标准圆锥曲线；
 *   直接拿惯性速度绕冻结月心求解会把慢速飞船误判为束缚捕获，画出假环月环；
 * - 段与段在影响球边界解析二分换段，边界点精确落在球面上；
 * - 椭圆按偏近点角均匀采样（poliastro sample_closed），双曲线按真近点角采样到渐近线；
 * - 触地、触月在圆锥曲线上二分出精确交点后截断；
 * - 角动量近零的径向退化轨道回退数值积分，保留月球引力与撞击截断。
 */
export function predictConicTrajectory(
  initialPosition: Vector2,
  initialVelocity: Vector2,
  startTime = 0,
  samples = CONIC_SAMPLES
): Vector2[] {
  return predictCoast(initialPosition, initialVelocity, startTime, "snapshot", samples).points;
}

/** 实飞先按飞行时间找移动的影响球，接着在交会时刻的月心参考系内作图。 */
export function predictCoast(
  initialPosition: Vector2,
  initialVelocity: Vector2,
  startTime = 0,
  frame: "snapshot" | "encounter" | "inertial" = "encounter",
  samples = CONIC_SAMPLES
): FlightPath {
  let encounterTime: number | undefined;
  let moonCenter = moonPosition(startTime);
  let moonVel = moonVelocity(startTime);
  if (magnitude(initialPosition) <= EARTH.radius) {
    return { points: predictBallisticTrajectory(initialPosition, initialVelocity, 7_200, 1_440, { x: 0, y: 0 }, startTime) };
  }

  // 径向退化轨道角动量近零，圆锥曲线口径失效：回退含月球引力的数值积分；
  // 束缚轨道窗口覆盖一个周期，非束缚轨道取固定长窗口
  const radialFallback = (): Vector2[] => {
    const energy = dot(initialVelocity, initialVelocity) / 2 - EARTH.mu / magnitude(initialPosition);
    const duration = energy < 0
      ? Math.min(2 * Math.PI * Math.sqrt(Math.pow(-EARTH.mu / (2 * energy), 3) / EARTH.mu), 36_000)
      : 14_400;
    const steps = Math.min(2_880, Math.ceil(duration / 5));
    return predictBallisticTrajectory(initialPosition, initialVelocity, duration, steps, { x: 0, y: 0 }, startTime);
  };

  const insideSoi = (point: Vector2): boolean =>
    Math.hypot(point.x - moonCenter.x, point.y - moonCenter.y) < MOON_SOI_RADIUS;

  const points: Vector2[] = [];
  let position = { ...initialPosition };
  let velocity = { ...initialVelocity };

  // SFS 式分段：影响球外走地心段，影响球内走相对速度月心段，边界解析换段
  for (let patch = 0; patch < MAX_CONIC_PATCHES; patch += 1) {
    const inside = insideSoi(position);
    const lunarTimes = inside && frame === "inertial" ? [0] : undefined;
    const segment = inside
      ? sampleConicSegment(
          moonCenter, MOON.mu, position,
          { x: velocity.x - moonVel.x, y: velocity.y - moonVel.y },
          samples, MOON.radius,
          (point) => !insideSoi(point), Number.POSITIVE_INFINITY, undefined, lunarTimes
        )
      : sampleConicSegment(
          { x: 0, y: 0 }, EARTH.mu, position, velocity, samples, EARTH.radius,
          insideSoi, CONIC_MAX_RADIUS, frame !== "snapshot" && patch === 0 ? startTime : undefined
        );
    if (segment.end === "radial") return { points: radialFallback() };
    // 月心二体解使用相对速度。接到地心航线时按每个采样时刻加回月球位移，否则入口会折转几十度。
    // 飞船进入影响球后逐渐改用随月视角，下降和环月时仍以当前月面为准。
    if (lunarTimes && segment.end !== "closed") {
      const distance = Math.hypot(position.x - moonCenter.x, position.y - moonCenter.y);
      const t = Math.max(0, Math.min(1, 4 * distance / MOON_SOI_RADIUS - 3));
      const weight = t * t * (3 - 2 * t);
      if (weight > 0) {
        const entryTime = encounterTime ?? startTime;
        for (let i = 1; i < segment.points.length; i++) {
          const future = moonPosition(entryTime + weight * lunarTimes[i]!);
          const point = segment.points[i]!;
          point.x += future.x - moonCenter.x;
          point.y += future.y - moonCenter.y;
        }
        const endTime = entryTime + weight * lunarTimes.at(-1)!;
        if (segment.end === "impact") encounterTime = endTime;
        if (segment.end === "boundary") {
          moonCenter = moonPosition(endTime);
          moonVel = moonVelocity(endTime);
        }
      }
    }
    // 拼接：后续段首点与上一段边界点重合，跳过重复
    for (let index = points.length === 0 ? 0 : 1; index < segment.points.length; index += 1) {
      points.push(segment.points[index]!);
    }
    if (segment.end !== "boundary" || !segment.exitPosition || !segment.exitVelocity) break;
    if (segment.encounterTime !== undefined) {
      encounterTime = segment.encounterTime;
      moonCenter = moonPosition(encounterTime);
      moonVel = moonVelocity(encounterTime);
    }
    position = segment.exitPosition;
    // 月心段出射速度是相对速度，换回惯性系供下一个地心段接管
    velocity = inside
      ? { x: segment.exitVelocity.x + moonVel.x, y: segment.exitVelocity.y + moonVel.y }
      : segment.exitVelocity;
  }
  return { points, encounterTime };
}

/** 接近逃逸时半长轴趋向无穷。沿当前位置向后按半径采样，避免用偏近点角做大数相减。 */
function departureArc(position: Vector2, velocity: Vector2, orbit: OrbitalElements): Vector2[] {
  const r = magnitude(position);
  const h = position.x * velocity.y - position.y * velocity.x;
  const p = h * h / EARTH.mu;
  const anomaly = (radius: number) => Math.acos(Math.max(-1, Math.min(1, (p / radius - 1) / orbit.eccentricity)));
  const start = anomaly(r);
  const angle = Math.atan2(position.y, position.x);
  const end = EARTH.radius + Math.max(0, orbit.periapsis);
  const points = [position];
  for (let i = 1; i <= 64; i++) {
    const radius = end + (r - end) * (1 - i / 64) ** 2;
    const theta = angle + Math.sign(h) * (anomaly(radius) - start);
    points.push({ x: radius * Math.cos(theta), y: radius * Math.sin(theta) });
  }
  return points;
}

/** 仅限制远超地月系统的显示范围。保留与边界的交点，避免预测末段随采样间距跳动。 */
function limitDeparture(path: FlightPath, limit: number): void {
  const i = path.points.findIndex(p => magnitude(p) > limit);
  if (i <= 0) return;
  const a = path.points[i - 1]!, b = path.points[i]!;
  const d = { x: b.x - a.x, y: b.y - a.y };
  const u = dot(a, d);
  const t = (Math.sqrt(u * u + dot(d, d) * (limit * limit - dot(a, a))) - u) / dot(d, d);
  path.points.length = i;
  path.points.push({ x: a.x + t * d.x, y: a.y + t * d.y });
}

/** 两种视角共用的瞬时轨道。反向段是当前圆锥曲线的延长线，与实际航迹分开。 */
export function mapOrbit(
  state: Pick<FlightState, "position" | "velocity" | "elapsed" | "orbit">
): FlightPath & { behind: Vector2[] } {
  const { position, velocity, orbit } = state;
  const { eccentricity: e, semiMajorAxis: a } = orbit;
  let forward: FlightPath | undefined;
  if (orbit.periapsis >= 0 || orbit.apoapsis + EARTH.radius >= MOON.orbitRadius - MOON_SOI_RADIUS) {
    forward = predictCoast(position, velocity, state.elapsed, "inertial");
    const inLunarFrame = distanceToMoonSurface(position, state.elapsed) + MOON.radius <= MOON_SOI_RADIUS;
    const openDeparture = orbit.periapsis < 0 || !Number.isFinite(a);
    if (!inLunarFrame && openDeparture && orbit.apoapsis + EARTH.radius > CONIC_MAX_RADIUS) {
      limitDeparture(forward, Math.max(CONIC_MAX_RADIUS, magnitude(position) * 1.5));
      const behind = dot(position, velocity) > 0 ? departureArc(position, velocity, orbit) : [];
      return { ...forward, behind };
    }
    if (inLunarFrame || (orbit.periapsis >= 0 && forward.encounterTime === undefined)) {
      return { ...forward, behind: [] };
    }
  }

  // 只采样地表以上的偏近点角区间。低空短弧若按整圈分配采样，往往只能分到两三个点。
  const radius = magnitude(position);
  const h = position.x * velocity.y - position.y * velocity.x;
  const b = h * Math.sqrt(a / EARTH.mu);
  const anomalyAt = (r: number) => Math.acos(Math.min(1, Math.max(-1, (1 - r / a) / e)));
  const surface = orbit.periapsis >= 0 ? 0 : anomalyAt(EARTH.radius);
  const start = dot(position, velocity) >= 0 ? anomalyAt(radius) : 2 * Math.PI - anomalyAt(radius);
  const rotation = Math.atan2(position.y, position.x) - Math.atan2(b * Math.sin(start), a * (Math.cos(start) - e));
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  const arc = (end: number) => {
    const points = [{ ...position }];
    let from = start;
    const appendTo = (to: number) => {
      const count = Math.max(64, Math.ceil(Math.abs(to - from) * CONIC_SAMPLES / (2 * Math.PI)));
      for (let i = 1; i <= count; i++) {
        const angle = from + (to - from) * i / count;
        const x = a * (Math.cos(angle) - e);
        const y = b * Math.sin(angle);
        points.push({ x: x * cos - y * sin, y: x * sin + y * cos });
      }
      from = to;
    };
    if ((start - Math.PI) * (end - Math.PI) < 0) appendTo(Math.PI);
    appendTo(end);
    return points;
  };
  return { ...(forward ?? { points: arc(2 * Math.PI - surface) }), behind: arc(surface) };
}

function wrapAngle(angle: number): number {
  const wrapped = (angle + Math.PI) % (2 * Math.PI);
  return wrapped < 0 ? wrapped + Math.PI : wrapped - Math.PI;
}

export function orbitalElements(state: Pick<FlightState, "position" | "velocity">): OrbitalElements {
  const { position, velocity } = state;
  const radius = magnitude(position);
  const speedSquared = dot(velocity, velocity);
  const radialVelocity = dot(position, velocity);
  const energy = speedSquared / 2 - EARTH.mu / radius;
  const factor = speedSquared - EARTH.mu / radius;
  const eccentricityVector: Vector2 = {
    x: (factor * position.x - radialVelocity * velocity.x) / EARTH.mu,
    y: (factor * position.y - radialVelocity * velocity.y) / EARTH.mu
  };
  const eccentricity = magnitude(eccentricityVector);
  const semiMajorAxis = energy < 0 ? -EARTH.mu / (2 * energy) : Number.POSITIVE_INFINITY;
  const apoapsis = Number.isFinite(semiMajorAxis)
    ? semiMajorAxis * (1 + eccentricity) - EARTH.radius
    : Number.POSITIVE_INFINITY;
  // 半通径公式也适用于抛物线和双曲线，避免 e 接近 1 时的大数相减。
  const momentum = position.x * velocity.y - position.y * velocity.x;
  const periapsis = momentum ** 2 / (EARTH.mu * (1 + eccentricity)) - EARTH.radius;

  return {
    apoapsis,
    periapsis,
    eccentricity,
    semiMajorAxis,
    stable: periapsis >= 100_000 && eccentricity < 0.12
  };
}


