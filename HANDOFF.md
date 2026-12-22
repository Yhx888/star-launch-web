# 星辰发射台 Web 版交接

## 运行

```powershell
npm install
npm run verify
npm run dev
```

开发地址默认为 `http://127.0.0.1:5173`，生产文件输出到 `dist`。`npm run verify` 依次运行 `npm test`、`npm run build`、静态校验测试及生产资源检查。单独测量无界面航程和预报耗时可执行 `npm run benchmark`。

## 操作

- `↑` / `↓` 调整油门，`←` / `→` 调整姿态。任意方向键都能接管自动驾驶。
- `Space` 首次点火自动满推力。飞行中按一次分离，再按一次点燃下一级。
- `A` 切换自动驾驶。默认手动，直接在发射台按 `A` 可观察完整地月飞行。
- `M` 切换火箭视角与地图。火箭视角看局部，按 `M` 查看完整预测范围。有推力时两个视角都能点「+ 推力预估」叠加橙线。
- `Esc` 暂停或继续，也可在暂停菜单重新发射。
- `R` 恢复最近安全检查点。登月后可返回关机后的近地轨道。
- `T` 在手动自由飞行中切换时间倍率。

首次进入发射台会自动显示飞行手册；飞行过程中右下角持续显示当前目标，工具栏的问号按钮可随时重新打开手册。

## 当前状态（2026-12-22，帧时与画面复测）

