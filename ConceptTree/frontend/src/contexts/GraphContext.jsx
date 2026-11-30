import { createContext, useContext, useMemo, useState } from "react";
import { readLocalCache, writeLocalCache } from "../services/localCache";

const GraphContext = createContext(null);
const GRAPH_CACHE_KEY = "concept_tree_graph_cache";

const normalizeGraphSnapshot = (graph) => ({
  title: graph?.title || null,
  nodes: Array.isArray(graph?.nodes) ? graph.nodes : [],
  edges: Array.isArray(graph?.edges) ? graph.edges : [],
  updatedAt: Date.now(),
});

const readGraphCache = () => {
  const parsed = readLocalCache(GRAPH_CACHE_KEY, {});
  return parsed && typeof parsed === "object" ? parsed : {};
};

const writeGraphCache = (graphsByPlanId) =>
  writeLocalCache(GRAPH_CACHE_KEY, graphsByPlanId || {});

const resolveNextItems = (updater, currentItems) => {
  const next = typeof updater === "function" ? updater(currentItems) : updater;
  return Array.isArray(next) ? next : currentItems;
};

const updateGraphPart = (prev, planId, key, updater) => {
  const current = prev[planId] || normalizeGraphSnapshot({});
  const next = {
    ...prev,
    [planId]: {
      ...current,
      [key]: resolveNextItems(updater, current[key]),
      updatedAt: Date.now(),
    },
  };
  writeGraphCache(next);
  return next;
};

export const useGraphContext = () => {
  const context = useContext(GraphContext);
  if (!context) {
    throw new Error("useGraphContext must be used within a GraphProvider");
  }
  return context;
};

const createGraphActions = (setGraphsByPlanId) => ({
  setGraph(planId, graph) {
    if (!planId) {
      return;
    }
    setGraphsByPlanId((prev) => {
      const next = { ...prev, [planId]: normalizeGraphSnapshot(graph) };
      writeGraphCache(next);
      return next;
    });
  },
  clearGraph(planId) {
    if (!planId) {
      return;
    }
    setGraphsByPlanId((prev) => {
      const next = { ...prev };
      delete next[planId];
      writeGraphCache(next);
      return next;
    });
  },
  updateGraphNodes(planId, updater) {
    if (!planId) {
      return;
    }
    setGraphsByPlanId((prev) =>
      updateGraphPart(prev, planId, "nodes", updater),
    );
  },
  updateGraphEdges(planId, updater) {
    if (!planId) {
      return;
    }
    setGraphsByPlanId((prev) =>
      updateGraphPart(prev, planId, "edges", updater),
    );
  },
});

export const GraphProvider = ({ children }) => {
  const [graphsByPlanId, setGraphsByPlanId] = useState(() => readGraphCache());
  const actions = useMemo(
    () => createGraphActions(setGraphsByPlanId),
    [],
  );
  const value = useMemo(
    () => ({ graphsByPlanId, actions }),
    [actions, graphsByPlanId],
  );

  return (
    <GraphContext.Provider value={value}>{children}</GraphContext.Provider>
  );
};
