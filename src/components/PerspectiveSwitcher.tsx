// ============================================================
// PerspectiveSwitcher — 星图视角切换器
// 3 个视角：结构 | 资产 | 代码
// 组件归入结构，影响是选中节点后的行为而非浏览视角
// ============================================================

import {
  useGraphStore,
  PERSPECTIVE_LABELS,
  type Perspective,
} from "../stores/graphStore";

const VISIBLE_PERSPECTIVES: Perspective[] = ["structure", "asset", "code"];

export default function PerspectiveSwitcher() {
  const perspective = useGraphStore((s) => s.perspective);
  const setPerspective = useGraphStore((s) => s.setPerspective);

  return (
    <div className="perspective-switcher">
      {VISIBLE_PERSPECTIVES.map((p) => {
        const active = p === perspective;
        return (
          <button
            key={p}
            className={`perspective-btn perspective-btn--${p}${active ? " perspective-btn--active" : ""}`}
            onClick={() => setPerspective(p)}
            title={PERSPECTIVE_LABELS[p]}
          >
            <span className="perspective-btn__signal" aria-hidden="true" />
            <span className="perspective-btn__label">
              {PERSPECTIVE_LABELS[p]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
