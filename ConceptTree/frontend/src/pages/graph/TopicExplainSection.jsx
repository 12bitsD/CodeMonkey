import {
  BookOpen,
  ChevronDown,
  Loader,
  Save,
  Sparkles,
} from "lucide-react";
import MarkdownContent from "../../components/common/MarkdownContent";
import { useLanguage } from "../../contexts/LanguageContext";
import { COMMON_SAVING_KEY, SPIN_CLASS } from "./graphUtils";

const SMALL_LABEL_CLASS =
  "text-[0.65625rem] font-semibold uppercase leading-4 tracking-[0.075em] " +
  "text-[#8f8e8b]";
function TopicTriggerIcon({ state }) {
  if (state?.loading) {
    return (
      <Loader
        size={12}
        className="mt-1.5 flex-shrink-0 animate-spin text-teal-400"
      />
    );
  }
  if (state?.content) {
    return (
      <ChevronDown
        size={12}
        className={`mt-1.5 flex-shrink-0 text-teal-400 transition-transform ${
          state.expanded ? "rotate-180" : ""
        }`}
      />
    );
  }
  return (
    <Sparkles
      size={12}
      className="mt-1.5 flex-shrink-0 text-zinc-300 transition-colors group-hover:text-teal-400"
    />
  );
}

const getSaveTopicLabelKey = (saving, saved) => {
  if (saving) {
    return COMMON_SAVING_KEY;
  }
  return saved ? "graph.saved" : "graph.saveToNotes";
};

function SaveTopicButton({ item, index, explain, explainKey }) {
  const { t } = useLanguage();
  const saving = Boolean(explain.savingNotes[explainKey]);
  const saved = Boolean(explain.savedNotes[explainKey]);
  const labelKey = getSaveTopicLabelKey(saving, saved);
  return (
    <button
      type="button"
      aria-label={t("graph.saveTopic", { name: item })}
      onClick={() => explain.saveExplainNote(item, index)}
      disabled={saving}
      className={
        "inline-flex items-center gap-1.5 rounded-full border " +
        "border-teal-200 bg-white/80 px-3 py-1.5 text-[11px] font-medium " +
        "text-teal-700 transition-colors hover:border-teal-300 " +
        "hover:text-teal-900 disabled:cursor-not-allowed disabled:opacity-50"
      }
    >
      {saving ? (
        <Loader size={12} className={SPIN_CLASS} />
      ) : (
        <Save size={12} />
      )}
      {t(labelKey)}
    </button>
  );
}

function TopicExplainItem({ item, index, nodeId, explain }) {
  const { language, t } = useLanguage();
  const explainKey = `${nodeId}_${index}_${language}`;
  const state = explain.states[explainKey];
  return (
    <li className="text-[0.8125rem] text-[#5f5e5b]">
      <button
        type="button"
        className="group flex w-full items-start gap-3 text-left transition-colors hover:text-teal-700"
        onClick={() => explain.explainTopic(item, index)}
      >
        <div className="mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-zinc-200 transition-colors group-hover:bg-teal-500" />
        <span className="flex-1 leading-[1.55]">{item}</span>
        <TopicTriggerIcon state={state} />
      </button>
      {state?.expanded && state?.content && (
        <div className="ml-4 mt-3 rounded-2xl border border-teal-100/90 bg-gradient-to-br from-teal-50 via-white to-cyan-50 p-4 shadow-[0_12px_32px_rgba(20,184,166,0.08)]">
          <div className="mb-3 flex items-center justify-between gap-3">
            <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-teal-500">
              {t("graph.aiExplanation")}
            </span>
            <SaveTopicButton
              item={item}
              index={index}
              explain={explain}
              explainKey={explainKey}
            />
          </div>
          <MarkdownContent content={state.content} />
        </div>
      )}
      {state?.loading && (
        <div className="ml-4 mt-2 animate-pulse rounded-xl border border-zinc-100 bg-zinc-50 p-3 text-xs text-zinc-400">
          {t("graph.generatingExplanation")}
        </div>
      )}
    </li>
  );
}

export function CoreContentSection({ node, explain }) {
  const { t } = useLanguage();
  if (!node.what?.length) {
    return null;
  }
  return (
    <section>
      <div className="mb-3 flex items-start justify-between gap-4">
        <h4 className={`flex shrink-0 items-center gap-2 ${SMALL_LABEL_CLASS}`}>
          <BookOpen size={13} strokeWidth={1.8} /> {t("graph.coreContent")}
        </h4>
        <p className="max-w-[12rem] text-right text-[0.625rem] uppercase leading-4 tracking-[0.06em] text-[#8f8e8b]">
          {t("graph.explainHint")}
        </p>
      </div>
      <ul className="space-y-2">
        {node.what.map((item, index) => (
          <TopicExplainItem
            key={index}
            item={item}
            index={index}
            nodeId={node.id}
            explain={explain}
          />
        ))}
      </ul>
    </section>
  );
}

