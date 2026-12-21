# 星辰发射台 Web 版交接

## 运行

```powershell
npm install
npm test
npm run build
npm run dev
```

开发地址默认为 `http://127.0.0.1:5173`，生产文件输出到 `dist`。

## 操作

- `↑` / `↓` 调整油门，`←` / `→` 调整姿态。任意方向键都能接管自动驾驶。
- `Space` 首次点火自动满推力。飞行中按一次分离，再按一次点燃下一级。
- `A` 切换自动驾驶。默认手动，直接在发射台按 `A` 可观察完整地月飞行。
- `M` 切换火箭视角与地图。青色主线（地图中为浅灰色）显示当前弹道，发动机工作时可点「+ 推力预估」叠加橙色预测线。
- `Esc` 暂停或继续，也可在暂停菜单重新发射。
- `R` 恢复最近安全检查点。登月后可返回关机后的近地轨道。
- `T` 在手动自由飞行中切换时间倍率。

首次进入发射台会自动显示飞行手册；飞行过程中右下角持续显示当前目标，工具栏的问号按钮可随时重新打开手册。

## 当前状态（2026-12-21）

- 固定三级火箭已跑通发射、两次分级、稳定入轨、奔月与软着陆。自动驾驶达到稳定轨道后收油并等候窗口，下降时分别控制月面法向速度和横向漂移。7 月记录的入轨停滞与着陆坠毁均已解决。
- 复现了转向后火箭视角只剩前半条预测线、分级时曲线突变的问题。两个视角现在共用等比例的当前弹道。后方弧段是按当前速度反推至地表的几何延长线，实际飞过的路线另用细金线表示。橙线按当前油门再推进约 1–6 秒后滑行，继续操作或空气阻力都会改变落点。
- 接近逃逸时，远超地月系统的开放轨迹限制显示范围，默认半径 60,000 km，飞船远离地球时边界随距离外扩。无换段、无碰撞的椭圆仍闭合。近月最后 5 km 使用局部取景。远地点文字避开箭身，近地尾焰根据喷口朝向和离地间隙调整。
- `npm test` 通过 22 个文件共 166 项，`npm run build` 已更新 `dist`。Three.js 分块 517.53 kB，触发 Vite 体积提示。
- 手动实飞参考 [方向键与场景回归测试](tests/flight-view.test.ts)。按 Space 点火，2、18、49 km 分别向右转向，35、105 km 分别分离再点火，65、106 km 收油。仿真时间 193 秒时向右微调，216 秒开始加油门，约 248 秒收油。固定 60 fps 按键序列关机后近地点 128.8 km，远地点 190.6 km。
- 60 fps 固定帧输入的自动飞行共 17,467 帧，折合 291.12 秒。首次稳定关机后近地点 144.03 km、远地点 146.00 km，接地前一帧相对月面速度 2.73 m/s。另以 30、90、120、144 fps 输入复验，均在 5 分钟预算内着陆。
- 生产预览在内置浏览器验收 1024×768、1280×720、1440×900，每个尺寸 64 张[关键截图](screenshots/2026-12-21/flight/)。真实键鼠输入配合固定步进推进到关键节点，另用实时帧复查返回轨道、重发、转向、地图和接管。检查点未发现投影点出屏、HUD 面板重叠、WebGL 上下文丢失或控制台报错。
- 截图对照：[修复前](screenshots/2026-12-21/old-r35.jpg)、[35 km 火箭视角](screenshots/2026-12-21/flight/1280-35.jpg)、[同帧地图](screenshots/2026-12-21/flight/1280-35-map.jpg)、[预估](screenshots/2026-12-21/flight/1280-16-burn.jpg)、[手动入轨](screenshots/2026-12-21/flight/1280-orbit.jpg)、[奔月](screenshots/2026-12-21/flight/1280-cruise.jpg)、[近月](screenshots/2026-12-21/flight/1280-lunar.jpg)、[着陆](screenshots/2026-12-21/flight/1280-landed.jpg)。
- 已知规格差异仍在。缩距地月系统沿用 `src/simulation/physics.ts` 中的月球引力参数 `1.96112e13 m³/s²`，是项目规范 §5.1 所列数值的 4 倍。`tests/physics.test.ts` 明确要求强化后的月面引力，调整该参数需同时重新验证飞掠、交会和着陆。

## 2026-07-31 历史排查记录（已解决）

以下仅保留当时的诊断证据。旧分支、行号及待查项均已过期，当前状态见上。

- 当时从发射开始全程自动飞行，`ASCENT` 在约 141 km 处持续，未进入等待窗口。
- 当时月面着陆探针在距月面 5.5 m 处相对速度仍为 689.8 m/s。

<details>
<summary>当时的临时改动与实验数据</summary>


