interface PanelCloseButtonProps {
  onClick: () => void;
}

export default function PanelCloseButton({ onClick }: PanelCloseButtonProps) {
  return (
    <button
      type="button"
      className="panel-close-button"
      onClick={onClick}
      aria-label="关闭"
      title="关闭"
    >
      ×
    </button>
  );
}
