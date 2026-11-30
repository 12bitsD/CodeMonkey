import { useState, useCallback, useMemo, useRef, useEffect } from "react";

const MIN_SCALE = 0.5;
const MAX_WHEEL_SCALE = 3;
const ZOOM_STEP = 0.1;
const WHEEL_SENSITIVITY = 0.001;

const buildPrerequisiteMap = (edges) => {
  const map = new Map();
  for (const edge of edges) {
    if (!map.has(edge.to)) {
      map.set(edge.to, []);
    }
    map.get(edge.to).push(edge.from);
  }
  return map;
};

const findRecommendedNode = (
  nodes,
  nodeMap,
  prerequisiteMap,
  aiRecommendation,
) => {
  if (aiRecommendation?.recommended_node_id) {
    const aiNode = nodeMap.get(aiRecommendation.recommended_node_id);
    if (aiNode) {
      return { ...aiNode, recommendReason: aiRecommendation.reason };
    }
  }
  return nodes.find((node) => {
    if (node.status !== "unlearned") {
      return false;
    }
    const ids = prerequisiteMap.get(node.id) || [];
    return ids.every((id) => nodeMap.get(id)?.status !== "unlearned");
  });
};

const isCanvasBackground = (target, containerRef) =>
  target === containerRef?.current ||
  target.tagName === "svg" ||
  target.classList.contains("absolute");

const updateNodePositionInList = (nodes, next) =>
  nodes.map((node) =>
    node.id === next.id ? { ...node, x: next.x, y: next.y } : node,
  );

const useRafChannel = () => {
  const frameRef = useRef(null);
  const latestRef = useRef(null);

  const schedule = useCallback((value, commit) => {
    latestRef.current = value;
    if (frameRef.current !== null) {
      return;
    }
    frameRef.current = requestAnimationFrame(() => {
      const next = latestRef.current;
      frameRef.current = null;
      if (next) {
        commit(next);
      }
    });
  }, []);

  const flush = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    const pending = latestRef.current;
    latestRef.current = null;
    return pending;
  }, []);

  const cancel = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  return useMemo(
    () => ({ schedule, flush, cancel }),
    [schedule, flush, cancel],
  );
};

export const useGraphInteraction = (
  initialNodes = [],
  initialEdges = [],
  aiRecommendation = null,
) => {
  const [nodes, setNodes] = useState(initialNodes);
  const [edges, setEdges] = useState(initialEdges);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [draggingNodeId, setDraggingNodeId] = useState(null);
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef(dragStart);
  const positionRef = useRef(position);
  const panChannel = useRafChannel();
  const nodeChannel = useRafChannel();

  useEffect(() => {
    positionRef.current = position;
  }, [position]);

  const nodeMap = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );
  const prerequisiteMap = useMemo(() => buildPrerequisiteMap(edges), [edges]);
  const selectedNode = useMemo(
    () => nodeMap.get(selectedNodeId),
    [nodeMap, selectedNodeId],
  );
  const recommendedNode = useMemo(
    () =>
      findRecommendedNode(nodes, nodeMap, prerequisiteMap, aiRecommendation),
    [nodes, nodeMap, prerequisiteMap, aiRecommendation],
  );

  const handleWheel = useCallback((e) => {
    if (e.ctrlKey || e.metaKey || e.deltaMode === 0) {
      e.preventDefault();
      setScale((current) =>
        Math.min(
          Math.max(current - e.deltaY * WHEEL_SENSITIVITY, MIN_SCALE),
          MAX_WHEEL_SCALE,
        ),
      );
    }
  }, []);

  const handleMouseDown = useCallback((e, containerRef) => {
    if (!isCanvasBackground(e.target, containerRef)) {
      return;
    }
    const currentPosition = positionRef.current;
    const nextDragStart = {
      x: e.clientX - currentPosition.x,
      y: e.clientY - currentPosition.y,
    };
    isDraggingRef.current = true;
    dragStartRef.current = nextDragStart;
    setIsDragging(true);
    setDragStart(nextDragStart);
  }, []);

  const handleMouseMove = useCallback(
    (e, containerRef) => {
      if (isDraggingRef.current) {
        const origin = dragStartRef.current;
        panChannel.schedule(
          { x: e.clientX - origin.x, y: e.clientY - origin.y },
          setPosition,
        );
      }
      if (draggingNodeId && containerRef?.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const current = positionRef.current;
        nodeChannel.schedule(
          {
            id: draggingNodeId,
            x: (e.clientX - rect.left - current.x) / scale,
            y: (e.clientY - rect.top - current.y) / scale,
          },
          (next) =>
            setNodes((prev) => updateNodePositionInList(prev, next)),
        );
      }
    },
    [draggingNodeId, scale, panChannel, nodeChannel],
  );

  const handleMouseUp = useCallback(() => {
    const pendingPosition = panChannel.flush();
    if (pendingPosition) {
      positionRef.current = pendingPosition;
      setPosition(pendingPosition);
    }
    const pendingNode = nodeChannel.flush();
    if (pendingNode) {
      setNodes((prev) => updateNodePositionInList(prev, pendingNode));
    }
    isDraggingRef.current = false;
    setIsDragging(false);
    setDraggingNodeId(null);
  }, [panChannel, nodeChannel]);

  useEffect(
    () => () => {
      panChannel.cancel();
      nodeChannel.cancel();
    },
    [panChannel, nodeChannel],
  );

  const setNodeStatus = useCallback((id, status) => {
    setNodes((prev) =>
      prev.map((node) => (node.id === id ? { ...node, status } : node)),
    );
  }, []);

  const resetView = useCallback(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

  const zoomIn = useCallback(() => {
    setScale((s) => Math.min(s + ZOOM_STEP, 2));
  }, []);

  const zoomOut = useCallback(() => {
    setScale((s) => Math.max(s - ZOOM_STEP, MIN_SCALE));
  }, []);

  return {
    nodes,
    edges,
    selectedNodeId,
    selectedNode,
    recommendedNode,
    scale,
    position,
    isDragging,
    draggingNodeId,
    setNodes,
    setEdges,
    setSelectedNodeId,
    setDraggingNodeId,
    setPosition,
    handleWheel,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    setNodeStatus,
    resetView,
    zoomIn,
    zoomOut,
  };
};

export default useGraphInteraction;