- **timeScale 16× 修复已落盘**：`src/game/autopilot.ts` circularizePlan（167-190 行）返回 `timeScale: state.orbit.stable && state.orbit.periapsis < ATMO_FREE_PERIAPSIS ? 16 : 1`。原因：RAISE_BURN_DV=35 只在近地点切向加速抬远地点（144→262km），近地点永远是当前点，必须等火箭绕到远地点（2654s/圈）点火才能抬近地点，1× 下永远等不到。16× 已确认生效。
- 修复后 TLI/SOI 与无大气几乎一致（TLI 13.47Mm/9597 m/s、SOI 3960 m/s）。

### 证据链（诊断实验，全部可复跑）

诊断文件：`tests/diag-physics.test.ts`、`tests/diag-control.test.ts`、`tests/diag-ascent.test.ts`、`tests/diag-step.test.ts`、`tests/diag-consistency.test.ts`、`tests/diag-script.ts`（vite-node 直跑，`npx vite-node tests/diag-script.ts`；vitest 的 stdout 捕获不稳定，可靠诊断通道是 vite-node）。

1. **物理层正确**：纯 `stepFlight` 600k 步完美绕椭圆（|r| 6515→6629→6573km、|v| 7857→7722）。
2. **模拟器层正确**：构造 r=6515km/v=7857 状态注入新 `FixedStepSimulator` 实例（含自动驾驶），绕椭圆 6515→6633→6515 → TLI（v=9621）→ 奔月 → DESCENT 刹车，全程正常。
3. **全流程异常（复现条件）**：从发射开始连续运行模拟器（`sim.controls.autopilot=true`，发射→入轨→unlockFreeFlight），入轨后 v 恒 = 7856.8（**精确等于 circularizePlan 的 desired = vCirc+35**），做纯圆周运动：|pos| 恒定 6515.16km、位置角匀速转、v 恒纯切向领先位置 90°；r 以 -0.013 m/s 线性收缩（4500s 降 60m）；thr=0.000。
4. **数学矛盾**：v²/r = 9.4747 m/s² 需要的向心加速度，实际只有重力 9.3905（近地轨道月球摄动 = 0 是 SOI 权重设计，`moonInfluenceWeight`：1.5×SOI≈8994km 外为 0，近地轨道 13485km 超出，非 bug）。缺口 0.084 m/s² 无来源，但 r 恒定不漂。
5. **增量实验**：每帧 Δpos=2095m=7856.8×32/120（正常圆周）；但 Δv 每步比重力×dt 多约 **0.00118 m/s（= 幽灵加速度 0.139 m/s² 向内 + 0.030 m/s² 向后）**，恒定存在。不是月球（SOI=0）、不是阻力（1.3e-4）、不是推力（thr=0）、不是重力旋转二阶效应（~0.003）。
6. **分叉实验（决定性）**：在 t=200.05s 保存精确快照（JSON 序列化无损）后：
   - 分支A 纯 stepFlight：绕椭圆正常。
   - 分支B/D 新实例 + 快照（freeFlight=true）：绕椭圆正常（D 输出 phase=WAIT scale=64）。
   - **分支C 原实例继续（同一快照状态）：收缩钉死（|pos| 6515.158 恒定），复现异常！**
   - 结论：**同一 state、同一 stepFlight，原实例异常、新实例正常 → 差异在 FixedStepSimulator 实例内部状态。**

### 已排除（不用再查）

- `src/game/mission.ts` 全部：unlockFreeFlight 只设标志、update 无副作用、saveCheckpoint 纯复制。
- `src/game/simulator.ts` update（142-164）/applyControls（166-209）：只改 angle/angularVelocity/throttle，不碰 position/velocity。
- `src/simulation/flight.ts` stepFlight：标准半隐式欧拉，无冻结/覆盖分支。
- `src/simulation/physics.ts`：SOI 权重（50-55 行）与月球摄动（61-71 行）是设计；moonPosition 解析正常。
- `src/simulation/orbit.ts` orbitalElements：标准公式，orbit 参数与 r/v 一致（打印无误）。
- autopilot.ts circularizePlan：**只输出 targetAngle/throttle/timeScale，没有 velocity 赋值**（初始假设已推翻）。

</details>

## 旧平台与环境检查

登记清单：

- `android/`
- `core/`
- `desktop/`
- `.gradle/`
- `gradle/`
- Gradle 残留文件：`local.properties`、`gradlew`、`gradlew.bat`、`settings.gradle(.kts)`、`build.gradle(.kts)`

### 清理状态（存在性验证）

2026-12-21 复核未发现上述路径，`ANDROID_HOME`、`ANDROID_SDK_ROOT` 为空，PATH 和项目源码中未发现 Android SDK 路径。本次仅核验环境，保留通用 JDK。
