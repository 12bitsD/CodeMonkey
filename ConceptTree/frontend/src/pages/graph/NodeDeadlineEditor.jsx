import { CalendarDays, Loader } from "lucide-react";
import LocalizedDateInput
  from "../../components/common/LocalizedDateInput";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  formatPlanDateLabel,
  openDateInputPicker,
  SPIN_CLASS,
} from "./graphUtils";

const DATE_BUTTON_CLASS =
  "rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium " +
  "text-zinc-500 transition-colors hover:border-zinc-300 hover:text-zinc-700";

function DeadlineHint({ node, deadline }) {
  const { language, t } = useLanguage();
  if (deadline.isPast) {
    return <p className="mt-2 text-xs text-red-500">{t("graph.dateFuture")}</p>;
  }
  if (node.targetEndDate) {
    return (
      <p className="mt-2 text-xs text-zinc-400">
        {t("graph.due", {
          date: formatPlanDateLabel(node.targetEndDate, language),
        })}
      </p>
    );
  }
  return (
    <p className="mt-2 text-xs text-zinc-400">{t("graph.dateSaveHelp")}</p>
  );
}

export function NodeDeadlineEditor({ node, deadline }) {
  const { language, t } = useLanguage();
  const blockTyping = (event) => event.preventDefault();
  return (
    <div className="rounded-xl border border-black/[0.07] bg-[#fbfbfa] p-4">
      <label className="flex items-center justify-between gap-4">
        <span
          className={
            "flex items-center gap-2 text-xs font-medium text-zinc-500"
          }
        >
          <CalendarDays size={14} /> {t("graph.nodeDeadline")}
        </span>
        {deadline.isSaving ? (
          <span className="flex items-center gap-1 text-[11px] text-teal-500">
            <Loader size={12} className={SPIN_CLASS} />{" "}
            {t("graph.deadlineSaving")}
          </span>
        ) : null}
      </label>
      <div className="mt-3 flex gap-2">
        <LocalizedDateInput
          language={language}
          wrapperClassName="min-w-0 flex-1"
          min={deadline.minDate}
          inputMode="none"
          className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-zinc-400"
          value={deadline.draft}
          onChange={(event) => deadline.setDraft(event.target.value)}
          onBeforeInput={blockTyping}
          onKeyDown={blockTyping}
          onPaste={blockTyping}
          onDrop={blockTyping}
          onFocus={openDateInputPicker}
          onClick={openDateInputPicker}
          title={t("graph.deadlineHint")}
        />
        {deadline.draft ? (
          <button
            type="button"
            onClick={() => deadline.setDraft("")}
            disabled={deadline.isSaving}
            className={DATE_BUTTON_CLASS}
          >
            {t("graph.clear")}
          </button>
        ) : null}
        {deadline.changed ? (
          <button
            type="button"
            onClick={deadline.reset}
            disabled={deadline.isSaving}
            className={DATE_BUTTON_CLASS}
          >
            {t("common.cancel")}
          </button>
        ) : null}
        <button
          type="button"
          onClick={deadline.save}
          disabled={
            deadline.isSaving || !deadline.changed || deadline.isPast
          }
          className="rounded-xl bg-zinc-900 px-4 text-xs font-medium text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-30"
        >
          {deadline.saveLabel}
        </button>
      </div>
      <DeadlineHint node={node} deadline={deadline} />
    </div>
  );
}

