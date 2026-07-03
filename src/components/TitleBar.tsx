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
      </div>
    </div>
  );
}
