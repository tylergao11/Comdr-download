import { getBridge } from "../bridge";
import LandingActions from "./LandingActions";

export default function TitleBar() {
  return (
    <div className="titlebar" data-tauri-drag-region>
      <span className="titlebar__title">
        <span className="titlebar__star">✦</span>
        Comdr · 星图
      </span>
      <div className="titlebar__actions">
        <LandingActions />
        <button
          className="titlebar__btn"
          onClick={() => { void getBridge().minimizeWindow(); }}
          title="最小化"
        >
          −
        </button>
        <button
          className="titlebar__btn titlebar__btn--close"
          onClick={() => { void getBridge().closeWindow(); }}
          title="关闭"
        >
          ×
        </button>
      </div>
    </div>
  );
}
