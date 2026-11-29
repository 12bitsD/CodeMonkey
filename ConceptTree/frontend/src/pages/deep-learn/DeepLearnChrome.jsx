import { ArrowLeft, RotateCcw } from "lucide-react";
import LanguageToggle from "../../components/common/LanguageToggle";
import { useLanguage } from "../../contexts/LanguageContext";

const TOOLBAR_BUTTON_CLASS =
  "flex min-h-8 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs " +
  "text-zinc-500 transition-[background-color,color,transform] duration-150 " +
  "hover:bg-black/[0.05] hover:text-zinc-700 active:scale-[0.98] " +
  "disabled:text-zinc-300 disabled:hover:bg-transparent";

export function Header({
  nodeName,
  onBack,
  onRestart,
  noteHref,
  isGeneratingNote,
}) {
  const { t } = useLanguage();
  return (
    <div className="apple-toolbar z-30 flex shrink-0 items-center gap-2 border-x-0 border-t-0 px-3 py-2.5 sm:gap-3 sm:px-4">
      <button
        type="button"
        aria-label={t("deep.backToMap")}
        onClick={onBack}
        className={
          "flex h-8 w-8 items-center justify-center rounded-md " +
          "text-zinc-600 transition-[background-color,transform] " +
          "duration-150 hover:bg-black/[0.06] active:scale-[0.96]"
        }
      >
        <ArrowLeft className="h-4 w-4 text-zinc-600" />
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-400">
          {t("deep.title")}
        </p>
        <span className="block truncate text-sm font-semibold text-zinc-900">
          {nodeName || t("deep.title")}
        </span>
      </div>
      {isGeneratingNote && (
        <span className="flex animate-pulse items-center gap-1.5 px-2 py-1.5 text-xs text-zinc-400">
          {t("deep.note.generating")}
        </span>
      )}
      {noteHref && !isGeneratingNote && (
        <a
          href={noteHref}
          target="_blank"
          rel="noopener noreferrer"
          className={
            "flex min-h-8 items-center gap-1.5 rounded-md border " +
            "border-black/[0.12] bg-white px-3 py-1.5 text-xs font-medium " +
            "text-[#37352f] transition-[background-color,transform] " +
            "duration-150 hover:bg-[#f7f6f3] active:scale-[0.98]"
          }
        >
          {t("deep.note.complete")}
        </a>
      )}
      <button
        type="button"
        aria-label={t("deep.restart")}
        onClick={onRestart}
        disabled={!onRestart}
        className={TOOLBAR_BUTTON_CLASS}
      >
        <RotateCcw className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{t("deep.restart")}</span>
      </button>
      <LanguageToggle className="hidden md:inline-flex" />
    </div>
  );
}

export function RestartConfirmDialog({ open, onCancel, onConfirm }) {
  const { t } = useLanguage();
  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4">
      <div className="w-full max-w-sm rounded-xl border border-black/[0.12] bg-white p-6 shadow-[var(--shadow-float)]">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-zinc-900">
            {t("deep.restartTitle")}
          </h2>
          <p className="mt-2 text-sm leading-6 text-zinc-500">
            {t("deep.restartHelp")}
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-zinc-200 px-3 py-2 text-sm text-zinc-600 transition-colors hover:bg-zinc-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={
              "rounded-md bg-[#202020] px-4 py-2 text-sm font-medium " +
              "text-white transition-[background-color,transform] " +
              "duration-150 hover:bg-black active:scale-[0.98]"
            }
          >
            {t("deep.restartConfirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function FullScreenLoader({ text }) {
  return (
    <div
      className={
        "flex flex-1 items-center justify-center text-sm text-zinc-500"
      }
    >
      {text}
    </div>
  );
}

const INITIAL_STEPS = [
  { key: "concepts", active: true },
  { key: "depth", active: true },
  { key: "lesson", active: false },
];

export function InitializationPanel({ nodeName }) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-1 items-center justify-center px-6">
      <div className="apple-card w-full max-w-xl rounded-xl px-6 py-6">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#f7f6f3] text-[#202020]">
            <span
              className={
                "h-2.5 w-2.5 animate-pulse rounded-full bg-[#202020]"
              }
            />
          </div>
          <div>
            <p className="text-sm font-semibold text-zinc-900">
              {t("deep.initializing.title")}
            </p>
            <p className="text-xs text-zinc-500">
              {t("deep.initializing.subtitle", {
                name: nodeName || t("deep.currentConcept"),
              })}
            </p>
          </div>
        </div>
        <div className="space-y-3 text-sm text-zinc-600">
          {INITIAL_STEPS.map((step) => (
            <div key={step.key} className="flex items-center gap-3">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  step.active ? "bg-teal-400" : "bg-zinc-300"
                }`}
              />
              <span>{t(`deep.initializing.${step.key}`)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ErrorBanner({ message }) {
  return (
    <div className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
      {message}
    </div>
  );
}

export function PaneResizeHandle({ label, hint, onMouseDown, onDoubleClick }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint}
      onMouseDown={onMouseDown}
      onDoubleClick={onDoubleClick}
      className={
        "group relative z-10 w-2 shrink-0 cursor-col-resize border-x " +
        "border-black/[0.06] bg-white transition-colors " +
        "hover:bg-black/[0.03] focus:outline-none focus:ring-2 " +
        "focus:ring-inset focus:ring-black/15"
      }
    >
      <span
        className={
          "absolute left-1/2 top-1/2 h-10 w-px -translate-x-1/2 " +
          "-translate-y-1/2 bg-zinc-300 transition-colors " +
          "group-hover:bg-zinc-500"
        }
      />
    </button>
  );
}
