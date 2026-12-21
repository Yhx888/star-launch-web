import { orbitalElements } from "../src/simulation/orbit";

// 两张地图缺少遥测，保留按地月位置和曲线形状反推的近似初值，单位为米和秒。
function initial(x: number, y: number, vx: number, vy: number, elapsed: number) {
  const position = { x, y }, velocity = { x: vx, y: vy };
  return { position, velocity, elapsed, orbit: orbitalElements({ position, velocity }) };
}

export const returning = initial(770_000, 7_580_000, 6888, 5754, 295);
export const escaping = initial(1_200_000, 7_910_000, 7485, 6626, 308);
export const lunarImpact = initial(2_429_889.914, 6_055_389.237, 9075.59869, -3292.0909, 5668.667);

// 根据地图中月球的圆心、半径和地心遥测还原。飞船正在离月，滑行终点在地球。
export const lunarDeparture = initial(14_397_567.246, 16_706_088.238, 2548.37875, -462.45622, 1319.22909);
