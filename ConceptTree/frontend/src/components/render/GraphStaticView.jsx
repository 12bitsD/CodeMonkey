import { useMemo } from "react";

import {
  computeAdaptiveGraphLayout,
  computeEdgeGeometries,
  computeGraphBounds,
  estimateNodeWidth,
  normalizeGraphEdges,
} from "../../utils/graphGeometry";
import {
  EdgeLayer,
  NodeStatusIcon,
  getNodeCardClasses,
} from "./GraphPrimitives";

const GRID_DOT =
  "radial-gradient(circle_at_center,_rgba(24,24,27,0.06)_1px,_transparent_1px)";

function hasExplicitPositions(nodes) {
  return nodes.every(
    (node) => Number.isFinite(node.x) && Number.isFinite(node.y),
  );
}

function positionNodes(plan, edges) {
  const nodes = plan.nodes || [];
  const targetNodeId =
    plan.targetNodeId || nodes.find((node) => node.isTarget)?.id;
  const positioned = hasExplicitPositions(nodes)
    ? nodes
    : computeAdaptiveGraphLayout(nodes, edges, targetNodeId);
  return positioned.map((node) => {
    const width = node.halfWidth ? node.width : estimateNodeWidth(node.name);
    return {
      status: "unlearned",
      ...node,
      width,
      halfWidth: width / 2,
      isTarget: Boolean(node.isTarget ?? node.id === targetNodeId),
    };
  });
}

function StaticNodeCard({ node, isRecommended }) {
  const className = getNodeCardClasses({
    compact: false,
    isDragging: false,
    isSelected: false,
    isLearned: node.status === "learned",
    isTarget: node.isTarget,
    isGhost: false,
  });
  const nameClass =
    "whitespace-nowrap text-sm font-medium tracking-wide " +
    (node.status === "skipped" ? "line-through opacity-50" : "");
  return (
    <div
      data-testid={`graph-node-${node.id}`}
      className={`${className} cursor-default`}
      style={{ left: node.x, top: node.y }}
    >
      <div className="flex items-center gap-3">
        <NodeStatusIcon
          isGhost={false}
          isLearned={node.status === "learned"}
          isTarget={node.isTarget}
        />
        <span className={nameClass.trim()}>{node.name}</span>
        {isRecommended && (
          <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-semibold text-teal-700">
            Next
          </span>
        )}
      </div>
    </div>
  );
}

function GraphHeader({ title, learnedCount, totalCount }) {
  return (
    <header className="mb-4 flex items-center justify-between gap-6 border-b border-zinc-100 pb-4">
      <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
      <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-600">
        {learnedCount} / {totalCount}
      </span>
    </header>
  );
}

export default function GraphStaticView({ plan, language = "zh-CN" }) {
  const edges = useMemo(() => normalizeGraphEdges(plan?.edges), [plan?.edges]);
  const nodes = useMemo(() => positionNodes(plan || {}, edges), [plan, edges]);
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const edgeGeometries = computeEdgeGeometries(edges, nodeMap);
  const bounds = computeGraphBounds(nodes, 64);
  const learnedCount = nodes.filter((node) => node.status === "learned").length;
  const fallbackTitle = language === "zh-CN" ? "学习路径图谱" : "Learning Path";

  return (
    <section className="w-fit min-w-[560px] rounded-3xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-sm">
      <GraphHeader
        title={plan?.title || fallbackTitle}
        learnedCount={learnedCount}
        totalCount={nodes.length}
      />
      <div
        data-testid="graph-static-canvas"
        className="relative overflow-hidden rounded-2xl bg-[#fbfbfa]"
        style={{
          width: bounds.width,
          height: bounds.height,
          backgroundImage: GRID_DOT,
          backgroundSize: "22px 22px",
        }}
      >
        <div
          className="absolute left-0 top-0"
          style={{
            width: bounds.width,
            height: bounds.height,
            transform: `translate(${bounds.offsetX}px, ${bounds.offsetY}px)`,
          }}
        >
          <EdgeLayer edges={edgeGeometries} />
          {nodes.map((node) => (
            <StaticNodeCard
              key={node.id}
              node={node}
              isRecommended={plan?.recommendedNodeId === node.id}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
