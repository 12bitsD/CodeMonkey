import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useGraphContext } from "../../contexts/GraphContext";
import { usePlanContext } from "../../contexts/PlanContext";
import { useToast } from "../../contexts/ToastContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { useGraphInteraction } from "../../hooks/useGraphInteraction";
import { aiApi, graphApi } from "../../services/api";
import { calculateLayout } from "../../utils/layoutEngine";
import { toggleNodeStatus } from "../../utils/graphUtils";
import {
  centerNodesInRect,
  computeEdgeGeometries,
} from "./graphUtils";

const POSITION_SAVE_DELAY_MS = 500;

function useAiRecommendation(planId, loading) {
  const { language } = useLanguage();
  const [recommendation, setRecommendation] = useState(null);

  useEffect(() => {
    if (!planId || loading) {
      return undefined;
    }
    const controller = new AbortController();
    aiApi
      .recommendNext(planId, { signal: controller.signal, language })
      .then((data) => {
        if (!controller.signal.aborted && data?.recommended_node_id) {
          setRecommendation(data);
        }
      })
      .catch((error) => {
        if (error?.name !== "AbortError") {
          setRecommendation(null);
        }
      });
    return () => controller.abort();
  }, [language, planId, loading]);

  return recommendation;
}

function useNodePositionSaver(planId) {
  const { t } = useLanguage();
  const toast = useToast();
  const pendingRef = useRef(new Map());
  const timerRef = useRef(null);

  const flush = () => {
    if (!planId || pendingRef.current.size === 0) {
      return;
    }
    const positions = Array.from(pendingRef.current.values());
    pendingRef.current.clear();
    graphApi.updateNodePositions(planId, positions).catch((err) => {
      console.error("Failed to save node positions", err);
      toast.error(t("graph.toast.positionFailed"));
    });
  };

  const schedule = (id, x, y) => {
    if (!id) {
      return;
    }
    pendingRef.current.set(id, { nodeId: id, x, y });
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      flush();
    }, POSITION_SAVE_DELAY_MS);
  };

  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    },
    [],
  );

  return schedule;
}