本地分支 `codex/coastal-launch`。与 `ac5bed8` 相比，本次集中改动渲染、首屏、显示指引和本机计时，飞行模型、控制规则、回放和存档格式保持原样。[对照图和逐项检查](VISUAL_PLAN.md#第二轮复核) 记录可见差异。

### 已完成的验证

- `npm run verify` 共 33 个测试文件、284 项通过，核心与全工程类型检查、生产构建、两项静态校验均通过。7 项资源逐项 gzip 合计 175.9 KiB。Vite 仍提示 Three.js 分块大于 500 kB，实际为 514.95 kB，gzip 后 129.83 kB。
- `npm run benchmark` 覆盖两种引力配置的预报压力和随机回放，30 / 60 / 120 / 144 Hz 与混合间隔的自动驾驶均在 291.37–291.84 秒内软着陆。这里用帧间隔累计航程，浏览器实测另列。
- 在内置浏览器的生产预览中逐帧运行手动与自动任务。首次进入检查首页和手册，再试四个方向键、接管、暂停、恢复和重发。3 / 16 / 35 km 在同一状态分别开关推力预估并切图，随后手动分离、点火两次，入轨后收油和调速。自动任务从发射台飞到月面，再按 R 返回关机轨道。三种视口都重新检查了首屏就绪、主面板边界、标注、画布位置和控制台。

| 视口 | 手动入轨 / 帧 | 自动登月 / 帧 | 可见顶点最大误差 / CSS 像素 | 地图最大范围占比 |
| --- | ---: | ---: | ---: | ---: |
| 1024×768 | 5,089 | 17,503 | 0.00003066 | 63.03% |
| 1280×720 | 5,089 | 17,503 | 0.00003630 | 60.56% |
| 1440×900 | 5,089 | 17,503 | 0.00004174 | 68.45% |

合计 67,776 帧。渲染丢失、缺线、陈旧预报、意外恢复均为 0，控制台未发现项目错误或警告。箭体居中与 112 CSS 像素长度的最大误差均小于 0.000001 CSS 像素。几何体数量峰值从 55 降到 22。固定输入的帧数不含另行操作的接管测试，也不用于计算 FPS。

### 两次完整实时飞行

生产预览 `npm run preview -- --port 5196 --strictPort`，1440×900。进入驾驶后执行本机诊断 `window.starLaunchDebug.measure(true)`，按 A，进入等待窗口时按 M，动力下降开始时再按 M。使用正常动画循环，保留原始帧间隔。着陆后读取 `window.starLaunchDebug.stats`，再按 R。实时观察保持开启，未暂停或人工步进。两次均有 9,250 个地图帧。

| 版本 | 航程 / 秒 | 帧数 | 平均 FPS | 间隔 P50 / P95 / P99（ms） | 最大间隔（ms） | 超过 33.43 ms |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| 上轮 `ac5bed8` | 291.83 | 16,436 | 56.32 | 17.7 / 18.3 / 18.6 | 304.3 | 2 |
| 本轮首屏修复前 | 291.74 | 17,486 | 59.94 | 16.7 / 17.0 / 17.1 | 33.4 | 0 |
| 本轮最终构建 | 291.79 | 17,490 | 59.94 | 16.7 / 17.0 / 17.1 | 17.5 | 0 |

- 长帧沿用项目阈值 `1000 / 30 + 0.1` ms。第一趟最大值 33.4 ms，接近两次刷新。第二趟所有游戏回调均低于 16.67 ms，P95 / P99 / 最大值为 1.5 / 2.0 / 4.0 ms。推进、预报、绘制提交、HUD、逐段检查各自峰值为 1.2 / 3.0 / 3.8 / 1.0 / 0.7 ms，峰值出现在不同帧。最终版可见顶点最大误差 0.00003253 CSS 像素。
- 另一次未完成的测量中，观察连接中断，后台标签约每秒刷新一次。234.86 秒记录 11,010 帧，52 个长间隔，最大 1,001.5 ms。保留样本中一次间隔 1,001.3 ms，上一帧工作 0.6 ms，两次回调之间的空档为 1,000.8 ms。恢复观察后从发射台重测，没有从完整航程里删除慢帧。
- [计时器](src/platform/diagnostics.ts) 的 `realTime.work` 记录回调内各段耗时，`realTime.stalls` 保留最长的 16 次长间隔和前后工作量。统计只在本机主动测量时开启。回调计时不包含 GPU 最终显示时间。上轮未记录分段数据，无法事后确定 304.3 ms 的原因，也不能把两趟差异全部归于代码。
- 临时预览已关闭，开发地址 `http://127.0.0.1:5173/` 保留。未发现旧 Android 目录、local.properties、Android 环境变量或 PATH 残留。

## 历史状态（2026-12-22，海岸发射港）

飞行和预报修复以 `44c7a10` 保留在 `refactor/game-runtime`。画面升级单独放在 `codex/coastal-launch`。[升级清单与实机对比](VISUAL_PLAN.md) 列出参考出处、七项实施结果和审核图。本轮沿用原物理、操控、回放与存档格式。

- [港口](src/render/launchSite.ts) 把静态轴测建筑按遮挡次序写到同一个网格。海湾水线在 SVG 高度的 59%，[场景](src/render/scene.ts) 按发射台投影控制纵向缩放，天空顶边固定。最初整层平移会留下横缝，内部滚动还会使控件聚焦时画布上移。复测时同时检查投影中心和画布的实际屏幕位置。
- [天体表面](src/render/planet.ts) 以天体局部坐标采样。云带和月坑随像素采样跨度分级淡出。在 1024×768 的 35 km 手动地图，取 x = 350–680、y = 500–672 的区域，绿色通道与上方相邻像素的绝对差均值从 11.63 降至 1.24，P95 从 35 降至 6。该值只检查局部纹理密度。
- `npm run verify` 通过 33 个文件共 271 项测试、核心和全工程类型检查、生产构建、两项静态检查。7 项资源逐项 gzip 合计 173.1 KiB。Three.js 分块 514.95 kB，Vite 仍有体积提示。没有新增依赖。

### 生产版逐帧验收

内置浏览器通过独立端口运行 `npm run preview -- --port 5196 --strictPort`。以 60 Hz 固定输入分别测试手动入轨和自动登月。另查首次手册、四向按键、接管、暂停恢复、检查点、手动调速、着陆后返回关机轨道、重新发射。3、16 和 35 km 均检查两种视角和推力预估的开关。

| 视口 | 手飞至稳定关机 / 帧 | 自动至软着陆 / 帧 | 最大可见顶点误差 / CSS 像素 | 地图最大范围占比 |
| --- | ---: | ---: | ---: | ---: |
| 1024×768 | 5,089 | 17,503 | 0.00003066 | 63.03% |
| 1280×720 | 5,089 | 17,503 | 0.00003630 | 60.56% |
| 1440×900 | 5,089 | 17,503 | 0.00004174 | 68.45% |

两条主流程合计 67,776 帧。渲染丢失、缺线、陈旧预报、意外恢复均为 0。三种尺寸下箭体中心误差小于 0.000001 CSS 像素，轴向长度保持 112 CSS 像素。单局几何体数量峰值 55，控制台未见项目错误或警告。固定输入不衡量真实刷新率。

复现时在本机的 `window.starLaunchDebug` 上调用 `setManual(true)` 清零统计，以 `step(n, until)` 推进并提交每个固定输入帧，在 `stats` 中检查结果。手动操作点见 [飞行视图测试](tests/flight-view.test.ts)。自动任务从发射台按 A，开启推力预估，在 112 km 左右切地图，进入动力下降后切回火箭。实时计量另从发射台调用 `measure(true)`，按 A 后由正常动画循环推进至着陆，读取 `stats.realTime`。

### 实时表现与限制

- 1440×900 内置浏览器生产版从点火至月面软着陆 291.83 秒，16,436 帧，其中地图 8,691 帧。平均 56.32 FPS，帧间隔 P50 / P95 / P99 为 17.7 / 18.3 / 18.6 ms。超过 33.43 ms 共 2 帧，最长 304.3 ms。等待窗口和动力下降期间各记录到一次。浏览器未保留对应的长动画帧记录，原因尚未定位。本次不能证明所有设备都能持续流畅。
- 内置浏览器最初未持续输出画面时约每秒一次刷新。正式测量重新开始，启用浏览器实时画面观察，按正常 `requestAnimationFrame` 推进，在入轨后和动力下降时各按一次 M。未通过修改时钟、步长或倍率加速，保留了全部长帧。验收后已关闭观察和临时预览，恢复浏览器尺寸与显示设置。开发服务 5173 保留。
- `npm run benchmark` 通过全部 9 项。30、60、120、144 Hz 和混合输入均在 291.37–291.84 秒内完成任务。两种物理模型合计检查 1,381,702 个轨迹点，各 1,000 组随机输入回放。正式模型的随机预报中，11 组因时长、1 组因步数截止，预报保留延伸标志。
- 复核未发现旧平台目录、`local.properties`、Android 环境变量或 PATH 中的 Android SDK。未调整系统配置。

## 历史状态（2026-12-22，地月分段引力与离月返地）

在 `refactor/game-runtime` 的 `4ff39e9` 上继续。正式入口采用移动影响球，旧回放仍可按地月摄动模型推进。保留原有缩距、火箭、美术和浏览器入口。

- [引力和换段](src/simulation/world.ts) 同时供 120 Hz 实飞和远距预报使用。月心段在随月参考系中满足二体运动。点火、再入和跨天体的全程曲线不能用一条椭圆代替。
- [轨迹预报](src/simulation/orbit.ts) 为整圈留在影响球内的轨道计算月心椭圆。远地点扫过月球轨道带时先判定是否交会。长周期弹道按周期覆盖返程，仍有显示范围和 4096 步上限。再入计入当前级阻力。
- [投影](src/render/trajectory.ts) 按整条预报是否留在近月区判断是否随月。旧投影把离月返地的落点也跟着未来月球平移，导致回环和悬空断线。手动指引随预报更新，方向键接管立即替换旧提示。
- 先用 `npm test -- tests/patched-flight.test.ts tests/flight-core.test.ts tests/flight-stress.test.ts tests/flight-view.test.ts` 在无浏览器环境复测物理、预报、镜头与线段。重点用例包括[截图近似初态](tests/flight-cases.ts)中的 `lunarDeparture`、奔月点火第 9294 帧、长周期样本 247 和移动月球进出边界。完整构建后集中做三视口验收。

### 验证结果

- `npm run verify` 通过 33 个文件共 268 项测试、两轮类型检查、生产构建和 2 项静态检查。5 项资源逐项 gzip 共 165.5 KiB，Three.js 分块 517.54 kB 仍有 Vite 体积提示。
- `npm run benchmark` 在 30、60、120、144 Hz 和混合帧间隔下均稳定入轨、软着陆并可返回轨道，按输入间隔累计 291.37–291.84 秒。新旧模型各 1,996 个有效初态、1,000 组随机操作回放，合计 1,381,702 个预报点。新模型有 11 次时限截止和 1 次积分步数截止，界面标为继续延伸。
- 内置浏览器生产版以固定 60 Hz 输入检查 1024×768、1280×720、1440×900。每种视口统计手动入轨 5,089 帧、离月到低空 8,048 帧、自动登月 17,503 帧，合计 91,920 帧。没有渲染丢失、缺线、陈旧预报或意外恢复。可见线段最大顶点误差低于 0.000042 CSS 像素。另检查手册、接管、暂停、切换视角、两次分级、触地恢复、登月后返回轨道和重发。控制台无项目警告及错误。本轮未计量实时 FPS。
- 通过本机诊断载入按截图反推的近似位置和速度。三级关机案例的预报落点与 120 Hz 实飞相差约 3.2 mm。该数值仅代表这组初态在游戏模型内的吻合程度。验收时使用独立预览端口，验收后关闭，保留原开发服务。
- 关键画面见[离月地图](screenshots/2026-12-22/patched/1280-departure-map.jpg)、[火箭近景](screenshots/2026-12-22/patched/1280-departure-rocket.jpg)、[奔月点火](screenshots/2026-12-22/patched/1280-9294.jpg)、[地月交会](screenshots/2026-12-22/patched/1440-approach.jpg)和[月面着陆](screenshots/2026-12-22/patched/1024-LANDED.jpg)。

### 公开资料与独立实现

[分段二体教材](https://orbital-mechanics.space/interplanetary-maneuvers/introduction.html) 说明按主天体分段的适用条件。[Orekit](https://www.orekit.org/site-orekit-latest/apidocs/org/orekit/propagation/events/RelativeDistanceDetector.html) 提供移动目标距离事件的参照。[poliastro](https://github.com/poliastro/poliastro/blob/main/tests/tests_twobody/test_propagation.py) 和 [Moonshot](https://github.com/dgreenheck/moonshot) 提供轨道传播对照、完整任务验收的参考。SFS [社区说明](https://spaceflight-simulator.fandom.com/wiki/Gravitational_sphere_of_influence) 仅用来理解玩法。公开资料无法确认原作内部实现，本项目未引入第三方游戏代码或新增依赖。

## 上一轮（2026-12-22，检查点、双视角轨迹和全程验收）

本地分支 `refactor/game-runtime` 从 `1bed129` 继续，代码和测试到 `cfc3cbb`。本轮保留 Web 平台、物理参数和美术。开发与验收服务已关闭，默认播放设备仍静音。

### 本轮改动

- [驾驶与恢复](src/game/mission.ts) 在有效分级、稳定近地轨道收油时保存检查点。回落重过 100 km、未点火时改变油门都不会覆盖上一次安全状态。修复了短按收油后立即恢复会丢失变轨结果的问题。
- [自动驾驶](src/game/autopilot.ts) 按相对转动方向识别错过的窗口。发射台待机不消耗窗口。按方向键接管时立即解除自动加速，同帧按 T 仍能调速。奔月燃烧期间短暂修正姿态后，仍在点火窗口内可继续原计划。
- [轨迹缓冲](src/render/lines.ts) 用双精度先求相对飞船的位移，再写入单精度线段。近月最后 6 米的 120 个测试位置中，改动前火箭视角和地图端点误差最高分别为 0.987 和 0.435 CSS 像素，改动后均低于 0.01。历史航迹循环使用 520 个顶点，压力测试写入 20 万次。
- [本地进度](src/platform/storage.ts) 遇到读失败时保护未知旧纪录。回放拒绝矛盾的接触状态、未来检查点和无法推进的时钟。[界面](src/ui/shell.ts) 限制菜单焦点，过期通知退出无障碍树，重新发射清空上次任务提示。

### 最终生产构建的验收结果

- `npm run verify` 通过 32 个文件的 244 项 Vitest 测试、核心与全项目类型检查、生产构建和 2 项 Node 静态检查。5 项资源逐项 gzip 共 164.2 KiB。Three.js 分块 517.54 kB，仍有 Vite 的 500 kB 体积提示。
- `npm run benchmark` 串行验证 30、60、120、144 Hz 和混合间隔，五条航程分别为 290.60、290.90、291.15、291.15、291.08 秒。着陆前一帧相对速度 2.77–2.81 m/s。1,996 个有效初态、693,675 个预报点和 1,000 组随机指令回放通过，单次预报 P95 约 0.72 ms。以 60 Hz 从发射到着陆逐帧对比 `1bed129`，正常自动驾驶的 17,454 份完整模拟快照均一致。
- 在 18 个时刻分别右转或降油门 6 帧再交还自动驾驶，36 次无界面试飞均软着陆。双视角预估开关回归各 17,454 帧，地图相邻帧对数缩放差最大 0.03667，主线起始方向变化最大约 0.02478 弧度。

| 内置浏览器航程 | 检查帧数 | 结果 |
|---|---:|---|
| 1024×768、1280×720、1440×900 各手动入轨及自动登月，最小窗口另跑地图手动驾驶 | 72,702 | 手动关机近地点 131.9 km，远地点 191.3 km。自动均着陆 |
| 1280×720 奔月点火时右转 6 帧再按 A | 17,457 | 继续奔月并软着陆 |
| 1280×720 全程固定火箭视角 | 17,454 | 软着陆，箭体居中且长度保持 112 CSS 像素 |
| 1280×720 真实动画循环，途中切换视角、开启推力预估 | 17,443 | 291.003 秒完成，15,845 条操作与时间记录经 JSON 回放后完整终态一致 |

以上十次航程共 **125,056 帧**。前三行以 1/60 秒驱动正式绘制。未检出主线或局部线段缺失、预报错帧、地图越界、意外恢复或绘制中断。屏内轨迹顶点单精度量化误差最大约 0.000044 CSS 像素，该值不衡量最终显示器的栅格化误差。另复核 182 张不同文件名的截图，未检出面板重叠。断开 WebGL 上下文时飞行暂停，恢复前后快照一致。检查了菜单焦点、着陆休眠、重发清空提示和浏览器无障碍树。验收页没有项目控制台错误或警告。

实时一局中地图占 9,083 帧，平均 59.94 FPS。帧间隔 P50 为 16.7 ms，P95 与 P99 均为 16.9 ms，最长 17.5 ms，超过 33.43 ms 的长帧 0 次。结果仅代表本次本机运行。

### 复测入口

在 localhost 或 127.0.0.1 的发射台关闭手册后，执行 `const d = window.starLaunchDebug`。用 `d.measure(true)` 和 `d.session.record()` 开始统计与录制，再按 A。着陆后执行 `d.measure(false)`，读取 `d.stats.realTime` 和 `d.stats.maxPathError`。调用一次 `d.session.stop()` 取得记录。旧的 `d.setManual(true)` 和 `d.step(n)` 仍用于固定时间逐帧复测，切换模式会清空统计。每帧的 `missing` 检查包含三条线的可见性、段数、每段首尾点和有限性。具体按键路线与故障注入见 [飞行与视角测试](tests/flight-view.test.ts)、[操作测试](tests/application.test.ts) 和 [宿主测试](tests/browser-host.test.ts)。

[手动分级前](screenshots/2026-12-22/runtime/verified/1024-map-drive.jpg) · [同帧火箭视角](screenshots/2026-12-22/runtime/verified/1440-burn.jpg) · [同帧地图](screenshots/2026-12-22/runtime/verified/1440-burn-map.jpg) · [三级点火](screenshots/2026-12-22/runtime/verified/1280-live-ignite3.jpg) · [地月转移](screenshots/2026-12-22/runtime/verified/1280-live-transfer.jpg) · [最后几米](screenshots/2026-12-22/runtime/verified/1280-live-final-metres.jpg) · [月面着陆](screenshots/2026-12-22/runtime/verified/1280-live-landed.jpg)

[显卡恢复](screenshots/2026-12-22/runtime/verified/1280-context-restored.jpg) · [回落后恢复](screenshots/2026-12-22/runtime/verified/1280-recovered.jpg) · [轨道微调恢复](screenshots/2026-12-22/runtime/verified/1280-micro-R.jpg) · [奔月中途接管](screenshots/2026-12-22/runtime/verified/1280-tli-rejoin.jpg) · [接管后着陆](screenshots/2026-12-22/runtime/verified/1280-rejoin-landed.jpg)

## 历史记录（2026-12-21，运行时基础设施）

`refactor/game-runtime` 在 `c6ec6d5` 基础上继续重构，代码与测试到 `522e69e`。保留 Web 入口、飞行参数和美术。临时静态监听与验收页均已关闭。

### 修改和排查入口

- [FlightGame](src/game/application.ts) 接收菜单、工具栏和按键操作，统一决定是否推进。物理和游戏目录可通过 `npm run check:core` 单独检查，不加载浏览器或 Node 类型。
- [宿主](src/platform/browser.ts) 把操作交给游戏，把同一帧交给场景和 HUD。页面隐藏、进入缓存、丢失 WebGL 上下文都由 [帧循环](src/platform/frameLoop.ts) 挂起。排查重复操作和恢复跳帧时先跑 [宿主测试](tests/browser-host.test.ts)。
- [取景](src/render/framing.ts)、[空间投影](src/render/projection.ts) 和 [线段缓冲](src/render/lines.ts) 已分离。核对完整弧线用地图，核对箭体中心和固定长度用火箭视角。火箭视角允许长弧延伸至画面外。
- [飞行记录](src/game/recording.ts) 使用版本 1。新记录携带火箭物理配置标识，旧记录仍需通过快照和指令校验。帧数和操作条数各限 120,000。飞行记录包含物理和操纵状态，镜头操作需在验收时另行执行。

### 如何复现

1. 在 `localhost` 或 `127.0.0.1` 上进入发射台并关闭手册。执行 `const d = window.starLaunchDebug` 和 `d.setManual(true)`，切换到逐帧模式。每次调用 `setManual` 都清空统计。
2. 用真实按钮或按键发出指令。按 A 后执行 `d.step(18000, g => g.session.sim.state.orbit.stable)` 可停在入轨时刻。按 M 切换视角，执行 `d.step(18000)` 到着陆。手动路线的高度和持键帧数见 [方向键测试](tests/flight-view.test.ts)。
3. `d.stats` 累计正式绘制的检查结果。核对 `missing`、`stale`、`loss`、`recovered` 是否为零，地图 `maxBounds` 应小于 1。火箭的 `maxCenter` 和 `maxLengthError` 分别按 0.1、0.05 CSS 像素检查。完成后执行 `d.setManual(false)` 恢复普通动画。
4. 复现物理问题时在操作前执行 `d.session.record()`，结束时执行 `const tape = d.session.stop()`。用 `d.replay(JSON.parse(JSON.stringify(tape)))` 在独立模拟器中重放，和录制终点的 `d.simulator.snapshot()` 比较。

### 本轮实测

- `npm run verify` 通过 31 个文件的 224 项 Vitest 测试、两套类型检查、生产构建及 2 项 Node 静态检查。5 项生产资源逐项 gzip 合计 162.8 KiB。Three.js 分块 517.53 kB，Vite 仍提示超过 500 kB。最终构建与浏览器加载的 5 项资源逐一比对，内容一致。
- 以 60 Hz 输入与 `c6ec6d5` 对照，17,454 帧完整快照一致。另从两次分级、每次自动驾驶相位转换和着陆后的恢复分别做 JSON 回放，终点快照一致。
- [双视角回归](tests/flight-view.test.ts) 在开启和关闭推力预估时分别检查 17,454 帧。主线缺失 0 次，地图相邻帧对数缩放变化最大 0.03667，起始方向变化最大约 0.02478 弧度。串行压力测试覆盖 1,996 个有效初态、693,675 个预报点和 1,000 组随机操作，单次预报 P95 约 0.76 ms。
- 内置浏览器在 1024×768、1280×720、1440×900 各跑手动入轨 5,085 帧和自动登月 17,454 帧，最小视口另跑全程地图手动入轨 5,085 帧。七次航程合计 **72,702 帧**，未检出主线缺失、预报错帧、地图越界、意外恢复或渲染中断。手动关机后近地点 131.9 km、远地点 191.3 km。复查了 145 张截图及各阶段 HUD，重复重发后渲染器计数稳定在 106 个几何体和 1 个纹理。
- 在 7.33 km 处主动断开 WebGL 上下文。中断时分级、右转、地图输入均被隔离，恢复后完整快照一致，随后正常绘制。手册和暂停期间各观察 10 次动画回调，绘制计数与飞行时间都未增加。干净验收页没有项目警告或错误。
- 长流程按 1/60 秒驱动正式游戏、HUD 和 WebGL。另用正常动画循环在 1280×720 观察火箭视角 150 帧、地图 120 帧，约 59.95 fps，帧间隔 P95 分别为 16.8 和 16.9 ms。此短测仅反映本机采样区间。实际输入产生的 269 条记录经 JSON 回放后完整快照一致。

下表来自 `npm run benchmark` 的串行无界面测试。航程是输入帧间隔之和，接地速度取着陆前一帧相对月球的速度。计时不包含渲染。

| 输入节奏 | 帧数 | 航程（秒） | 接地前相对月速（m/s） |
|---|---:|---:|---:|
| 30 Hz | 8,718 | 290.60 | 2.81 |
| 60 Hz | 17,454 | 290.90 | 2.78 |
| 120 Hz | 34,938 | 291.15 | 2.77 |
| 144 Hz | 41,925 | 291.15 | 2.77 |
| 混合 | 19,466 | 291.08 | 2.77 |

[中断后恢复](screenshots/2026-12-21/infrastructure/1280-context-restored.jpg) · [火箭视角](screenshots/2026-12-21/infrastructure/1280-burn.jpg) · [同帧地图](screenshots/2026-12-21/infrastructure/1280-burn-map.jpg) · [手动分级前](screenshots/2026-12-21/infrastructure/1024-map-drive.jpg) · [近月制动](screenshots/2026-12-21/infrastructure/1024-lowMoon-map.jpg) · [月面着陆](screenshots/2026-12-21/infrastructure/1440-landed.jpg)

## 历史记录（2026-12-21，物理事件和运行时）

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
