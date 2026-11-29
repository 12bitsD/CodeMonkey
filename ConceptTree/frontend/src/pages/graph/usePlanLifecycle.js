import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../../contexts/LanguageContext";
import { usePlanContext } from "../../contexts/PlanContext";
import { useToast } from "../../contexts/ToastContext";
import {
  createPlanSettingsState,
  getPlanFrequencyOptions,
} from "./graphUtils";

function buildSettingsPayload(settings) {
  return {
    startDate: settings.startDate || null,
    targetEndDate: settings.targetEndDate || null,
    studyFrequency: settings.studyFrequency,
    studyDaysPerWeek: Number(settings.studyDaysPerWeek) || 3,
    reminderEnabled: settings.reminderEnabled,
    reminderTime: settings.reminderEnabled
      ? settings.reminderTime || null
      : null,
    reminderTimezone: settings.reminderEnabled
      ? settings.reminderTimezone || null
      : null,
  };
}

export function usePlanLifecycle({ planId, plan, planTitle }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { actions } = usePlanContext();
  const toast = useToast();
  const [isDirty, setIsDirty] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [showPlanSettings, setShowPlanSettings] = useState(false);
  const [isUpdatingSettings, setIsUpdatingSettings] = useState(false);
  const [settings, setSettings] = useState(createPlanSettingsState(plan));
  const [isTogglingStatus, setIsTogglingStatus] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const frequencyOptions = useMemo(() => getPlanFrequencyOptions(t), [t]);

  useEffect(() => {
    setSettings(createPlanSettingsState(plan));
  }, [plan]);

  const savePlan = async () => {
    const titleToSave = planTitle || plan?.title;
    if (!planId || isSaving || !titleToSave) {
      return;
    }
    setIsSaving(true);
    try {
      await actions.updatePlan(planId, { title: titleToSave });
      setSavedAt(new Date());
      setIsDirty(false);
      toast.success(t("graph.toast.planSaved"));
    } catch {
      toast.error(t("graph.toast.saveFailed"));
    } finally {
      setIsSaving(false);
    }
  };

  const changeSetting = (field, value) => {
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  const saveSettings = async () => {
    if (!planId || isUpdatingSettings) {
      return;
    }
    setIsUpdatingSettings(true);
    try {
      await actions.updatePlan(planId, buildSettingsPayload(settings));
      setShowPlanSettings(false);
      toast.success(t("graph.toast.settingsUpdated"));
    } catch {
      toast.error(t("graph.toast.settingsFailed"));
    } finally {
      setIsUpdatingSettings(false);
    }
  };

  const togglePause = async () => {
    if (!planId || !plan || isTogglingStatus) {
      return;
    }
    setIsTogglingStatus(true);
    try {
      if (plan.status === "paused") {
        await actions.resumePlan(planId);
        toast.success(t("graph.toast.resumed"));
      } else {
        await actions.pausePlan(planId);
        toast.success(t("graph.toast.paused"));
      }
    } catch {
      return;
    } finally {
      setIsTogglingStatus(false);
    }
  };

  const sharePlan = async () => {
    if (!planId || isSharing) {
      return;
    }
    setIsSharing(true);
    const url = `${window.location.origin}/graph/${planId}`;
    const title = planTitle || plan?.title || t("home.plans");
    try {
      if (navigator.share) {
        await navigator.share({
          title,
          text: t("graph.shareText", { name: title }),
          url,
        });
        toast.success(t("graph.toast.shareOpened"));
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast.success(t("graph.toast.linkCopied"));
      } else {
        toast.error(t("graph.toast.shareUnsupported"));
      }
    } catch (error) {
      if (error?.name !== "AbortError") {
        toast.error(t("graph.toast.shareFailed"));
      }
    } finally {
      setIsSharing(false);
    }
  };

  const navigateBack = () => {
    if (isDirty) {
      setShowLeaveConfirm(true);
    } else {
      navigate("/");
    }
  };

  return {
    isDirty,
    savedAt,
    isSaving,
    showLeaveConfirm,
    setShowLeaveConfirm,
    showPlanSettings,
    setShowPlanSettings,
    isUpdatingSettings,
    settings,
    frequencyOptions,
    isTogglingStatus,
    isSharing,
    savePlan,
    changeSetting,
    saveSettings,
    togglePause,
    sharePlan,
    navigateBack,
  };
}
