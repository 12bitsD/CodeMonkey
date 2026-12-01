import { useId, useMemo } from "react";

import { translate } from "../../i18n/translate";
import { DiagramEdge } from "../deep-learn/diagram/DiagramElements";
import {
  FULL_VIEW,
  ROLE_CLASSES,
  computeDiagramPositions,
  edgeLabelPosition,
  isUsableSpec,
  resolveDiagramGeometry,
} from "../deep-learn/diagram/diagramGeometry";

const DOT_GRID =
  "radial-gradient(circle_at_center," +
  "_rgba(24,24,27,0.05)_1px,_transparent_1px)";

function NodeDetailCard({ node, t }) {
  const details = node.details || {};
  const listClass =
    "mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-zinc-600";
  const exampleClass =
    "mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-zinc-700";
  const warnClass =
    "mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-zinc-700";
  return (
    <div
      data-testid={`diagram-detail-${node.id}`}
      className="rounded-2xl border border-zinc-200 bg-white p-4 text-left"
    >
      <p className="text-sm font-semibold text-zinc-900">{node.title}</p>
      {node.summary && (
        <p className="mt-1 text-xs leading-5 text-zinc-600">{node.summary}</p>
      )}
      {details.key_points?.length > 0 && (
        <ul className={listClass}>
          {details.key_points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
      {details.example && (
        <p className={exampleClass}>
          <span className="font-medium">{t("deep.diagram.example")}：</span>
          {details.example}
        </p>
      )}
      {details.misconception && (
        <p className={warnClass}>
          <span className="font-medium">
            {t("deep.diagram.misconception")}：
          </span>
          {details.misconception}
        </p>
      )}
    </div>
  );
}

function StaticDiagramNode({ node, position, nodeSize }) {
  const roleClass = ROLE_CLASSES[node.role] || ROLE_CLASSES.support;
  const cardClass =
    "absolute flex flex-col items-start justify-center overflow-hidden " +
    `rounded-2xl border px-4 py-3 ${roleClass}`;
  const titleClass =
    `${FULL_VIEW.nodeTitleSize} mb-1 line-clamp-2 font-semibold leading-tight`;
  const summaryClass =
    `${FULL_VIEW.nodeSummarySize} line-clamp-2 text-zinc-500`;
  return (
    <div
      data-testid={`diagram-node-${node.id}`}
      className={cardClass}
      style={{
        width: nodeSize.width,
        height: nodeSize.height,
        left: position.x - nodeSize.width / 2,
        top: position.y - nodeSize.height / 2,
      }}
    >
      <span data-testid="diagram-node-title" className={titleClass}>
        {node.title}
      </span>
      <span className={summaryClass}>{node.summary}</span>
    </div>
  );
}

function DiagramArrowMarker({ markerId }) {
  return (
    <defs>
      <marker
        id={`${markerId}-end`}
        viewBox="0 0 10 10"
        refX="9"
        refY="5"
        markerWidth="7"
        markerHeight="7"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#a1a1aa" />
      </marker>
    </defs>
  );
}

function EdgeLabelOverlay({ spec, positionById, nodeSize, t }) {
  return (
    <div
      data-testid="diagram-edge-labels"
      className="pointer-events-none absolute inset-0 z-10"
    >
      {spec.edges.map((edge, index) => {
        const from = positionById[edge.source];
        const to = positionById[edge.target];
        if (!from || !to) {
          return null;
        }
        const label =
          edge.label || t(`deep.diagram.relation.${edge.relation}`);
        const pos = edgeLabelPosition(from, to, nodeSize, false);
        return (
          <span
            key={`${edge.source}-${edge.target}-${index}`}
            className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-zinc-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-zinc-700 shadow-sm"
            style={{ left: pos.x, top: pos.y }}
          >
            {label}
          </span>
        );
      })}
    </div>
  );
}

function DiagramEdgesSvg({ edges, positionById, nodeSize, markerId, t }) {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
      <DiagramArrowMarker markerId={markerId} />
      {edges.map((edge, index) => (
        <DiagramEdge
          key={`${edge.source}-${edge.target}-${index}`}
          edge={edge}
          index={index}
          positionById={positionById}
          nodeSize={nodeSize}
          compact={false}
          markerId={markerId}
          t={t}
          showLabel={false}
        />
      ))}
    </svg>
  );
}

function DiagramCanvas({
  spec,
  geometry,
  nodeSize,
  positionById,
  markerId,
  t,
}) {
  return (
    <div
      data-testid="diagram-static-canvas"
      className="relative overflow-hidden rounded-2xl border border-zinc-100"
      style={{
        width: geometry.canvasWidth,
        height: geometry.canvasHeight,
        backgroundImage: DOT_GRID,
        backgroundSize: "22px 22px",
      }}
    >
      <DiagramEdgesSvg
        edges={spec.edges}
        positionById={positionById}
        nodeSize={nodeSize}
        markerId={markerId}
        t={t}
      />
      {spec.nodes.map((node) => (
        <StaticDiagramNode
          key={node.id}
          node={node}
          position={positionById[node.id]}
          nodeSize={nodeSize}
        />
      ))}
      <EdgeLabelOverlay
        spec={spec}
        positionById={positionById}
        nodeSize={nodeSize}
        t={t}
      />
    </div>
  );
}

export default function DiagramStaticView({ spec, language = "zh-CN" }) {
  const locale = language === "zh-CN" ? "zh-CN" : "en";
  const t = (key, vars) => translate(locale, key, vars);
  const markerId = useId().replaceAll(":", "");
  const usable = isUsableSpec(spec);
  const geometry = resolveDiagramGeometry(spec, false);
  const nodeSize = {
    width: geometry.nodeWidth,
    height: geometry.nodeHeight,
  };
  const positions = useMemo(
    () => (usable ? computeDiagramPositions(spec, false) : []),
    [spec, usable],
  );
  const positionById = Object.fromEntries(positions.map((p) => [p.id, p]));

  if (!usable) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-6 text-sm text-zinc-500">
        {t("deep.diagramFailed")}
      </div>
    );
  }

  const sectionClass =
    "w-[940px] rounded-3xl border border-zinc-200 bg-[#fbfbfa] p-5 text-zinc-900";
  return (
    <section className={sectionClass}>
      <h2 className="mb-3 px-1 text-base font-semibold">{spec.title}</h2>
      <DiagramCanvas
        spec={spec}
        geometry={geometry}
        nodeSize={nodeSize}
        positionById={positionById}
        markerId={markerId}
        t={t}
      />
      <div className="mt-4 grid grid-cols-2 gap-3">
        {spec.nodes.map((node) => (
          <NodeDetailCard key={`details-${node.id}`} node={node} t={t} />
        ))}
      </div>
    </section>
  );
}
