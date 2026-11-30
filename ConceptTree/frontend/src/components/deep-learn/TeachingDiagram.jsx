import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  canvasTransformFor,
  COMPACT_VIEW,
  computeDiagramPositions,
  FULL_VIEW,
  isUsableSpec,
  resolveDiagramGeometry,
} from "./diagram/diagramGeometry";
import {
  DiagramEdge,
  DiagramNodeButton,
  DiagramNodeDetails,
  DiagramToolbar,
} from "./diagram/DiagramElements";
import { useDiagramPanZoom } from "./diagram/useDiagramPanZoom";

export default function TeachingDiagram({ spec, compact = false }) {
  const { t } = useLanguage();
  const markerId = useId().replaceAll(":", "");
  const nodeRefs = useRef(new Map());
  const [selectedId, setSelectedId] = useState(null);

  const { canvasWidth, canvasHeight, nodeWidth, nodeHeight } =
    resolveDiagramGeometry(spec, compact);
  const nodeSize = useMemo(
    () => ({ width: nodeWidth, height: nodeHeight }),
    [nodeWidth, nodeHeight],
  );
  const panZoom = useDiagramPanZoom({ compact, canvasWidth, canvasHeight });
  const { scale, offset } = panZoom;

  const positions = useMemo(
    () => computeDiagramPositions(spec, compact),
    [compact, spec],
  );

  const positionById = useMemo(
    () =>
      Object.fromEntries(positions.map((position) => [position.id, position])),
    [positions],
  );
  const selectedNode =
    spec?.nodes?.find((node) => node.id === selectedId) || null;

  const closeDetails = useCallback(() => {
    nodeRefs.current.get(selectedId)?.focus();
    setSelectedId(null);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) {
      return undefined;
    }
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        closeDetails();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [selectedId, closeDetails]);

  if (!isUsableSpec(spec)) {
    return (
      <div
        className={
          "my-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 " +
          "text-sm text-zinc-500"
        }
      >
        {t("deep.diagramFailed")}
      </div>
    );
  }

  const view = compact ? COMPACT_VIEW : FULL_VIEW;
  const canvasTransform = canvasTransformFor(compact, offset, scale);

  return (
    <section className={view.sectionClass}>
      <div
        className={
          "flex items-center justify-between gap-3 border-b " +
          `border-zinc-200/80 ${view.headerPadding}`
        }
      >
        <div className="min-w-0">
          {!compact && (
            <p
              className={
                "text-[10px] font-semibold uppercase tracking-[0.18em] " +
                "text-zinc-400"
              }
            >
              {t("deep.diagram.interactive")}
            </p>
          )}
          <h3
            className={`${view.titleClamp} text-sm font-semibold text-zinc-900`}
          >
            {spec.title}
          </h3>
        </div>
        {!compact && (
          <DiagramToolbar
            scale={scale}
            onZoom={panZoom.updateScale}
            onFit={panZoom.fitDiagram}
            onReset={panZoom.resetDiagram}
            t={t}
          />
        )}
      </div>

      <div
        ref={panZoom.viewportRef}
        data-testid="teaching-diagram-viewport"
        className={
          "relative cursor-grab overflow-hidden " +
          "bg-[radial-gradient(circle_at_center,_rgba(24,24,27,0.05)_1px,_transparent_1px)] " +
          "[background-size:22px_22px] active:cursor-grabbing " +
          view.viewportHeight
        }
        style={{ touchAction: "none" }}
        onPointerDown={panZoom.startDrag}
        onPointerMove={panZoom.moveDrag}
        onPointerUp={panZoom.stopDrag}
        onPointerCancel={panZoom.stopDrag}
        onWheel={panZoom.handleWheel}
      >
        <div
          data-testid="teaching-diagram-canvas"
          className={`absolute left-1/2 ${view.canvasTop}`}
          style={{
            width: canvasWidth,
            height: canvasHeight,
            transform: canvasTransform,
            transformOrigin: view.transformOrigin,
          }}
        >
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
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
            {spec.edges.map((edge, index) => (
              <DiagramEdge
                key={`${edge.source}-${edge.target}-${index}`}
                edge={edge}
                index={index}
                positionById={positionById}
                nodeSize={nodeSize}
                compact={compact}
                markerId={markerId}
                t={t}
              />
            ))}
          </svg>

          {spec.nodes.map((node) => (
            <DiagramNodeButton
              key={node.id}
              node={node}
              position={positionById[node.id]}
              nodeSize={nodeSize}
              view={view}
              registerRef={(element) => {
                if (element) {
                  nodeRefs.current.set(node.id, element);
                } else {
                  nodeRefs.current.delete(node.id);
                }
              }}
              onSelect={() => setSelectedId(node.id)}
            />
          ))}
        </div>

        {selectedNode && (
          <DiagramNodeDetails
            node={selectedNode}
            onClose={closeDetails}
            t={t}
          />
        )}
      </div>
    </section>
  );
}
