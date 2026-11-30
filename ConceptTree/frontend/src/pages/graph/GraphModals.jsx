import { useNavigate } from "react-router-dom";
import { Button, Modal } from "../../components/ui";
import LocalizedDateInput
  from "../../components/common/LocalizedDateInput";
import MasteryQuizModal from "../../components/node/MasteryQuizModal";
import { useLanguage } from "../../contexts/LanguageContext";
import { COMMON_SAVING_KEY } from "./graphUtils";

const FIELD_CLASS =
  "w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm outline-none " +
  "transition-colors focus:border-zinc-400";
const FIELD_LABEL_CLASS = "text-xs font-medium text-zinc-500";
const FIELD_GROUP_CLASS = "space-y-2";
const COMMON_CANCEL_KEY = "common.cancel";

function ClarifyFooter({ clarifyState }) {
  const { t } = useLanguage();
  const close = () => clarifyState.setOpen(false);
  const result = clarifyState.clarifyResult;
  return (
    <>
      <Button variant="ghost" onClick={close}>
        {t(COMMON_CANCEL_KEY)}
      </Button>
      {!result ? (
        <Button
          onClick={clarifyState.clarify}
          disabled={
            clarifyState.isClarifying || !clarifyState.newGoalInput.trim()
          }
        >
          {t(
            clarifyState.isClarifying
              ? "graph.goal.analyzing"
              : "graph.goal.analyze",
          )}
        </Button>
      ) : (
        <Button onClick={clarifyState.apply}>
          {t(
            result.isLargeChange
              ? "graph.goal.createNew"
              : "graph.goal.apply",
          )}
        </Button>
      )}
    </>
  );
}

function GoalClarificationModal({ plan, clarifyState }) {
  const { t } = useLanguage();
  const result = clarifyState.clarifyResult;
  return (
    <Modal
      isOpen={clarifyState.open}
      onClose={() => clarifyState.setOpen(false)}
      title={t("graph.goal.editTitle")}
      footer={<ClarifyFooter clarifyState={clarifyState} />}
    >
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-xs text-zinc-400">
            {t("graph.goal.current")}
          </p>
          <p className="rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-600">
            {plan?.title}
          </p>
        </div>
        <div>
          <p className="mb-2 text-xs text-zinc-400">{t("graph.goal.new")}</p>
          <textarea
            className="h-24 w-full resize-none rounded-lg border border-zinc-200 p-3 text-sm outline-none transition-colors focus:border-zinc-400"
            placeholder={t("graph.goal.placeholder")}
            value={clarifyState.newGoalInput}
            onChange={(event) =>
              clarifyState.updateInput(event.target.value)
            }
          />
        </div>
        {result && (
          <div
            className={`rounded-xl border p-4 ${
              result.isLargeChange
                ? "border-amber-200 bg-amber-50"
                : "border-teal-200 bg-teal-50"
            }`}
          >
            <p className="mb-1 text-sm font-medium">
              {t(
                result.isLargeChange
                  ? "graph.goal.large"
                  : "graph.goal.small",
              )}
            </p>
            <p className="text-xs text-zinc-500">{result.reason}</p>
          </div>
        )}
      </div>
    </Modal>
  );
}

