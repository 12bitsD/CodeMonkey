import { useEffect, useMemo, useState } from "react";
import { useGraphContext } from "../../contexts/GraphContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { useToast } from "../../contexts/ToastContext";
import { graphApi } from "../../services/api";
import { COMMON_SAVING_KEY, getLocalDateInputValue } from "./graphUtils";

export function useNodeDeadline({ planId, selectedNode, setNodes }) {
  const { t } = useLanguage();
  const { actions: graphActions } = useGraphContext();
  const toast = useToast();
  const [savingMap, setSavingMap] = useState({});
  const [draft, setDraft] = useState("");
  const minDate = useMemo(() => getLocalDateInputValue(), []);
  const currentValue = selectedNode?.targetEndDate
    ? String(selectedNode.targetEndDate).slice(0, 10)
    : "";

  useEffect(() => {
    setDraft(currentValue);
  }, [selectedNode?.id, currentValue]);

  const isSaving = selectedNode ? Boolean(savingMap[selectedNode.id]) : false;
  const changed = selectedNode ? draft !== currentValue : false;
  const isPast = Boolean(draft && draft < minDate);

  const applyLocalUpdate = (nodeId, nextTargetEndDate) => {
    const updater = (list) =>
      list.map((node) =>
        node.id === nodeId
          ? { ...node, targetEndDate: nextTargetEndDate }
          : node,
      );
    setNodes(updater);
    graphActions.updateGraphNodes(planId, updater);
  };

  const save = async () => {
    if (!planId || !selectedNode?.id || !changed) {
      return;
    }
    if (isPast) {
      toast.error(t("graph.toast.deadlinePast"));
      return;
    }
    const nodeId = selectedNode.id;
    const nextTargetEndDate = draft || null;
    setSavingMap((prev) => ({ ...prev, [nodeId]: true }));
    try {
      const result = await graphApi.updateNode(planId, nodeId, {
        targetEndDate: nextTargetEndDate,
      });
      const savedValue = result?.targetEndDate || nextTargetEndDate;
      applyLocalUpdate(nodeId, savedValue);
      setDraft(savedValue ? String(savedValue).slice(0, 10) : "");
      toast.success(
        t(
          nextTargetEndDate
            ? "graph.toast.deadlineUpdated"
            : "graph.toast.deadlineCleared",
        ),
      );
    } catch {
      toast.error(t("graph.toast.deadlineFailed"));
    } finally {
      setSavingMap((prev) => ({ ...prev, [nodeId]: false }));
    }
  };

  return {
    draft,
    setDraft,
    minDate,
    isSaving,
    changed,
    isPast,
    reset: () => setDraft(currentValue),
    save,
    saveLabel: t(isSaving ? COMMON_SAVING_KEY : "common.save"),
  };
}
