import StarfieldBackground from "./StarfieldBackground";

interface Props {
  phase: "workspace";
}

export default function RitualBackdrop({ phase }: Props) {
  return (
    <div className={`ritual-backdrop ritual-backdrop--${phase}`} aria-hidden="true">
      <StarfieldBackground />
      <div className="ritual-backdrop__veil" />
      <div className="ritual-backdrop__portal">
        <span />
        <span />
        <span />
      </div>
      <div className="ritual-backdrop__weave">
        <span />
        <span />
        <span />
      </div>
      <div className="ritual-backdrop__horizon" />
    </div>
  );
}
