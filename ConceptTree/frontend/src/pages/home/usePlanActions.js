import { useState } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import { usePlanContext } from "../../contexts/PlanContext";
import { useToast } from "../../contexts/ToastContext";
import { plansApi } from "../../services/api";

function replacePlanTargetDate(plans, planId, updated) {
  return plans.map((plan) =>
    plan.id === planId
      ? {
          ...plan,
          targetEndDate: updated.targetEndDate,
          lastAccess: plan.lastAccess || new Date().toISOString(),
          ...updated,
        }
      : plan,
  );
}

export function usePlanActions() {
  const { t } = useLanguage();
  const { plans, actions } = usePlanContext();
  const toast = useToast();
  const [activeMenuPlanId, setActiveMenuPlanId] = useState(null);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [planToRename, setPlanToRename] = useState(null);
  const [newName, setNewName] = useState("");
  const [deadlinePlan, setDeadlinePlan] = useState(null);
  const [deadlineInput, setDeadlineInput] = useState("");
  const [isSavingDeadline, setIsSavingDeadline] = useState(false);

  const closeDeadlineModal = () => {
    if (isSavingDeadline) {
      return;
    }
    setDeadlinePlan(null);
    setDeadlineInput("");
  };

  const openDeadlineModal = (plan) => {
    if (!plan) {
      return;
    }
    setDeadlinePlan(plan);
    setDeadlineInput(
      plan.targetEndDate ? String(plan.targetEndDate).slice(0, 10) : "",
    );
  };

  const saveDeadline = async () => {
    if (!deadlinePlan) {
      return;
    }
    const planId = deadlinePlan.id;
    const targetEndDate = deadlineInput || null;
    const previousPlans = plans;
    actions.setPlans((prev) =>
      replacePlanTargetDate(prev, planId, { targetEndDate }),
    );
    setDeadlinePlan(null);
    setDeadlineInput("");
    setIsSavingDeadline(false);

    try {
      const updated = await plansApi.update(planId, { targetEndDate });
      actions.setPlans((prev) =>
        prev.map((plan) =>
          plan.id === planId ? { ...plan, ...updated } : plan,
        ),
      );
      toast.success(
        t(targetEndDate ? "toast.deadlineUpdated" : "toast.deadlineCleared"),
      );
    } catch {
      actions.setPlans(previousPlans);
      toast.error(t("toast.deadlineFailed"));
    }
  };

  const archivePlan = async (id) => {
    await actions.archivePlan(id, "manual");
    setActiveMenuPlanId(null);
  };

  const togglePause = async (plan) => {
    if (plan.status === "paused") {
      await actions.resumePlan(plan.id);
    } else {
      await actions.pausePlan(plan.id);
    }
    setActiveMenuPlanId(null);
  };

  const openRenameModal = (plan) => {
    setPlanToRename(plan);
    setNewName(plan.title);
    setShowRenameModal(true);
    setActiveMenuPlanId(null);
  };

  const saveNewName = async () => {
    if (!planToRename || !newName.trim()) {
      return;
    }
    await actions.updatePlan(planToRename.id, { title: newName.trim() });
    setShowRenameModal(false);
  };

  return {
    activeMenuPlanId,
    setActiveMenuPlanId,
    showRenameModal,
    setShowRenameModal,
    newName,
    setNewName,
    openRenameModal,
    saveNewName,
    deadlinePlan,
    deadlineInput,
    setDeadlineInput,
    isSavingDeadline,
    openDeadlineModal,
    closeDeadlineModal,
    saveDeadline,
    archivePlan,
    togglePause,
  };
}
