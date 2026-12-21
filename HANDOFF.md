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
- `M` 切换火箭视角与地图。火箭视角看局部，按 `M` 查看完整预测范围。有推力时两个视角都能点「+ 推力预估」叠加橙线。
- `Esc` 暂停或继续，也可在暂停菜单重新发射。
- `R` 恢复最近安全检查点。登月后可返回关机后的近地轨道。
- `T` 在手动自由飞行中切换时间倍率。

首次进入发射台会自动显示飞行手册；飞行过程中右下角持续显示当前目标，工具栏的问号按钮可随时重新打开手册。

## 当前状态（2026-12-21）

本轮按要求从 `refactor/flight-core` 的 `9b3d7b7` 新开 `refactor/game-runtime`，保留浏览器入口和玩法。代码节点为 `6fb810d`。开发和预览服务已关，生产构建通过一次性本机静态加载验证，测试页和监听均已关闭。系统扬声器已按要求静音。

### 重构后的调用路径

1. `FlightSession.input` 接收按键和工具栏指令。`advance` 推进任务，无需加载网页、计算轨迹或启动渲染器。
2. `FixedStepClock` 管理待算时间。`FixedStepSimulator` 每步按制导计划、执行器响应、动力学、接触结算和任务阶段的顺序推进。动力学可独立调用 [advanceMotion](src/simulation/dynamics.ts)，步内碰撞定位复用同一积分器。
3. 显示时调用一次 `session.frame(scene.burnPreview)`，把返回值同时交给 `scene.update(frame, seconds)` 和 HUD。预报只保留最新状态，主线可供两个视角共用。每条线最多复用 1,040 个投影向量。
4. 本地地址的调试接口支持在任意帧开始录制。执行 `starLaunchDebug.session.record()`，完成操作后执行 `const tape = starLaunchDebug.session.stop()`。调用 `starLaunchDebug.replay(tape)` 会在独立仿真器中返回最终快照，不影响当前飞行。记录包含起始快照、操纵指令和帧间隔，不保存相机状态。

### 验收记录

- `npm test` 通过 26 个文件共 200 项，`npm run build` 类型检查与构建通过，已更新 `dist`。Three.js 分块 517.53 kB，仍有 Vite 体积提示。
- 在相同的 60 Hz 输入下，与 `9b3d7b7` 并行跑完自动任务。17,454 帧的飞行状态、任务事件、驾驶相位和检查点逐帧相同。更换计步方式后，时钟待算余量的最大差异约为 1.09 × 10⁻¹¹ 秒。接地前一帧相对月速约 2.78 m/s。
- [双视角回归测试](tests/flight-view.test.ts) 在关闭、开启推力预估时各跑完全程。未检出缺线，地图相邻帧对数缩放变化最大 0.03667，主线起始方向变化最大约 0.02478 弧度。[压力测试](tests/flight-stress.test.ts) 覆盖 2,000 个候选初态，其中 4 个初态在月球内部，另有 1,000 组随机操作回放。
- 内置浏览器在 1024×768、1280×720、1440×900 下分别完成手动入轨 5,085 帧、自动着陆 17,454 帧和 3 组各 360 帧的边界检查。合计 70,857 帧，未检出预报错帧、主线缺失、地图预测点越界、WebGL 上下文丢失或项目控制台警告与错误。手动关机后近地点约 131.9 km，远地点约 191.3 km。还检查了手册、四向操纵、自动接管与退出、暂停、恢复、两次分级、变速和重发。
- 上述长流程通过浏览器调试接口按 1/60 秒逐帧推进并调用 WebGL，截图复核 HUD 和画面。另以正常动画循环短测 1280×720 下火箭视角 150 帧、地图 120 帧，均约 59.94 fps，帧间隔 P95 均约 16.9 ms。实际录制的 269 条记录经过 JSON 回放后最终快照一致。短测不能代表全程帧率。
- [地图对照用例](tests/flight-cases.ts) 前两组由截图估算，缺少原局遥测。回落与逃逸两条路线的最近月面距离分别约 3,761 km 和 3,576 km，真实碰撞对照显示预计触月。近地主线为瞬时地心弹道，实际落点仍会受阻力和后续操纵影响。
- [火箭视角](screenshots/2026-12-21/game-runtime/1024-burn.jpg) · [同帧地图](screenshots/2026-12-21/game-runtime/1024-burn-map.jpg) · [飞掠回落](screenshots/2026-12-21/game-runtime/1280-return-map.jpg) · [开放轨迹](screenshots/2026-12-21/game-runtime/1280-escape-map.jpg) · [触月预报](screenshots/2026-12-21/game-runtime/1280-impact-map.jpg) · [月面着陆](screenshots/2026-12-21/game-runtime/1440-landed.jpg)

