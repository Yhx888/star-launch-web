// 二分定位：原实例继续 vs 原实例+快照覆盖，找"实例历史"副作用
import rocketConfig from "../src/data/rocket.json";
import { FixedStepSimulator } from "../src/game/simulator";
import { magnitude } from "../src/simulation/vector";

// 公共准备：从发射跑到 t=200s，保存快照
const sim = new FixedStepSimulator(rocketConfig);
sim.controls.autopilot = true;
while (sim.state.elapsed < 200 && !sim.state.landed) sim.update(1 / 60);
const snapshot = JSON.parse(JSON.stringify(sim.state));
console.log(`快照 t=${snapshot.elapsed.toFixed(2)}s |pos|=${(magnitude(snapshot.position) / 1000).toFixed(6)}km |v|=${magnitude(snapshot.velocity).toFixed(4)} phase=${sim.moonAutopilot.phase} scale=${sim.timeScale}`);
sim.update(1 / 60); // 消耗残余 accumulator

// 分支C：原实例继续（快照已消耗）
console.log("=== 分支C：原实例继续（模拟发射后直接运行） ===");
{
  const s = sim;
  let last = 0;
  for (let i = 0; i < 10_000; i += 1) {
    s.update(1 / 60);
    if (s.state.elapsed - last >= 500) {
      last = s.state.elapsed;
      console.log(`[t=${s.state.elapsed.toFixed(0)}s] |pos|=${(magnitude(s.state.position) / 1000).toFixed(3)}km |v|=${magnitude(s.state.velocity).toFixed(1)} thr=${s.state.throttle.toFixed(3)} phase=${s.moonAutopilot.phase} scale=${s.timeScale}`);
    }
  }
}

// 分支D：新实例 + 快照（对照，预期绕椭圆）
console.log("=== 分支D：新实例 + 快照（对照） ===");
{
  const s = new FixedStepSimulator(rocketConfig);
  s.state = JSON.parse(JSON.stringify(snapshot));
  s.controls.autopilot = true;
  s.mission.freeFlight = true;
  let last = 0;
  for (let i = 0; i < 10_000; i += 1) {
    s.update(1 / 60);
    if (s.state.elapsed - last >= 500) {
      last = s.state.elapsed;
      console.log(`[t=${s.state.elapsed.toFixed(0)}s] |pos|=${(magnitude(s.state.position) / 1000).toFixed(3)}km |v|=${magnitude(s.state.velocity).toFixed(1)} thr=${s.state.throttle.toFixed(3)} phase=${s.moonAutopilot.phase} scale=${s.timeScale}`);
    }
  }
}
