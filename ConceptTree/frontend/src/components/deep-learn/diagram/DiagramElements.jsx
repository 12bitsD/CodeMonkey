import { Maximize2, Minus, Plus, RotateCcw, X } from "lucide-react";
import {
  edgeAnchors,
  edgeLabelPosition,
  edgePath,
  EDGE_STYLES,
  ROLE_CLASSES,
  SCALE_STEP,
} from "./diagramGeometry";

export function DiagramToolbar({ scale, onZoom, onFit, onReset, t }) {
  const buttonClass =
    "rounded-full p-1.5 text-zinc-500 hover:bg-zinc-100";
  return (
    <div
      className={
        "flex shrink-0 items-center gap-1 rounded-full border " +
        "border-zinc-200 bg-white p-1 shadow-sm"
      }
    >
      <button
        type="button"
        aria-label={t("deep.diagram.zoomOut")}
        onClick={() => onZoom((v) => v - SCALE_STEP)}
        className={buttonClass}
      >
        <Minus size={14} />
      </button>
      <span className="w-10 text-center text-[10px] tabular-nums text-zinc-500">
        {Math.round(scale * 100)}%
      </span>
      <button
        type="button"
        aria-label={t("deep.diagram.zoomIn")}
        onClick={() => onZoom((v) => v + SCALE_STEP)}
        className={buttonClass}
      >
        <Plus size={14} />
      </button>
      <button
        type="button"
        aria-label={t("deep.diagram.fit")}
        onClick={onFit}
        className={buttonClass}
      >
        <Maximize2 size={14} />
      </button>
      <button
        type="button"
        aria-label={t("deep.diagram.reset")}
        onClick={onReset}
        className={buttonClass}
      >
        <RotateCcw size={14} />
      </button>
    </div>
  );
}

function SvgEdgeLabel({ label, position }) {
  const labelWidth = Math.min(
    168,
    Math.max(72, [...label].length * 12 + 24),
  );
  return (
    <g transform={`translate(${position.x} ${position.y})`}>
      <title>{label}</title>
      <rect
        x={-labelWidth / 2}
        y="-13"
        width={labelWidth}
        height="26"
        rx="13"
        fill="#fff"
        stroke="#d4d4d8"
      />
      <text
        textAnchor="middle"
        dominantBaseline="middle"
        className="fill-zinc-700 text-[12px] font-medium"
      >
        {label}
      </text>
    </g>
  );
}

export function DiagramEdge({
  edge,
  index,
  positionById,
  nodeSize,
  compact,
  markerId,
  t,
  showLabel = true,
}) {
  const from = positionById[edge.source];
  const to = positionById[edge.target];
  if (!from || !to) {
    return null;
  }
  const style = EDGE_STYLES[edge.relation] || EDGE_STYLES.related;
  const anchors = edgeAnchors(from, to, nodeSize);
  const labelPos = edgeLabelPosition(from, to, nodeSize, compact);
  const label =
    edge.label || t(`deep.diagram.relation.${edge.relation}`);

  return (
    <g key={`${edge.source}-${edge.target}-${index}`}>
      <path
        d={edgePath(anchors.from, anchors.to, style)}
        fill="none"
        stroke="#a1a1aa"
        strokeWidth="2"
        strokeDasharray={style.dash}
        markerStart={style.both ? `url(#${markerId}-end)` : undefined}
        markerEnd={`url(#${markerId}-end)`}
      />
      {showLabel && label && (
        <SvgEdgeLabel label={label} position={labelPos} />
      )}
    </g>
  );
}

export function DiagramNodeDetails({ node, onClose, t }) {
  const details = node.details;
  return (
    <div
      role="dialog"
      aria-label={node.title}
      onPointerDown={(event) => event.stopPropagation()}
      className={
        "absolute bottom-3 right-3 z-20 max-h-[calc(100%-24px)] " +
        "w-[min(330px,calc(100%-24px))] overflow-auto rounded-2xl border " +
        "border-zinc-200 bg-white/95 p-4 shadow-2xl backdrop-blur"
      }
    >
      <button
        type="button"
        aria-label={t("deep.diagram.closeDetails")}
        onClick={onClose}
        className={
          "absolute right-3 top-3 rounded-full p-1 text-zinc-400 " +
          "hover:bg-zinc-100 hover:text-zinc-700"
        }
      >
        <X size={16} />
      </button>
      <p className="pr-8 text-base font-semibold text-zinc-950">
        {node.title}
      </p>
      <p className="mt-1 text-sm leading-6 text-zinc-600">{node.summary}</p>
      {details?.key_points?.length > 0 && (
        <div className="mt-4">
          <p
            className={
              "text-[10px] font-semibold uppercase tracking-[0.16em] " +
              "text-teal-600"
            }
          >
            {t("deep.diagram.keyPoints")}
          </p>
          <ul className="mt-2 space-y-1.5 text-sm text-zinc-700">
            {details.key_points.map((point) => (
              <li key={point} className="flex gap-2">
                <span className="text-teal-500">•</span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {details?.example && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm leading-5 text-zinc-700">
          <span className="font-medium">{t("deep.diagram.example")}：</span>
          {details.example}
        </p>
      )}
      {details?.misconception && (
        <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-sm leading-5 text-zinc-700">
          <span className="font-medium">
            {t("deep.diagram.misconception")}：
          </span>
          {details.misconception}
        </p>
      )}
    </div>
  );
}


export function DiagramNodeButton({
  node,
  position,
  nodeSize,
  view,
  registerRef,
  onSelect,
}) {
  const roleClass = ROLE_CLASSES[node.role] || ROLE_CLASSES.support;
  return (
    <button
      ref={registerRef}
      type="button"
      aria-label={`${node.title}：${node.summary}`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onSelect}
      className={
        "absolute flex flex-col items-start justify-center rounded-2xl " +
        "border text-left transition duration-200 hover:-translate-y-1 " +
        "hover:shadow-lg focus:outline-none focus-visible:ring-2 " +
        `focus-visible:ring-teal-400 ${view.nodePadding} ${roleClass}`
      }
      style={{
        width: nodeSize.width,
        height: nodeSize.height,
        left: position.x - nodeSize.width / 2,
        top: position.y - nodeSize.height / 2,
      }}
    >
      <span
        className={`${view.nodeTitleSize} mb-1 font-semibold leading-tight`}
      >
        {node.title}
      </span>
      <span className={`${view.nodeSummarySize} line-clamp-2 text-zinc-500`}>
        {node.summary}
      </span>
    </button>
  );
}