## 上一轮记录（2026-12-21，重力与镜头）

- 修复前的本地基线为 `32b68d8`。本轮在 `fix/gravity-and-flight-camera` 修正飞行、轨迹和镜头。开发与预览验证端口分别为 `5197`、`4197`，重启时以 Vite 输出为准。
- 实飞全程合成地球引力和月球第三体摄动。恢复月球标准引力参数 `4.9028e12 m³/s²`，保留游戏化地月距离。进近半径不再截断引力。近地画瞬时轨道，可能进入月球附近的滑行预报用 [地月积分](src/simulation/transfer.ts) 计算，按运动天体判定碰撞。
- 追踪镜头将当前可见箭体保持在屏幕中心，长度固定为 112 CSS 像素，地表和航迹体现相对运动。地图按弧段取景，交会标记不参与缩放。空心圆表示未来月球位置，当前月球遮住背后的线段。长距离开放轨迹默认显示到地心半径 60,000 km，飞远后按当前位置外扩。数值滑行预报上限为 36,000 秒或 2,400 步。
- 高速飞掠不再中途切换显示参考系。高弹道经过远地点时，反向延伸的弧段继续保留。该段是瞬时轨道的几何延长线，实际航迹另画。手动分级立即刷新阶段，逃逸时提示收油、逆向制动或用 R 恢复。
- 手动路线见 [方向键回归测试](tests/flight-view.test.ts)。按 Space 点火，2、18、49 km 分别向右转，35、105 km 分别分离再点火，65、106 km 收油。仿真时间 193 秒时向右微调，216 秒开始加油门，约 248 秒收油。

### 回归与验收

- `npm test` 通过 22 个文件共 175 项，`npm run build` 已更新 `dist`。Three.js 分块 517.53 kB，Vite 提示体积超过 500 kB。
- 双视角场景测试分别关闭、开启推力预估，各跑 17,454 帧。每帧检查镜头、箭体、地图范围、主线和方向变化。自动程序在每帧输入 1/60 秒时折合 290.9 秒着陆，接地前一帧相对月速 2.78 m/s。
- 内置浏览器的生产预览覆盖 1024×768、1280×720 和 1440×900。每种尺寸用键盘输入和固定步进分别渲染手动入轨 5,085 帧、自动着陆 17,454 帧、手动满推力逃逸 9,583 帧。手动关机后近地点 121.2 km，远地点 190.8 km。另以正常动画循环检查点火、转向、接管和地图。逐帧统计衡量模拟和 WebGL 提交，不能用来推断设备的实时帧率。
- 在独立测试页按用户截图重建高度 13,628.2 km、速度 34.98 km/s、垂直速度 32.83 km/s 和近地点 321.5 km。月球相位和姿态为估计值。连续 4,595 帧覆盖掠月、转向与地图切换，主线起始方向相邻帧变化最大约 0.0036°。另在 9,629 km 高弹道附近连续检测 324 个地图帧，径向速度由正转负，后方弧段没有消失。
- 三条路线与两组边界复现共检查 101,286 个 WebGL 帧，未检测到空预测线、地图预测点越界、上下文丢失或项目控制台错误与警告。关键节点另存 185 张截图，提交保留下列示例。
- [高速掠月](screenshots/2026-12-21/gravity/1280-flyby-boost.jpg) · [同帧地图](screenshots/2026-12-21/gravity/1280-flyby-boost-map.jpg) · [越过远地点](screenshots/2026-12-21/gravity/1280-high-ap.jpg) · [35 km 局部](screenshots/2026-12-21/gravity/1280-35.jpg) · [35 km 地图](screenshots/2026-12-21/gravity/1280-35-map.jpg) · [手动入轨](screenshots/2026-12-21/gravity/1280-orbit.jpg) · [地月交会](screenshots/2026-12-21/gravity/1280-cruise-map.jpg) · [软着陆](screenshots/2026-12-21/gravity/1280-landed.jpg)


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