export function useGraphPlanData(planId) {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const { plans, actions } = usePlanContext();
  const { graphsByPlanId, actions: graphActions } = useGraphContext();
  const toast = useToast();
  const containerRef = useRef(null);
  const draggingPosRef = useRef({ id: null, x: 0, y: 0 });
  const hasCenteredRef = useRef(false);
  const viewportRef = useRef({ position: { x: 0, y: 0 }, scale: 1 });
  const [planTitle, setPlanTitle] = useState(null);
  const [loading, setLoading] = useState(true);
  const plan = plans.find((item) => item.id === planId);
  const cachedGraph = planId ? graphsByPlanId[planId] : null;
  const cachedGraphRef = useRef(cachedGraph);
  const aiRecommendation = useAiRecommendation(planId, loading);
  const schedulePositionSave = useNodePositionSaver(planId);
  const interaction = useGraphInteraction([], [], aiRecommendation);
  const {
    nodes,
    edges,
    setNodes,
    setEdges,
    setPosition,
    setSelectedNodeId,
  } = interaction;

  const applyGraphSnapshot = useCallback(
    (data) => {
      if (data.title) {
        setPlanTitle(data.title);
      }
      setNodes(data.nodes);
      setEdges(data.edges || []);
      graphActions.setGraph(planId, {
        title: data.title || null,
        nodes: data.nodes,
        edges: data.edges || [],
      });
    },
    [graphActions, planId, setEdges, setNodes],
  );

  useEffect(() => {
    viewportRef.current = {
      position: interaction.position,
      scale: interaction.scale,
    };
  }, [interaction.position, interaction.scale]);

  useEffect(() => {
    cachedGraphRef.current = cachedGraph;
  }, [cachedGraph]);

  useEffect(() => {
    if (!cachedGraph) {
      return;
    }
    if (cachedGraph.title) {
      setPlanTitle(cachedGraph.title);
    }
    setNodes(cachedGraph.nodes || []);
    setEdges(cachedGraph.edges || []);
    setLoading(false);
  }, [cachedGraph, setEdges, setNodes]);

  useEffect(() => {
    hasCenteredRef.current = false;
    if (!planId) {
      return;
    }
    const snapshot = cachedGraphRef.current;
    setLoading(!snapshot);
    graphApi
      .get(planId)
      .then((data) => {
        if (data?.nodes) {
          applyGraphSnapshot(data);
        }
      })
      .catch((err) => {
        console.error("Failed to load graph", err);
        toast.error(
          t(
            snapshot?.nodes?.length
              ? "graph.toast.loadCache"
              : "graph.toast.loadFailed",
          ),
        );
      })
      .finally(() => setLoading(false));
  }, [applyGraphSnapshot, planId, t, toast]);

  useEffect(() => {
    const container = containerRef.current;
    if (hasCenteredRef.current || nodes.length === 0 || !container) {
      return;
    }
    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return;
    }
    setPosition(centerNodesInRect(nodes, rect));
    hasCenteredRef.current = true;
  }, [nodes, loading, setPosition]);

  useEffect(() => {
    const nodeId = searchParams.get("node");
    if (nodeId && !loading && nodes.length > 0) {
      setSelectedNodeId(nodeId);
    }
  }, [searchParams, loading, nodes.length, setSelectedNodeId]);

  const nodeMap = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );
  const edgeGeometries = useMemo(
    () => computeEdgeGeometries(edges, nodeMap),
    [edges, nodeMap],
  );
  const ghostNodeIds = useMemo(
    () =>
      new Set(
        nodes
          .filter((node) => node._ghost || node.isGhost)
          .map((node) => node.id),
      ),
    [nodes],
  );
  const learnedCount = nodes.filter((n) => n.status === "learned").length;
  const totalCount = nodes.filter((n) => n.status !== "skipped").length;

  const handleNodeStatusChange = async (nodeId, newStatus) => {
    const previousStatus = nodes.find((n) => n.id === nodeId)?.status;
    interaction.setNodeStatus(nodeId, newStatus);
    try {
      const result = await graphApi.updateNodeStatus(
        planId,
        nodeId,
        newStatus,
      );
      if (result?.plan) {
        actions.updatePlanProgress(
          planId,
          result.plan.progress,
          result.plan.total,
        );
      }
    } catch (err) {
      console.error("Failed to save node status", err);
      if (previousStatus) {
        interaction.setNodeStatus(nodeId, previousStatus);
      }
      toast.error(t("graph.toast.statusFailed"));
    }
  };

  const handleDoubleClickNode = (event, nodeId, currentStatus) => {
    event.stopPropagation();
    handleNodeStatusChange(nodeId, toggleNodeStatus(currentStatus));
  };

  const handleContainerMouseMove = (event) => {
    interaction.handleMouseMove(event, containerRef);
    const { draggingNodeId } = interaction;
    if (draggingNodeId && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const viewport = viewportRef.current;
      draggingPosRef.current = {
        id: draggingNodeId,
        x: (event.clientX - rect.left - viewport.position.x) / viewport.scale,
        y: (event.clientY - rect.top - viewport.position.y) / viewport.scale,
      };
    }
  };

  const handleContainerMouseUp = () => {
    const { id, x, y } = draggingPosRef.current;
    interaction.handleMouseUp();
    if (id) {
      schedulePositionSave(id, x, y);
      draggingPosRef.current = { id: null, x: 0, y: 0 };
    }
  };

  const centerCanvas = () => {
    if (containerRef.current && nodes.length > 0) {
      const rect = containerRef.current.getBoundingClientRect();
      setPosition(centerNodesInRect(nodes, rect));
    } else {
      interaction.resetView();
    }
  };

  const handleRelayoutGraph = () => {
    if (!nodes.length) {
      return;
    }
    const targetNode = nodes.find((node) => node.isTarget);
    const targetNodeId =
      targetNode?.id || plan?.targetNodeId || nodes[nodes.length - 1]?.id;
    const positions = calculateLayout(nodes, edges, targetNodeId);
    const nextNodes = nodes.map((node) => ({
      ...node,
      x: positions[node.id]?.x ?? node.x,
      y: positions[node.id]?.y ?? node.y,
    }));
    setNodes(nextNodes);
    graphActions.setGraph(planId, {
      title: planTitle || plan?.title || null,
      nodes: nextNodes,
      edges,
    });
    if (planId) {
      const payload = nextNodes.map(({ id, x, y }) => ({
        nodeId: id,
        x,
        y,
      }));
      graphApi.updateNodePositions(planId, payload).catch((err) => {
        console.error("Failed to save relayout", err);
        toast.error(t("graph.toast.layoutRetry"));
      });
    }
    centerCanvas();
  };

  return {
    plan,
    planTitle,
    loading,
    containerRef,
    interaction,
    ghostNodeIds,
    edgeGeometries,
    learnedCount,
    totalCount,
    applyGraphSnapshot,
    handleNodeStatusChange,
    handleDoubleClickNode,
    handleContainerMouseMove,
    handleContainerMouseUp,
    centerCanvas,
    handleRelayoutGraph,
  };
}
