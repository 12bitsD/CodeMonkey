import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../../contexts/LanguageContext";
import { useToast } from "../../contexts/ToastContext";
import { aiApi, graphApi } from "../../services/api";

export function useGoalClarification({
  planId,
  plan,
  applyGraphSnapshot,
}) {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [newGoalInput, setNewGoalInput] = useState("");
  const [clarifyResult, setClarifyResult] = useState(null);
  const [isClarifying, setIsClarifying] = useState(false);

  const openEditor = () => {
    setNewGoalInput("");
    setClarifyResult(null);
    setOpen(true);
  };

  const updateInput = (value) => {
    setNewGoalInput(value);
    setClarifyResult(null);
  };

  const clarify = async () => {
    if (!newGoalInput.trim() || !plan) {
      return;
    }
    setIsClarifying(true);
    try {
      const result = await aiApi.clarifyGoal(
        plan.title,
        newGoalInput,
        planId,
        language,
      );
      setClarifyResult(result);
    } catch {
      toast.error(t("graph.toast.analyzeFailed"));
    } finally {
      setIsClarifying(false);
    }
  };

  const apply = async () => {
    if (!clarifyResult) {
      return;
    }
    if (clarifyResult.isLargeChange) {
      setOpen(false);
      setClarifyResult(null);
      navigate(`/?goal=${encodeURIComponent(newGoalInput)}`);
      return;
    }
    try {
      const changes = clarifyResult.changes || {};
      await graphApi.applyChanges(planId, {
        keep: changes.keep || [],
        remove: changes.remove || [],
        add: changes.add || [],
        newTitle: newGoalInput,
      });
      setOpen(false);
      setClarifyResult(null);
      setNewGoalInput("");
      const data = await graphApi.get(planId);
      if (data?.nodes) {
        applyGraphSnapshot(data);
      }
      toast.success(t("graph.toast.goalUpdated"));
    } catch {
      toast.error(t("graph.toast.goalFailed"));
    }
  };

  return {
    open,
    setOpen,
    newGoalInput,
    clarifyResult,
    isClarifying,
    openEditor,
    updateInput,
    clarify,
    apply,
  };
}
