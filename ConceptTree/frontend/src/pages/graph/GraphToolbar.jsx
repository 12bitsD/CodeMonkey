import {
  ArrowLeft,
  Bell,
  CalendarDays,
  Edit3,
  Loader,
  Pause,
  Play,
  Save,
  Share2,
  SlidersHorizontal,
} from "lucide-react";
import LanguageToggle from "../../components/common/LanguageToggle";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  COMMON_SAVING_KEY,
  formatPlanDateLabel,
  getPlanFrequencyLabel,
  resolveLocale,
  SPIN_CLASS,
} from "./graphUtils";

const ICON_BUTTON_CLASS =
  "p-2 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-50 rounded-xl " +
  "transition-all";
const META_PILL_CLASS =
  "inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] " +
  "font-medium";

function PlanSummaryBar({ plan, planTitle, learnedCount, totalCount }) {
  const { language, t } = useLanguage();
  const percent = totalCount > 0 ? (learnedCount / totalCount) * 100 : 0;
  return (
    <div>
      <h1 className="text-sm font-semibold text-zinc-800">
        {planTitle || plan?.title || t("graph.loading")}
      </h1>
      <div className="mt-0.5 flex items-center gap-2">
        <div className="h-1 w-16 overflow-hidden rounded-full bg-zinc-100">
          <div
            className="h-full rounded-full bg-[#202020] transition-[width] duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>
        <span className="text-[10px] font-medium tracking-wide text-zinc-400">
          {t("graph.mastered", {
            completed: learnedCount,
            total: totalCount,
          })}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className={`${META_PILL_CLASS} bg-zinc-100 text-zinc-500`}>
          <CalendarDays size={11} />
          {getPlanFrequencyLabel(
            plan?.studyFrequency,
            plan?.studyDaysPerWeek,
            t,
          )}
        </span>
        {plan?.targetEndDate ? (
          <span className={`${META_PILL_CLASS} bg-amber-50 text-amber-700`}>
            {t("graph.due", {
              date: formatPlanDateLabel(plan.targetEndDate, language),
            })}
          </span>
        ) : null}
        {plan?.reminderEnabled ? (
          <span className={`${META_PILL_CLASS} bg-teal-50 text-teal-700`}>
            <Bell size={11} />
            {plan?.reminderTime || t("graph.reminderOn")}
          </span>
        ) : null}
        {plan?.status === "paused" ? (
          <span className={`${META_PILL_CLASS} bg-zinc-900 text-white`}>
            {t("status.paused")}
          </span>
        ) : null}
        {plan?.status === "archived" ? (
          <span className={`${META_PILL_CLASS} bg-zinc-900 text-white`}>
            {t("status.archived")}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function SaveStatusSlot({ lifecycle }) {
  const { language, t } = useLanguage();
  if (lifecycle.savedAt && !lifecycle.isDirty) {
    const time = lifecycle.savedAt.toLocaleTimeString(
      resolveLocale(language),
      { hour: "2-digit", minute: "2-digit" },
    );
    return (
      <span className="px-2 text-[10px] text-zinc-400">
        {t("graph.savedAt", { time })}
      </span>
    );
  }
  if (lifecycle.isDirty) {
    return (
      <button
        type="button"
        onClick={lifecycle.savePlan}
        disabled={lifecycle.isSaving}
        className={
          "flex items-center gap-1.5 rounded-md bg-[#202020] px-3 py-1.5 " +
          "text-xs font-medium text-white " +
          "transition-[background-color,transform] duration-150 " +
          "hover:bg-black active:scale-[0.98] disabled:opacity-50"
        }
      >
        <Save size={12} />
        {t(lifecycle.isSaving ? COMMON_SAVING_KEY : "graph.savePlan")}
      </button>
    );
  }
  return null;
}

function PauseResumeButton({ plan, lifecycle }) {
  const { t } = useLanguage();
  if (plan?.status === "archived") {
    return null;
  }
  const isPaused = plan?.status === "paused";
  const toneClass = isPaused
    ? "bg-zinc-900 text-white hover:bg-zinc-700"
    : "text-zinc-400 hover:text-zinc-900 hover:bg-zinc-50";
  let icon = <Pause size={18} strokeWidth={1.5} />;
  if (lifecycle.isTogglingStatus) {
    icon = <Loader size={18} className={SPIN_CLASS} strokeWidth={1.5} />;
  } else if (isPaused) {
    icon = <Play size={18} strokeWidth={1.5} />;
  }
  return (
    <button
      type="button"
      className={
        `p-2 rounded-xl transition-all disabled:opacity-50 ${toneClass}`
      }
      title={t(isPaused ? "graph.resume" : "graph.pause")}
      onClick={lifecycle.togglePause}
      disabled={lifecycle.isTogglingStatus}
    >
      {icon}
    </button>
  );
}

function ShareButton({ lifecycle }) {
  const { t } = useLanguage();
  const toneClass = lifecycle.isSharing
    ? "bg-zinc-900 text-white"
    : "text-zinc-400 hover:text-zinc-900 hover:bg-zinc-50";
  return (
    <button
      type="button"
      className={
        `p-2 rounded-xl transition-all disabled:opacity-50 ${toneClass}`
      }
      title={t("graph.share")}
      onClick={lifecycle.sharePlan}
      disabled={lifecycle.isSharing}
    >
      {lifecycle.isSharing ? (
        <Loader size={18} className={SPIN_CLASS} strokeWidth={1.5} />
      ) : (
        <Share2 size={18} strokeWidth={1.5} />
      )}
    </button>
  );
}

function SettingsButton({ onOpen }) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      className={ICON_BUTTON_CLASS}
      title={t("graph.settings")}
      onClick={onOpen}
    >
      <SlidersHorizontal size={18} strokeWidth={1.5} />
    </button>
  );
}

function EditGoalButton({ onEditGoal }) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      className={ICON_BUTTON_CLASS}
      title={t("graph.editGoal")}
      onClick={onEditGoal}
    >
      <Edit3 size={18} strokeWidth={1.5} />
    </button>
  );
}

export function GraphToolbar({ graphData, lifecycle, onEditGoal }) {
  return (
    <div className="pointer-events-none absolute left-0 right-0 top-0 z-20 px-6 py-4">
      <div className="mx-auto flex max-w-screen-xl items-start justify-between">
        <div className="apple-toolbar pointer-events-auto flex items-center gap-4 rounded-lg px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={lifecycle.navigateBack}
            className="text-zinc-400 transition-colors hover:text-zinc-900"
          >
            <ArrowLeft size={20} strokeWidth={1.5} />
          </button>
          <div className="h-4 w-px bg-zinc-200" />
          <PlanSummaryBar
            plan={graphData.plan}
            planTitle={graphData.planTitle}
            learnedCount={graphData.learnedCount}
            totalCount={graphData.totalCount}
          />
        </div>
        <div className="apple-toolbar pointer-events-auto flex items-center gap-1 rounded-lg p-2">
          <LanguageToggle className="mr-1 hidden xl:inline-flex" />
          <SaveStatusSlot lifecycle={lifecycle} />
          <SettingsButton onOpen={() => lifecycle.setShowPlanSettings(true)} />
          <PauseResumeButton
            plan={graphData.plan}
            lifecycle={lifecycle}
          />
          <ShareButton lifecycle={lifecycle} />
          <EditGoalButton onEditGoal={onEditGoal} />
        </div>
      </div>
    </div>
  );
}
