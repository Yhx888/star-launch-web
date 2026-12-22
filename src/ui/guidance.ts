import type { FlightPhase, FlightState } from "../simulation/types";
import type { MoonMissionPhase } from "../game/autopilot";
import { MOON, MOON_SOI_RADIUS } from "../simulation/physics";
import { relativeMotion } from "../simulation/world";
import type { PathEnd } from "../simulation/transfer";
import { formatAltitude, formatSpeed } from "./format";

export interface FlightGuidance {
  title: string;
  detail: string;
}

// 自动驾驶地月全程各相位的阶段指引：相位名与 MoonMissionAutopilot 保持一致
const AUTOPILOT_PHASE_GUIDANCE: Record<MoonMissionPhase, FlightGuidance> = {
  ASCENT: { title: "自动驾驶 · 轨道注入", detail: "正在转向顺行方向，将近地点抬升到 100 km 以上。" },
  SHUTDOWN: { title: "自动驾驶 · 发动机关机", detail: "稳定入轨完成，正在收回油门准备奔月。" },
  WAIT: { title: "自动驾驶 · 等待奔月窗口", detail: "高倍率滑行等待霍曼转移相位窗口。" },
  ALIGN: { title: "自动驾驶 · 对准奔月窗口", detail: "保持顺行姿态精确对准，即将执行奔月点火。" },
  TLI: { title: "自动驾驶 · 奔月点火", detail: "沿飞行方向加速，把远地点抬到月球轨道附近。" },
  CRUISE: { title: "自动驾驶 · 地月转移巡航", detail: "滑行飞向月球引力范围，时间倍率自动管理。" },
  DESCENT: { title: "自动驾驶 · 动力下降", detail: "自动刹车收敛下降速度，准备月面软着陆。" },
  LANDED: { title: "月面着陆成功", detail: "任务完成；按 R 返回检查点或重新发射。" }
};

export function autopilotPhaseTitle(missionPhase: MoonMissionPhase): string {
  return AUTOPILOT_PHASE_GUIDANCE[missionPhase].title;
}

export function flightGuidance(state: FlightState, phase: FlightPhase, autopilot: boolean,
  missionPhase?: MoonMissionPhase, waitSeconds?: number, end?: PathEnd, mapMode = false): FlightGuidance {
  if (state.landed) {
    return {
      title: "月面着陆完成",
      detail: "相对月面速度 0 m/s。按 R 返回轨道，或按 Esc 重新发射。"
    };
  }
  const switchView = mapMode ? "按 M 返回火箭视角" : "按 M 查看全局航线";
  const { gap, speed, radial } = relativeMotion(state, "moon");
  if (gap < MOON_SOI_RADIUS - MOON.radius) {
    const telemetry = `距月面 ${formatAltitude(gap)} · 相对速度 ${formatSpeed(speed)}。\n`;
    if (!autopilot && end === "lunar-closed") {
      return { title: "环绕月球", detail: telemetry + `${switchView}，按 A 自动降落。` };
    }
    if (!autopilot && radial > 0 && end !== "moon-impact") {
      return { title: "正在离月", detail: telemetry + (end === "earth-impact"
        ? "继续滑行将落回地表，按 R 恢复检查点。" : `${switchView}，按 R 恢复检查点。`) };
    }
    return {
      title: autopilot ? AUTOPILOT_PHASE_GUIDANCE[missionPhase === "CRUISE" ? "CRUISE" : "DESCENT"].title : "月面进近",
      detail: telemetry + (autopilot ? "自动调节推力，减速至软着陆。" : "按 A 自动降落，或逆向制动至 18 m/s 以内。")
    };
  }
  if (!autopilot && end === "earth-impact" && phase === "FREE_FLIGHT") {
    return { title: "返回地球", detail: "继续滑行将落回地表。按 T 调整倍率，按 R 返回轨道检查点。" };
  }
  if (!autopilot && !Number.isFinite(state.orbit.apoapsis)) {
    return {
      title: "地心逃逸轨迹",
      detail: state.ignited && state.throttle > 0
        ? "按住 ↓ 收油。要返回地球轨道，可逆向制动或按 R 恢复检查点。"
        : "沿速度反方向点火减速，或按 R 恢复检查点。"
    };
  }
  if (autopilot && missionPhase === "ASCENT") {
    if (state.currentStage === 0) return { title: "自动驾驶 · 发射升空", detail: "升至 35 km 自动分离一级。按方向键随时接管。" };
    if (state.currentStage === 1) return { title: "自动驾驶 · 重力转弯", detail: "升至 105 km 自动分离二级，随后点燃三级。" };
  }
  if (autopilot && missionPhase === "WAIT" && waitSeconds !== undefined && Number.isFinite(waitSeconds)) {
    return { title: AUTOPILOT_PHASE_GUIDANCE.WAIT.title, detail: `约 ${Math.ceil(waitSeconds)} 秒后开始对准。${switchView}。` };
  }
  if (autopilot && missionPhase) {
    return AUTOPILOT_PHASE_GUIDANCE[missionPhase];
  }
  if (phase === "FREE_FLIGHT") {
    return {
      title: "自由飞行",
      detail: "按 A 自动奔月，按 T 切换时间倍率，按 R 返回轨道检查点。"
    };
  }
  if (!state.ignited && state.altitude < 10) {
    return {
      title: "点火升空",
      detail: "按 Space 以满推力点火；↑↓ 调整油门，←→ 控制姿态。"
    };
  }
  if (!state.ignited && state.currentStage > 0) {
    return { title: state.currentStage === 1 ? "点燃二级" : "点燃三级", detail: "分离完成。再按一次 Space 点火，继续加速。" };
  }
  if (state.currentStage === 0 && state.altitude >= 35_000) {
    return {
      title: "执行一级分离",
      detail: "按 Space 抛弃一级，再按一次 Space 点燃二级。"
    };
  }
  if (state.currentStage === 1 && state.altitude >= 105_000) {
    return {
      title: "执行二级分离",
      detail: "按 Space 抛弃二级，再按一次 Space 点燃三级。"
    };
  }
  if (phase === "INSERTION" || phase === "ORBIT") {
    return {
      title: phase === "ORBIT" ? "轨道已稳定" : "抬升近地点",
      detail: phase === "ORBIT" ? "自由飞行已解锁，T 可切换时间倍率。" : "保持顺行姿态，使近地点升至 100 km 以上。"
    };
  }
  if (autopilot) {
    return {
      title: "自动驾驶运行中",
      detail: "系统正在调整姿态和油门；按任意方向键可立即接管。"
    };
  }
  return {
    title: phase === "MAX_Q" ? "穿越最大动压" : "保持上升",
    detail: state.currentStage === 0 ? "按 → 逐渐向右倾斜。到 35 km 时按 Space 分离一级。" : "继续向右转向地平线。到 105 km 时按 Space 分离二级。"
  };
}
