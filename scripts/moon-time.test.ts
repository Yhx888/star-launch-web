import { test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { FixedStepSimulator } from "../src/game/simulator";

// 一次性统计脚本：测量自动驾驶地月全程各相位的任务时间与玩家真实等待时间
test("统计地月全程耗时", { timeout: 240_000 }, () => {
  const sim = new FixedStepSimulator(rocketConfig);
  sim.controls.autopilot = true;

  let lastPhase = sim.moonAutopilot.phase;
  let phaseStartSim = 0;
  let phaseStartFrame = 0;
  const rows: string[] = [];

  let frame = 0;
  for (; frame < 900_000 && !sim.state.landed && !sim.state.crashed; frame += 1) {
    if (sim.state.orbit.stable && !sim.mission.freeFlight) sim.mission.unlockFreeFlight();
    sim.update(1 / 60);
    const phase = sim.moonAutopilot.phase;
    if (phase !== lastPhase) {
      rows.push(
        `${lastPhase}: 任务时间 ${((sim.state.elapsed - phaseStartSim) / 60).toFixed(1)} min, ` +
        `真实等待 ${((frame - phaseStartFrame) / 60).toFixed(1)} s`
      );
      lastPhase = phase;
      phaseStartSim = sim.state.elapsed;
      phaseStartFrame = frame;
    }
  }
  rows.push(
    `${lastPhase}: 任务时间 ${((sim.state.elapsed - phaseStartSim) / 60).toFixed(1)} min, ` +
    `真实等待 ${((frame - phaseStartFrame) / 60).toFixed(1)} s`
  );

  console.log(rows.join("\n"));
  console.log(`总计: 任务时间 ${(sim.state.elapsed / 3600).toFixed(2)} h (${(sim.state.elapsed / 60).toFixed(0)} min), 玩家真实时间 ${(frame / 60 / 60).toFixed(1)} min (${(frame / 60).toFixed(0)} s), landed=${sim.state.landed}`);
});
