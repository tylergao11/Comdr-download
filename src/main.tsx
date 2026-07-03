import ReactDOM from "react-dom/client";
import "pixi.js/unsafe-eval";
import App from "./App";
import { getRenderQuality } from "./lib/render-quality";
import "./styles/theme.css";

console.log("[main] React starting...");
(window as any).__appReady = false;
document.documentElement.dataset.renderQuality = getRenderQuality();

try {
  ReactDOM.createRoot(document.getElementById("root")!).render(<App />);
  console.log("[main] React rendered OK");
  (window as any).__appReady = true;
} catch (e) {
  console.error("[main] React render FAILED:", e);
  document.body.textContent = "APP ERROR: " + (e as Error).message;
}