function ReminderSettingsFields({ lifecycle }) {
  const { t } = useLanguage();
  const { settings, changeSetting } = lifecycle;
  const set = (field) => (event) => changeSetting(field, event.target.value);
  const toggleTone = settings.reminderEnabled
    ? "bg-teal-500"
    : "bg-zinc-300";
  const knobPosition = settings.reminderEnabled
    ? "translate-x-6"
    : "translate-x-1";
  return (
    <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4">
      <label className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-zinc-800">
            {t("graph.settings.reminders")}
          </p>
          <p className="text-xs text-zinc-500">
            {t("graph.settings.remindersHelp")}
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            changeSetting("reminderEnabled", !settings.reminderEnabled)
          }
          className={
            "relative inline-flex h-7 w-12 items-center rounded-full " +
            `transition-colors ${toggleTone}`
          }
        >
          <span
            className={
              "inline-block h-5 w-5 transform rounded-full bg-white " +
              `transition-transform ${knobPosition}`
            }
          />
        </button>
      </label>
      {settings.reminderEnabled ? (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className={FIELD_GROUP_CLASS}>
            <span className={FIELD_LABEL_CLASS}>
              {t("graph.settings.time")}
            </span>
            <input
              type="time"
              className={FIELD_CLASS}
              value={settings.reminderTime}
              onChange={set("reminderTime")}
            />
          </label>
          <label className={FIELD_GROUP_CLASS}>
            <span className={FIELD_LABEL_CLASS}>
              {t("graph.settings.timezone")}
            </span>
            <input
              type="text"
              className={FIELD_CLASS}
              value={settings.reminderTimezone}
              onChange={set("reminderTimezone")}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}

function PlanSettingsModal({ lifecycle }) {
  const { t } = useLanguage();
  const { settings, changeSetting } = lifecycle;
  const close = () => lifecycle.setShowPlanSettings(false);
  const set = (field) => (event) => changeSetting(field, event.target.value);
  return (
    <Modal
      isOpen={lifecycle.showPlanSettings}
      onClose={close}
      title={t("graph.settings")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t(COMMON_CANCEL_KEY)}
          </Button>
          <Button
            onClick={lifecycle.saveSettings}
            disabled={lifecycle.isUpdatingSettings}
          >
            {t(
              lifecycle.isUpdatingSettings
                ? COMMON_SAVING_KEY
                : "graph.settings.save",
            )}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className={FIELD_GROUP_CLASS}>
            <span className={FIELD_LABEL_CLASS}>
              {t("graph.settings.start")}
            </span>
            <LocalizedDateInput
              className={FIELD_CLASS}
              value={settings.startDate}
              onChange={set("startDate")}
            />
          </label>
          <label className={FIELD_GROUP_CLASS}>
            <span className={FIELD_LABEL_CLASS}>
              {t("graph.settings.target")}
            </span>
            <LocalizedDateInput
              className={FIELD_CLASS}
              value={settings.targetEndDate}
              onChange={set("targetEndDate")}
            />
          </label>
        </div>
        <div
          className={
            "grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_140px]"
          }
        >
          <label className={FIELD_GROUP_CLASS}>
            <span className={FIELD_LABEL_CLASS}>
              {t("graph.settings.frequency")}
            </span>
            <select
              className={FIELD_CLASS}
              value={settings.studyFrequency}
              onChange={set("studyFrequency")}
            >
              {lifecycle.frequencyOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className={FIELD_GROUP_CLASS}>
            <span className={FIELD_LABEL_CLASS}>
              {t("graph.settings.days")}
            </span>
            <input
              type="number"
              min="1"
              max="7"
              className={FIELD_CLASS}
              value={settings.studyDaysPerWeek}
              onChange={set("studyDaysPerWeek")}
            />
          </label>
        </div>
        <ReminderSettingsFields lifecycle={lifecycle} />
      </div>
    </Modal>
  );
}

function NoteEditorModal({ notesState }) {
  const { t } = useLanguage();
  const isEditing = Boolean(notesState.editingNoteId);
  return (
    <Modal
      isOpen={notesState.showEditor}
      onClose={notesState.closeEditor}
      title={t(isEditing ? "graph.note.edit" : "graph.note.new")}
      footer={
        <Button onClick={notesState.saveNote}>
          {t(isEditing ? "graph.note.saveChanges" : "graph.note.save")}
        </Button>
      }
    >
      <textarea
        className="h-64 w-full resize-none rounded-xl border border-zinc-100 bg-zinc-50 p-4 font-mono text-sm leading-relaxed outline-none transition-colors focus:border-zinc-300 focus:bg-white"
        placeholder={t("graph.note.placeholder")}
        value={notesState.content}
        onChange={(event) => notesState.setContent(event.target.value)}
        autoFocus
      />
    </Modal>
  );
}

function LeaveConfirmModal({ lifecycle }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const close = () => lifecycle.setShowLeaveConfirm(false);
  return (
    <Modal
      isOpen={lifecycle.showLeaveConfirm}
      onClose={close}
      title={t("graph.leave.title")}
      footer={
        <div className="flex w-full gap-3">
          <Button
            variant="ghost"
            className="flex-1"
            onClick={() => {
              close();
              navigate("/");
            }}
          >
            {t("graph.leave.noSave")}
          </Button>
          <Button variant="secondary" className="flex-1" onClick={close}>
            {t(COMMON_CANCEL_KEY)}
          </Button>
          <Button
            className="flex-1"
            onClick={async () => {
              await lifecycle.savePlan();
              close();
              navigate("/");
            }}
          >
            {t("common.save")}
          </Button>
        </div>
      }
    >
      <p className="text-sm text-zinc-500">{t("graph.leave.help")}</p>
    </Modal>
  );
}

export function GraphModals({
  plan,
  clarifyState,
  lifecycle,
  notesState,
  mastery,
}) {
  return (
    <>
      <MasteryQuizModal
        quiz={mastery.quiz}
        onClose={() => mastery.setQuiz(null)}
        onPassed={mastery.handlePassed}
      />
      <GoalClarificationModal plan={plan} clarifyState={clarifyState} />
      <PlanSettingsModal lifecycle={lifecycle} />
      <NoteEditorModal notesState={notesState} />
      <LeaveConfirmModal lifecycle={lifecycle} />
    </>
  );
}
