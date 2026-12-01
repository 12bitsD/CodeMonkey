import { CheckCircle2, Circle, Target } from "lucide-react";

export function GraphEdge({ edge }) {
  const glowStroke = edge.isTraversed
    ? "rgba(13, 148, 136, 0.14)"
    : "rgba(113, 113, 122, 0.08)";
  const marker = edge.isTraversed
    ? "url(#graph-arrow-traversed)"
    : "url(#graph-arrow)";
  return (
    <g>
      <path
        d={edge.path}
        fill="none"
        stroke={glowStroke}
        strokeWidth={edge.isTraversed ? 6 : 5}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={edge.path}
        fill="none"
        stroke={edge.isTraversed ? "#0D9488" : "#A1A1AA"}
        strokeOpacity={edge.isTraversed ? 0.8 : 0.72}
        strokeWidth={edge.isTraversed ? 2.2 : 1.6}
        strokeLinecap="round"
        strokeDasharray={edge.isSkipped ? "5,6" : undefined}
        vectorEffect="non-scaling-stroke"
        markerEnd={marker}
      />
      {edge.isTraversed && (
        <circle
          cx={edge.midpoint.x}
          cy={edge.midpoint.y}
          r={2.4}
          fill="#0D9488"
        />
      )}
    </g>
  );
}

export function EdgeLayer({ edges }) {
  return (
    <svg className="pointer-events-none absolute left-0 top-0 h-full w-full overflow-visible">
      <defs>
        <marker
          id="graph-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(113,113,122,0.45)" />
        </marker>
        <marker
          id="graph-arrow-traversed"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(13,148,136,0.55)" />
        </marker>
      </defs>
      {edges.map((edge) => (
        <GraphEdge key={edge.key} edge={edge} />
      ))}
    </svg>
  );
}

export function NodeStatusIcon({ isGhost, isLearned, isTarget }) {
  if (isGhost) {
    return (
      <div className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-700" />
    );
  }
  if (isLearned) {
    return (
      <CheckCircle2 size={16} className="text-emerald-400" strokeWidth={2.5} />
    );
  }
  if (isTarget) {
    return <Target size={16} className="text-teal-500" />;
  }
  return <Circle size={16} className="text-zinc-400" strokeWidth={2} />;
}

export function getNodeCardClasses({
  compact,
  isDragging,
  isSelected,
  isLearned,
  isTarget,
  isGhost,
}) {
  const sizeClass = compact
    ? "w-4 h-4 rounded-full"
    : "w-auto h-auto px-6 py-3 rounded-full";
  const motionClass = isDragging
    ? "transition-none"
    : "transition-[opacity,transform,box-shadow,border-color,background-color,color] duration-300";
  const elevationClass = isSelected
    ? "scale-110 shadow-[0_10px_40px_rgba(0,0,0,0.15)] z-10"
    : "shadow-[0_2px_12px_rgba(0,0,0,0.1)] hover:shadow-[0_4px_20px_rgba(0,0,0,0.15)] z-0";
  const fillClass = isLearned
    ? "bg-zinc-900 text-white border border-zinc-700"
    : "bg-white text-zinc-800 border border-zinc-300 hover:border-zinc-400";
  const targetClass =
    isTarget && !isLearned
      ? "ring-2 ring-teal-500/30 border-teal-500 text-teal-700 bg-teal-50"
      : "";
  const ghostClass = isGhost ? "opacity-[0.45] scale-[0.97]" : "opacity-100";
  return [
    "absolute -translate-x-1/2 -translate-y-1/2 flex cursor-pointer",
    "items-center justify-center",
    sizeClass,
    motionClass,
    elevationClass,
    fillClass,
    targetClass,
    ghostClass,
  ].join(" ");
}
