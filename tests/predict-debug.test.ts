import { describe, it, expect } from "vitest";
import { predictBallisticTrajectory, predictPoweredTrajectory } from "../src/simulation/orbit";
import { EARTH } from "../src/simulation/physics";
import { FixedStepSimulator } from "../src/game/simulator";
import rocketConfig from "../src/data/rocket.json";
import { magnitude } from "../src/simulation/vector";
import { predictionTiming, projectPredictionLine, projectTrajectoryPoint } from "../src/render/scene";

describe("推力对预测轨迹的影响诊断", () => {
  it("推力预测 vs 弹道预测应有显著差异", () => {
    const pos = { x: 0, y: EARTH.radius + 100_000 };
    const vel = { x: 1500, y: 0 };
    const horizon = 500;
    const steps = 200;
    const thrustAccel = 150; // 三级

    const ballistic = predictBallisticTrajectory(pos, vel, horizon, steps);
    const powered = predictPoweredTrajectory(pos, vel, horizon, steps, thrustAccel, 0, 0);

    console.log("弹道点数:", ballistic.length, "推力点数:", powered.length);

    // 比较第50个点的高度差异
    const bAlt = magnitude(ballistic[50]!) - EARTH.radius;
    const pAlt = magnitude(powered[50]!) - EARTH.radius;
    console.log(`第50点 - 弹道高度: ${(bAlt/1000).toFixed(1)}km, 推力高度: ${(pAlt/1000).toFixed(1)}km`);
    console.log(`差异: ${((pAlt - bAlt)/1000).toFixed(1)}km`);

    expect(pAlt - bAlt).toBeGreaterThan(10_000); // 至少10km差异
  });

  it("模拟器 predictForward 在点火/熄火时产生不同结果", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    // 将火箭放到100km高度
    sim.state = {
      ...sim.state,
      position: { x: 0, y: EARTH.radius + 100_000 },
      velocity: { x: 1500, y: 0 },
      altitude: 100_000,
      angle: 0,
      angularVelocity: 0,
      currentStage: 2,
      mass: 10_000,
      ignited: false,
      throttle: 0
    };

    // 未点火 - 弹道预测
    const coastPrediction = sim.predictForward(2000, 2);
    console.log("滑行预测点数:", coastPrediction.length);

    // 点火 - 推力预测
    sim.state = { ...sim.state, ignited: true, throttle: 1 };
    const thrustPrediction = sim.predictForward(2000, 2);
    console.log("推力预测点数:", thrustPrediction.length);

    // 比较中间某个点
    const midIdx = Math.min(50, coastPrediction.length - 1, thrustPrediction.length - 1);
    const coastAlt = magnitude(coastPrediction[midIdx]!) - EARTH.radius;
    const thrustAlt = magnitude(thrustPrediction[midIdx]!) - EARTH.radius;
    console.log(`第${midIdx}点 - 滑行: ${(coastAlt/1000).toFixed(1)}km, 推力: ${(thrustAlt/1000).toFixed(1)}km`);
    console.log(`差异: ${((thrustAlt - coastAlt)/1000).toFixed(1)}km`);

    // 推力预测的中间点应该明显更高/更远
    expect(Math.abs(thrustAlt - coastAlt)).toBeGreaterThan(1000); // 至少1km差异
  });

  it("不同油门大小产生不同预测（使用实际游戏参数）", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    // 低空场景：5km高度垂直上升
    sim.state = {
      ...sim.state,
      position: { x: 0, y: EARTH.radius + 5_000 },
      velocity: { x: 0, y: 400 },
      altitude: 5_000,
      angle: Math.PI / 2, // 垂直向上
      angularVelocity: 0,
      currentStage: 0,
      mass: 83_000,
      ignited: true,
      throttle: 0.5
    };

    // 使用低空推力时的实际 horizon（60s at low alt）
    const low = sim.predictForward(60, 0.3);

    sim.state = { ...sim.state, throttle: 1.0 };
    const high = sim.predictForward(60, 0.3);

    // 两个预测的末端高度应显著不同
    const lowEnd = low[low.length - 1]!;
    const highEnd = high[high.length - 1]!;
    const lowAlt = magnitude(lowEnd) - EARTH.radius;
    const highAlt = magnitude(highEnd) - EARTH.radius;
    console.log(`50%油门末端: ${(lowAlt/1000).toFixed(1)}km`);
    console.log(`100%油门末端: ${(highAlt/1000).toFixed(1)}km`);
    console.log(`差异: ${((highAlt - lowAlt)/1000).toFixed(1)}km`);

    // 低空全推力预测中，50% vs 100% 油门在60s内应有显著高度差异
    expect(highAlt - lowAlt).toBeGreaterThan(5_000); // 至少5km差异
  });

  it("低空位移渲染产生明显的视觉差异", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    const rocketPos = { x: 0, y: EARTH.radius + 5_000 };
    sim.state = {
      ...sim.state,
      position: rocketPos,
      velocity: { x: 0, y: 400 },
      altitude: 5_000,
      angle: Math.PI / 2,
      angularVelocity: 0,
      currentStage: 0,
      mass: 83_000,
      ignited: true,
      throttle: 0.5
    };

    const lowPoints = sim.predictForward(60, 0.3);
    sim.state = { ...sim.state, throttle: 1.0 };
    const highPoints = sim.predictForward(60, 0.3);

    // 使用低空位移渲染
    const viewHeight = 33; // 低空典型视野高度
    const lowVisual = projectPredictionLine(lowPoints, rocketPos, 5_000, viewHeight);
    const highVisual = projectPredictionLine(highPoints, rocketPos, 5_000, viewHeight);

    // 比较末端视觉位置差异
    const lowEnd = lowVisual[lowVisual.length - 1]!;
    const highEnd = highVisual[highVisual.length - 1]!;
    const visualDiff = Math.hypot(highEnd.x - lowEnd.x, highEnd.y - lowEnd.y);
    const screenPortion = visualDiff / viewHeight;
    console.log(`50%油门视觉末端: (${lowEnd.x.toFixed(2)}, ${lowEnd.y.toFixed(2)})`);
    console.log(`100%油门视觉末端: (${highEnd.x.toFixed(2)}, ${highEnd.y.toFixed(2)})`);
    console.log(`视觉差异: ${visualDiff.toFixed(2)} 场景单位 = 屏幕高度的 ${(screenPortion * 100).toFixed(1)}%`);

    // 位移渲染应产生至尐屏幕高度 15% 的视觉差异
    expect(screenPortion).toBeGreaterThan(0.15);
  });

  it("旧版 projectTrajectoryPoint sqrt 压缩下同样差异几乎不可见", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    const rocketPos = { x: 0, y: EARTH.radius + 5_000 };
    sim.state = {
      ...sim.state,
      position: rocketPos,
      velocity: { x: 0, y: 400 },
      altitude: 5_000,
      angle: Math.PI / 2,
      angularVelocity: 0,
      currentStage: 0,
      mass: 83_000,
      ignited: true,
      throttle: 0.5
    };

    const lowPoints = sim.predictForward(60, 0.3);
    sim.state = { ...sim.state, throttle: 1.0 };
    const highPoints = sim.predictForward(60, 0.3);

    // 用旧版 sqrt 映射渲染
    const lowVisual = lowPoints.map(projectTrajectoryPoint);
    const highVisual = highPoints.map(projectTrajectoryPoint);

    // 比较在屏幕可见范围内的差异（取中间点，因为末端可能已离开屏幕）
    const midIdx = Math.floor(lowVisual.length / 4); // 前1/4（屏幕可见区）
    const lowMid = lowVisual[midIdx]!;
    const highMid = highVisual[midIdx]!;
    const sqrtDiff = Math.hypot(highMid.x - lowMid.x, highMid.y - lowMid.y);
    console.log(`sqrt压缩下前1/4点视觉差异: ${sqrtDiff.toFixed(3)} 场景单位 (仅 ${(sqrtDiff/33*100).toFixed(2)}% 屏幕)`);

    // sqrt 压缩在屏幕可见范围内的差异远小于位移渲染（新推力下 <15% vs 位移渲染的数倍以上）
    expect(sqrtDiff / 33).toBeLessThan(0.15);
  });

  it("点火中的大椭圆预测覆盖整圈：滑行段回到近地点附近而非半途截断", () => {
    const sim = new FixedStepSimulator(rocketConfig);
    // 150 km 圆轨道上中油门顺向点火（新三级推力增大，满油门会直接逃逸）：
    // 短推力前瞻后仍是束缚大椭圆，预测应画完整圈
    const radius = EARTH.radius + 150_000;
    sim.state = {
      ...sim.state,
      position: { x: 0, y: radius },
      velocity: { x: 7_800, y: 0 },
      altitude: 150_000,
      angle: 0,
      angularVelocity: 0,
      currentStage: 2,
      mass: 10_000,
      ignited: true,
      throttle: 0.55
    };

    const { horizon, dt } = predictionTiming(sim.state);
    const points = sim.predictForward(horizon, dt);

    // 大椭圆一圈应回到出发半径附近；若窗口不足会停在远端高空
    const last = points.at(-1)!;
    const lastRadius = magnitude(last);
    expect(lastRadius).toBeLessThan(radius * 1.6);
  });
});
