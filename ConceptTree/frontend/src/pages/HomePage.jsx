import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowUp, BookOpen, ChevronRight, FileText,
  MoreVertical, Pause, Play,
} from "lucide-react";
import { Button, Modal } from "../components/ui";
import GoalAnalysisLoader from "../components/loaders/GoalAnalysisLoader";
import GraphGenerationLoader from "../components/loaders/GraphGenerationLoader";
import LocalizedDateInput from "../components/common/LocalizedDateInput";
import WorkspaceShell from "../components/common/WorkspaceShell";
import learningMapIllustration from "../assets/illustrations/learning-map.jpg";
import { useAuth } from "../contexts/AuthContext";
import { useLanguage } from "../contexts/LanguageContext";
import { usePlanContext } from "../contexts/PlanContext";
import { useToast } from "../contexts/ToastContext";
import { aiApi, plansApi } from "../services/api";
import { calculateLayout } from "../utils/layoutEngine";
import { getPlanReminder, getTopPlanReminder } from "../utils/planReminders";
import { compactPlanTitle } from "../utils/planTitle";
import { formatLastStudied } from "../utils/timeFormatting";
import "./HomePage.css";

const TODAY_RECOMMENDATION_CACHE_KEY = "concept_tree_today_recommendation";
const getTodayCacheDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const buildRecommendationCacheKey = (plan, language = "en-US", dateKey = getTodayCacheDate()) => {
  if (!plan?.id) return null;
  return [dateKey, ...(language === "zh-CN" ? [] : [language]), plan.id, plan.progress ?? 0, plan.total ?? 0, plan.status || "active", plan.targetEndDate || ""].join("|");
};
const readTodayRecommendationCache = (cacheKey) => {
  if (!cacheKey || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(TODAY_RECOMMENDATION_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.cacheKey === cacheKey ? parsed.data || null : null;
  } catch { return null; }
};
const writeTodayRecommendationCache = (cacheKey, data) => {
  if (!cacheKey || !data || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TODAY_RECOMMENDATION_CACHE_KEY, JSON.stringify({ cacheKey, data, savedAt: new Date().toISOString() }));
  } catch { /* Storage is optional. */ }
};
const getPurposeOptions = (t) => [
  { id: "explore", label: t("home.purpose.explore"), description: t("home.purpose.exploreHelp") },
  { id: "apply", label: t("home.purpose.apply"), description: t("home.purpose.applyHelp") },
  { id: "master", label: t("home.purpose.master"), description: t("home.purpose.masterHelp") },
];
const getPlanStatusLabel = (plan, t) => {
  if (plan.status === "paused") return t("status.paused");
  if (plan.archivedReason === "completed") return t("status.completed");
  if (plan.status === "archived") return t("status.archived");
  return t("status.active");
};

