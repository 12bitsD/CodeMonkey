import {
  CheckCircle2,
  ChevronRight,
  Circle,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";
import { useLanguage } from "../../contexts/LanguageContext";
import { isAllComplete } from "../../utils/graphUtils";

const COMPACT_SCALE_THRESHOLD = 0.6;

function GraphEdge({ edge }) {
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

function EdgeLayer({ edges }) {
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

function CompactNodeDot({ isGhost, isLearned }) {
  if (isGhost) {
    return (
      <div className="h-2.5 w-2.5 animate-spin rounded-full border border-zinc-200 border-t-zinc-700" />
    );
  }
  const dotColor = isLearned ? "bg-emerald-400" : "bg-zinc-400";
  return <div className={`h-2 w-2 rounded-full ${dotColor}`} />;
}

function NodeStatusIcon({ isGhost, isLearned, isTarget }) {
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

function getNodeCardClasses({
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

function GraphNodeCard({ node, graphData, compact }) {
  const { interaction, ghostNodeIds } = graphData;
  const isSelected = interaction.selectedNodeId === node.id;
  const isLearned = node.status === "learned";
  const isGhost = ghostNodeIds.has(node.id);
  const className = getNodeCardClasses({
    compact,
    isDragging: Boolean(interaction.draggingNodeId),
    isSelected,
    isLearned,
    isTarget: node.isTarget,
    isGhost,
  });
  return (
    <div
      className={className}
      style={{ left: node.x, top: node.y }}
      onClick={(event) => {
        event.stopPropagation();
        interaction.setSelectedNodeId(node.id);
      }}
      onDoubleClick={(event) =>
        graphData.handleDoubleClickNode(event, node.id, node.status)
      }
      onMouseDown={(event) => {
        event.stopPropagation();
        interaction.setDraggingNodeId(node.id);
      }}
    >
      {compact ? (
        <CompactNodeDot isGhost={isGhost} isLearned={isLearned} />
      ) : (
        <div className="flex items-center gap-3">
          <NodeStatusIcon
            isGhost={isGhost}
            isLearned={isLearned}
            isTarget={node.isTarget}
          />
          <span
            className={`whitespace-nowrap text-sm font-medium tracking-wide ${
              node.status === "skipped" ? "line-through opacity-50" : ""
            }`}
          >
            {node.name}
          </span>
        </div>
      )}
    </div>
  );
}

export function GraphFloatingHint({ graphData }) {
  const { t } = useLanguage();
  const { interaction, loading } = graphData;
  const { nodes, recommendedNode, selectedNodeId, setSelectedNodeId } =
    interaction;
  if (!loading && isAllComplete(nodes)) {
    return (
      <div className="absolute bottom-12 left-1/2 z-10 flex -translate-x-1/2 transform items-center gap-3 rounded-full border border-zinc-100 bg-white/90 px-6 py-3 shadow-[0_8px_30px_rgba(0,0,0,0.08)] backdrop-blur-md">
        <span className="text-xl">🎉</span>
        <span className="text-sm font-semibold text-zinc-800">
          {t("graph.complete")}
        </span>
      </div>
    );
  }
  if (!recommendedNode) {
    return null;
  }
  if (selectedNodeId) {
    return (
      <div
        className="absolute bottom-12 left-1/2 z-10 flex -translate-x-1/2 transform cursor-pointer items-center gap-2 rounded-full border border-zinc-100 bg-white/80 px-4 py-2 opacity-60 shadow-sm backdrop-blur-md transition-opacity hover:opacity-100"
        onClick={() => setSelectedNodeId(recommendedNode.id)}
      >
        <span className="text-sm">✨</span>
        <span className="text-xs font-medium text-zinc-600">
          {recommendedNode.name}
        </span>
      </div>
    );
  }
  return (
    <div
      className="absolute bottom-12 left-1/2 z-10 flex -translate-x-1/2 transform cursor-pointer items-center gap-4 rounded-full border border-zinc-100 bg-white/90 py-2 pl-2 pr-6 shadow-[0_8px_30px_rgba(0,0,0,0.08)] backdrop-blur-md transition-transform hover:-translate-y-1 hover:shadow-xl"
      onClick={() => setSelectedNodeId(recommendedNode.id)}
    >
      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-50 text-teal-600">
        <Sparkles size={14} fill="currentColor" />
      </div>
      <div className="flex flex-col">
        <span
          className={
            "text-[10px] font-bold uppercase tracking-widest text-zinc-400"
          }
        >
          {t("graph.next")}
        </span>
        <span className="text-sm font-semibold text-zinc-800">
          {recommendedNode.name}
        </span>
        {recommendedNode.recommendReason && (
          <span
            className={
              "mt-0.5 max-w-[200px] truncate text-[11px] text-zinc-400"
            }
          >
            {recommendedNode.recommendReason}
          </span>
        )}
      </div>
      <ChevronRight size={16} className="ml-2 text-zinc-400" />
    </div>
  );
}

export function GraphZoomControls({ graphData }) {
  const { t } = useLanguage();
  const { interaction } = graphData;
  const buttonClass =
    "rounded-xl p-2.5 text-zinc-500 transition-colors hover:bg-zinc-50";
  const floatingClass =
    "rounded-2xl border border-zinc-200/50 bg-white/90 p-4 text-zinc-500 " +
    "shadow-sm backdrop-blur transition-colors hover:text-zinc-900";
  return (
    <div className="absolute bottom-8 right-8 z-10 flex flex-col gap-3">
      <div className="flex flex-col gap-1 rounded-2xl border border-zinc-200/50 bg-white/90 p-1.5 shadow-sm backdrop-blur">
        <button
          type="button"
          onClick={interaction.zoomIn}
          className={buttonClass}
        >
          <Plus size={18} strokeWidth={1.5} />
        </button>
        <div className="h-px w-full bg-zinc-100" />
        <button
          type="button"
          onClick={interaction.zoomOut}
          className={buttonClass}
        >
          <Minus size={18} strokeWidth={1.5} />
        </button>
      </div>
      <button
        type="button"
        onClick={graphData.handleRelayoutGraph}
        title={t("graph.relayout")}
        className={floatingClass}
      >
        <Sparkles size={18} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        onClick={graphData.centerCanvas}
        className={floatingClass}
      >
        <RotateCcw size={18} strokeWidth={1.5} />
      </button>
    </div>
  );
}

export function GraphCanvas({ graphData }) {
  const { containerRef, interaction, edgeGeometries } = graphData;
  const { scale, position, nodes } = interaction;
  return (
    <div
      className="relative flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
      ref={containerRef}
      onMouseDown={(event) =>
        interaction.handleMouseDown(event, containerRef)
      }
      onMouseMove={graphData.handleContainerMouseMove}
      onMouseUp={graphData.handleContainerMouseUp}
      onMouseLeave={graphData.handleContainerMouseUp}
      onWheel={interaction.handleWheel}
    >
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: "radial-gradient(#000 1px, transparent 1px)",
          backgroundSize: `${24 * scale}px ${24 * scale}px`,
          backgroundPosition: `${position.x}px ${position.y}px`,
        }}
      />
      <div
        className="absolute left-0 top-0 h-full w-full origin-top-left will-change-transform"
        style={{
          transform:
            `translate(${position.x}px, ${position.y}px) ` +
            `scale(${scale})`,
        }}
      >
        <EdgeLayer edges={edgeGeometries} />
        {nodes.map((node) => (
          <GraphNodeCard
            key={node.id}
            node={node}
            graphData={graphData}
            compact={scale < COMPACT_SCALE_THRESHOLD}
          />
        ))}
      </div>
    </div>
  );
}
