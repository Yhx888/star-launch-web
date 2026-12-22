import { ArrowRight, CircleHelp, createIcons, FastForward, Gauge, Orbit, Pause, Play, RefreshCw, Rocket, RotateCcw } from "lucide";
import rocketConfig from "./data/rocket.json";
import { FlightGame } from "./game/application";
import { mountBrowser } from "./platform/browser";
import { loadProgress, saveBestOrbit } from "./platform/storage";
import { FlightScene } from "./render/scene";
import { byId } from "./ui/hud";
import "./styles.css";

createIcons({ icons: { ArrowRight, CircleHelp, FastForward, Gauge, Orbit, Pause, Play, RefreshCw, Rocket, RotateCcw } });

const canvas = byId<HTMLCanvasElement>("space-canvas");
const { freeFlightUnlocked } = loadProgress();
const game = new FlightGame(rocketConfig, freeFlightUnlocked);
let scene: FlightScene;
try {
  scene = new FlightScene(canvas, rocketConfig);
} catch (error) {
  byId("launch-status").textContent = "场景启动失败。请检查浏览器是否支持 WebGL 2，开启硬件加速后刷新。";
  throw error;
}
const host = mountBrowser(canvas, game, scene, saveBestOrbit);

if (import.meta.hot) import.meta.hot.dispose(host.dispose);