export default function HomePage() {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const { userProfile, plans, actions } = usePlanContext();
  const { isAuthenticated, logout } = useAuth();
  const toast = useToast();
  const inputRef = useRef(null);
  const generationOperationRef = useRef(null);
  const generationRecoveryRef = useRef({ lastEventId: 0, graphState: null });
  const [inputText, setInputText] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStep, setAnalysisStep] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamProgress, setStreamProgress] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [parsedGoal, setParsedGoal] = useState(null);
  const [learningPurpose, setLearningPurpose] = useState("apply");
  const [activeMenuPlanId, setActiveMenuPlanId] = useState(null);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [planToRename, setPlanToRename] = useState(null);
  const [newName, setNewName] = useState("");
  const [todayRecommendation, setTodayRecommendation] = useState(null);
  const [isLoadingRecommendation, setIsLoadingRecommendation] = useState(false);
  const [deadlinePlan, setDeadlinePlan] = useState(null);
  const [deadlineInput, setDeadlineInput] = useState("");
  const [isSavingDeadline, setIsSavingDeadline] = useState(false);
  const isLoadingScene = isAnalyzing || isGenerating;
  const purposeOptions = useMemo(() => getPurposeOptions(t), [t]);
  const currentPlans = useMemo(() => plans.filter((plan) => plan.status === "active" || plan.status === "paused"), [plans]);
  const topReminder = useMemo(() => getTopPlanReminder(currentPlans), [currentPlans]);
  const todayPlan = topReminder?.plan || currentPlans[0] || null;
  const todayReminder = topReminder?.reminder || (todayPlan ? getPlanReminder(todayPlan) : null);
  const todayReminderCopy = todayReminder ? (() => {
    const headlineKey = `reminder.headline.${todayReminder.level === "on_track" ? "onTrack" : todayReminder.level}`;
    let detailKey = `reminder.detail.${todayReminder.level === "on_track" ? "onTrack" : todayReminder.level}`;
    if (todayReminder.level === "deadline" && todayReminder.daysToDeadline < 0) detailKey = "reminder.detail.deadlinePast";
    const count = todayReminder.level === "deadline" ? Math.max(todayReminder.daysToDeadline || 0, 0) : todayReminder.level === "overdue" ? todayReminder.overdueDays : todayReminder.intervalDays;
    return { headline: t(headlineKey, { name: todayPlan?.title || "", count }), detail: t(detailKey, { name: todayPlan?.title || "", count }) };
  })() : null;
  const todayRecommendationCacheKey = useMemo(() => buildRecommendationCacheKey(todayPlan, language), [language, todayPlan]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    const load = async () => {
      if (!isAuthenticated || !todayPlan?.id || todayPlan.status !== "active") {
        setTodayRecommendation(null);
        clearTimeout(timeoutId);
        return;
      }
      const cached = readTodayRecommendationCache(todayRecommendationCacheKey);
      if (cached) {
        setTodayRecommendation(cached);
        setIsLoadingRecommendation(false);
        clearTimeout(timeoutId);
        return;
      }
      setIsLoadingRecommendation(true);
      try {
        const result = await aiApi.recommendNext(todayPlan.id, { signal: controller.signal, language });
        if (!cancelled) {
          setTodayRecommendation(result || null);
          if (result?.recommended_node_id) writeTodayRecommendationCache(todayRecommendationCacheKey, result);
        }
      } catch (error) {
        if (!cancelled && error?.name !== "AbortError") setTodayRecommendation(null);
      } finally {
        clearTimeout(timeoutId);
        if (!cancelled) setIsLoadingRecommendation(false);
      }
    };
    load();
    return () => { cancelled = true; clearTimeout(timeoutId); controller.abort(); };
  }, [isAuthenticated, language, todayPlan?.id, todayPlan?.status, todayRecommendationCacheKey]);

  const openDeadlineModal = (plan) => {
    setDeadlinePlan(plan);
    setDeadlineInput(plan.targetEndDate ? String(plan.targetEndDate).slice(0, 10) : "");
  };
  const saveDeadline = async () => {
    if (!deadlinePlan) return;
    const planId = deadlinePlan.id;
    const nextTargetEndDate = deadlineInput || null;
    const previousPlans = plans;
    actions.setPlans((prev) => prev.map((plan) => plan.id === planId ? { ...plan, targetEndDate: nextTargetEndDate, lastAccess: plan.lastAccess || new Date().toISOString() } : plan));
    setDeadlinePlan(null);
    setDeadlineInput("");
    setIsSavingDeadline(true);
    try {
      const updated = await plansApi.update(planId, { targetEndDate: nextTargetEndDate });
      actions.setPlans((prev) => prev.map((plan) => plan.id === planId ? { ...plan, ...updated } : plan));
      toast.success(nextTargetEndDate ? t("toast.deadlineUpdated") : t("toast.deadlineCleared"));
    } catch {
      actions.setPlans(previousPlans);
      toast.error(t("toast.deadlineFailed"));
    } finally { setIsSavingDeadline(false); }
  };
  const redirectToLogin = async (message) => {
    if (message) toast.error(message);
    if (isAuthenticated) await logout();
    navigate(`/auth?redirect=${encodeURIComponent("/")}`);
  };
  const resetGenerationOperation = () => {
    generationOperationRef.current = null;
    generationRecoveryRef.current = { lastEventId: 0, graphState: null };
  };
  const updateGoalInput = (value) => {
    setInputText(value);
    resetGenerationOperation();
  };
  const handleStartAnalysis = async () => {
    if (!inputText.trim()) return;
    if (!isAuthenticated) {
      toast.info(t("toast.signInForAi"));
      navigate("/auth?redirect=%2F");
      return;
    }
    setIsAnalyzing(true);
    setAnalysisStep(0);
    let step = 0;
    const interval = setInterval(() => { step += 1; setAnalysisStep(step); }, 900);
    try {
      const result = await aiApi.parseGoal(inputText, userProfile, language);
      setParsedGoal(result);
      setShowConfirmModal(true);
    } catch (error) {
      if (error?.status === 401) await redirectToLogin(t("toast.sessionExpired"));
      else toast.error(t("toast.parseFailed"));
    } finally { clearInterval(interval); setIsAnalyzing(false); }
  };
  const handleConfirmGeneration = async () => {
    const confirmedInterpretation = parsedGoal?.interpretation?.trim() || inputText;
    setShowConfirmModal(false);
    setIsGenerating(true);
    setStreamProgress(null);
    try {
      if (!generationOperationRef.current) generationOperationRef.current = crypto.randomUUID();
      const operationId = generationOperationRef.current;
      const result = await aiApi.generateV2(inputText, confirmedInterpretation, learningPurpose, userProfile, {
        onEvent: (_event, graphState, lastEventId) => {
          generationRecoveryRef.current = { lastEventId, graphState };
          setStreamProgress({ received: graphState.received, total: graphState.nodes.length });
        },
      }, language, { operationId, ...generationRecoveryRef.current });
      const positions = calculateLayout(result.nodes || [], result.edges || [], result.targetNodeId);
      const newPlan = await actions.createPlan(inputText, {
        title: parsedGoal?.title?.trim() || confirmedInterpretation,
        interpretation: confirmedInterpretation,
        targetNodeId: result.targetNodeId,
        edges: result.edges || [],
        nodes: (result.nodes || []).map((node) => ({ ...node, status: "unlearned", x: positions[node.id]?.x ?? node.x, y: positions[node.id]?.y ?? node.y, isTarget: node.id === result.targetNodeId })),
      }, learningPurpose, { idempotencyKey: operationId });
      generationOperationRef.current = null;
      generationRecoveryRef.current = { lastEventId: 0, graphState: null };
      setIsGenerating(false);
      setStreamProgress(null);
      navigate(`/graph/${newPlan.id}`);
      setInputText("");
    } catch (error) {
      if (error?.status === 401) await redirectToLogin(t("toast.sessionExpired"));
      else toast.error(t("toast.graphFailed"));
      setIsGenerating(false);
      setStreamProgress(null);
    }
  };
  const handleArchive = async (id) => { await actions.archivePlan(id, "manual"); setActiveMenuPlanId(null); };
  const handlePauseToggle = async (plan) => {
    if (plan.status === "paused") await actions.resumePlan(plan.id);
    else await actions.pausePlan(plan.id);
    setActiveMenuPlanId(null);
  };
  const openRenameModal = (plan) => { setPlanToRename(plan); setNewName(plan.title); setShowRenameModal(true); setActiveMenuPlanId(null); };
  const saveNewName = async () => {
    if (!planToRename || !newName.trim()) return;
    await actions.updatePlan(planToRename.id, { title: newName.trim() });
    setShowRenameModal(false);
  };

  return <WorkspaceShell active="home">
    <div className="home-v2-page" onClick={() => setActiveMenuPlanId(null)}>
      <section className="home-v2-intro">
        <div>
          <p className="home-v2-overline">{t("home.eyebrow")}</p>
          <h1>{language === "zh-CN" ? "今天想学点什么？" : <>{t("home.title.before")}{t("home.title.emphasis")}{t("home.title.after")}</>}</h1>
          <p>{t("home.subtitle")}</p>
        </div>
        <figure><img src={learningMapIllustration} alt="" /><figcaption>{language === "zh-CN" ? "把目标，慢慢连成路径。" : "Turn a goal into a clear path."}</figcaption></figure>
      </section>

      <section className="home-v2-create" aria-label={t("home.goal.confirmTitle")}>
        {isLoadingScene ? <div className="home-v2-loading">
          {isAnalyzing ? <GoalAnalysisLoader step={analysisStep} /> : null}
          {isGenerating ? <GraphGenerationLoader readyCount={streamProgress?.received || 0} totalCount={streamProgress?.total || 0} /> : null}
        </div> : <>
          <div className="home-v2-composer">
            <textarea ref={inputRef} value={inputText} onChange={(event) => updateGoalInput(event.target.value)} placeholder={t("home.goal.placeholder")} aria-label={t("home.goal.confirmTitle")} />
            <div className="home-v2-composer-footer">
              <button className="home-v2-send" disabled={!inputText.trim()} onClick={handleStartAnalysis} aria-label={t("home.goal.generate")}><ArrowUp size={18} /><span className="sr-only">{t("home.goal.generate")}</span></button>
            </div>
          </div>
          <div className="home-v2-suggestions"><span>{t("home.suggestions.label")}</span>{[t("home.suggestion.backprop"), t("home.suggestion.python"), t("home.suggestion.transformer")].map((text) => <button key={text} onClick={() => { updateGoalInput(text); inputRef.current?.focus(); }}>{text}</button>)}</div>
        </>}
      </section>

      {todayPlan && todayReminder ? <section className={`home-v2-continue ${todayReminder.level}`}>
        <span className="home-v2-continue-icon"><BookOpen size={19} strokeWidth={1.5} /></span>
        <div><p>{todayRecommendation?.recommended_node_id ? t(todayRecommendation.recommendation_source === "local" ? "home.recommendation.local" : "home.recommendation.ai") : t("home.today")}</p><h2>{todayReminderCopy?.headline}</h2><span>{todayPlan.progress}/{todayPlan.total || 0}</span><span className="home-v2-reason">{todayRecommendation?.reason || todayReminderCopy?.detail}</span></div>
        <button onClick={() => navigate(todayRecommendation?.recommended_node_id ? `/graph/${todayPlan.id}?node=${todayRecommendation.recommended_node_id}` : `/graph/${todayPlan.id}`)}>{isLoadingRecommendation ? t("common.loading") : todayRecommendation?.recommended_node_id ? t("home.goLearn") : t("home.continue")}<ArrowUp size={15} /></button>
      </section> : null}

      <section className="home-v2-plans">
        <div className="home-v2-section-heading"><div><h2>{t("home.plans")}</h2><span>{currentPlans.length}</span></div><button onClick={() => navigate("/my-learning")}>{t("learning.tab.plans")}<ChevronRight size={14} /></button></div>
        {currentPlans.length ? <div className="home-v2-plan-list">{currentPlans.map((plan) => {
          const percent = plan.total > 0 ? Math.round((plan.progress / plan.total) * 100) : 0;
          return <div className="home-v2-plan-row" key={plan.id}>
            <button className="home-v2-plan-open" onClick={() => navigate(`/graph/${plan.id}`)}>
              <span className={`home-v2-plan-icon ${plan.status}`}><FileText size={17} strokeWidth={1.6} /></span>
              <span className="home-v2-plan-main"><strong>{compactPlanTitle(plan.title)}</strong><small>{formatLastStudied(plan.lastAccess, language) || t("home.justNow")}</small></span>
              <span className={`home-v2-plan-status ${plan.status}`}><i />{getPlanStatusLabel(plan, t)}</span>
              <span className="home-v2-plan-progress"><span><i style={{ width: `${percent}%` }} /></span><small>{plan.progress} / {plan.total}</small></span>
              <ChevronRight size={15} />
            </button>
            <div className="home-v2-plan-menu" onClick={(event) => event.stopPropagation()}>
              <button aria-label={`${t("home.plans")}: ${compactPlanTitle(plan.title)}`} onClick={() => setActiveMenuPlanId(activeMenuPlanId === plan.id ? null : plan.id)}><MoreVertical size={16} /></button>
              {activeMenuPlanId === plan.id ? <div><button onClick={() => openRenameModal(plan)}>{t("home.plan.rename")}</button><button onClick={() => handlePauseToggle(plan)}>{plan.status === "paused" ? <Play size={13} /> : <Pause size={13} />}{plan.status === "paused" ? t("home.plan.resume") : t("home.plan.pause")}</button><button onClick={() => handleArchive(plan.id)}>{t("home.plan.archive")}</button><button onClick={() => openDeadlineModal(plan)}>{t("home.setDeadline")}</button></div> : null}
            </div>
          </div>;
        })}</div> : <div className="home-v2-empty"><FileText size={24} strokeWidth={1.3} /><p>{t("home.subtitle")}</p></div>}
      </section>
      <footer className="home-v2-footer"><span>LearningMaster</span><span>{language === "zh-CN" ? "一个目标，一条清晰的路径。" : "One goal. One clear path."}</span></footer>

      <Modal isOpen={showConfirmModal} onClose={() => setShowConfirmModal(false)} title={t("home.goal.confirmTitle")} className="max-w-2xl" footer={<><Button variant="ghost" onClick={() => setShowConfirmModal(false)}>{t("home.goal.edit")}</Button><Button onClick={handleConfirmGeneration}>{t("home.goal.confirm")}</Button></>}>
        <div className="space-y-5"><div className="rounded-lg border border-black/[0.07] bg-[#fbfbfa] p-5"><h4 className="mb-2 text-xs font-medium text-zinc-400">{t("home.goal.interpreted")}</h4><p className="text-sm leading-7 text-[#202020]">{parsedGoal?.interpretation}</p></div><div><h4 className="mb-3 text-xs font-medium text-zinc-400">{t("home.goal.purpose")}</h4><div className="grid grid-cols-1 gap-2 md:grid-cols-3">{purposeOptions.map((option) => <button key={option.id} onClick={() => { if (option.id !== learningPurpose) resetGenerationOperation(); setLearningPurpose(option.id); }} className={`rounded-lg border p-3 text-left transition-colors ${learningPurpose === option.id ? "border-zinc-500 bg-zinc-100" : "border-black/[0.1] bg-white hover:bg-zinc-50"}`}><p className="text-xs font-semibold">{option.label}</p><p className="mt-2 text-xs leading-5 text-zinc-500">{option.description}</p></button>)}</div></div></div>
      </Modal>
      <Modal isOpen={Boolean(deadlinePlan)} onClose={() => { if (!isSavingDeadline) { setDeadlinePlan(null); setDeadlineInput(""); } }} title={t("home.deadline.title")} footer={<><Button variant="ghost" onClick={() => { setDeadlinePlan(null); setDeadlineInput(""); }} disabled={isSavingDeadline}>{t("common.cancel")}</Button><Button onClick={saveDeadline} disabled={isSavingDeadline}>{isSavingDeadline ? t("common.saving") : t("home.deadline.save")}</Button></>}>
        <div className="space-y-4"><p className="text-sm leading-6 text-zinc-500">{t("home.deadline.help", { name: deadlinePlan?.title || t("home.plans") })}</p><LocalizedDateInput aria-label={t("home.deadline.title")} className="w-full rounded-lg border border-zinc-200 px-4 py-3 text-sm outline-none focus:border-zinc-400" value={deadlineInput} onChange={(event) => setDeadlineInput(event.target.value)} />{deadlinePlan?.targetEndDate ? <button className="text-xs text-zinc-400 hover:text-zinc-700" onClick={() => setDeadlineInput("")}>{t("home.deadline.clear")}</button> : null}</div>
      </Modal>
      <Modal isOpen={showRenameModal} onClose={() => setShowRenameModal(false)} title={t("home.rename.title")} footer={<><Button variant="ghost" onClick={() => setShowRenameModal(false)}>{t("common.cancel")}</Button><Button onClick={saveNewName} disabled={!newName.trim()}>{t("common.save")}</Button></>}>
        <input type="text" className="w-full rounded-lg border border-zinc-200 px-4 py-3 text-sm outline-none focus:border-zinc-400" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder={t("home.rename.placeholder")} autoFocus />
      </Modal>
    </div>
  </WorkspaceShell>;
}
