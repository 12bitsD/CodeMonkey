import { useMemo, useState } from "react";
import { useGraphContext } from "../../contexts/GraphContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { useToast } from "../../contexts/ToastContext";
import { graphApi } from "../../services/api";
import { mergeNodeResources } from "../../utils/resourceSearch";
import { getSearchMoreResourcesLabel } from "./graphUtils";

export function useNodeResources({ planId, selectedNode, setNodes }) {
  const { t } = useLanguage();
  const { actions: graphActions } = useGraphContext();
  const toast = useToast();
  const [loadingMap, setLoadingMap] = useState({});
  const [feedbackMap, setFeedbackMap] = useState({});

  const resources = useMemo(
    () =>
      selectedNode
        ? mergeNodeResources(
            selectedNode.resources,
            selectedNode.resourceSearchCache,
          )
        : [],
    [selectedNode],
  );
  const feedback = selectedNode ? feedbackMap[selectedNode.id] : null;
  const isLoading = selectedNode
    ? Boolean(loadingMap[selectedNode.id])
    : false;
  const expandedCount = Array.isArray(
    selectedNode?.resourceSearchCache?.items,
  )
    ? selectedNode.resourceSearchCache.items.length
    : 0;
  const label = getSearchMoreResourcesLabel({
    loading: isLoading,
    added: feedback?.added || 0,
    expandedCount,
    t,
  });

  const updateNodeCache = (nodeList, nodeId, nextCache) =>
    nodeList.map((node) =>
      node.id === nodeId
        ? { ...node, resourceSearchCache: nextCache }
        : node,
    );

  const searchMore = async () => {
    if (!selectedNode || !planId) {
      return;
    }
    const nodeId = selectedNode.id;
    setLoadingMap((prev) => ({ ...prev, [nodeId]: true }));
    try {
      const result = await graphApi.searchNodeResources(planId, nodeId);
      const nextCache = result.resourceSearchCache || {};
      const added = Number(result.resourcesAdded || 0);
      setNodes((prev) => updateNodeCache(prev, nodeId, nextCache));
      graphActions.updateGraphNodes(planId, (prev) =>
        updateNodeCache(prev, nodeId, nextCache),
      );
      setFeedbackMap((prev) => ({
        ...prev,
        [nodeId]: {
          added,
          total: Array.isArray(nextCache.items) ? nextCache.items.length : 0,
          updatedAt: nextCache.updatedAt || null,
        },
      }));
      if (added > 0) {
        toast.success(t("graph.resource.added", { count: added }));
      } else {
        toast.info(t("graph.toast.noResources"));
      }
    } catch {
      toast.error(t("graph.toast.resourceFailed"));
    } finally {
      setLoadingMap((prev) => ({ ...prev, [nodeId]: false }));
    }
  };

  return {
    resources,
    expandedCount,
    isLoading,
    label,
    searchMore,
  };
}
