import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileDown } from "lucide-react";
import MarkdownContent from "../components/common/MarkdownContent";
import LanguageToggle from "../components/common/LanguageToggle";
import { deepLearnApi } from "../services/api";
import { downloadHtmlDocument } from "../services/downloadHtml";
import { useLanguage } from "../contexts/LanguageContext";
import { buildCompletionHtmlDocument } from "../utils/completionHtml";
import completionIllustration
  from "../assets/illustrations/completion-path.jpg";

const COMPLETION_TITLE_KEY = "completion.title";

function toSafeFileSlug(value) {
  return String(value || "note").replace(/[^a-zA-Z0-9_-]/g, "-");
}

function useCompletionNote(noteId, t) {
  const [note, setNote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchNote = async () => {
      try {
        setNote(await deepLearnApi.getCompletionNote(noteId));
      } catch {
        setError(t("completion.failed"));
      } finally {
        setLoading(false);
      }
    };
    fetchNote();
  }, [noteId, t]);

  return { note, loading, error };
}

const NoteToolbar = ({ onBack, onExport, t }) => (
  <div
    className={
      "apple-toolbar sticky top-0 z-10 flex items-center gap-3 " +
      "border-x-0 border-t-0 px-4 py-2.5 print:hidden"
    }
  >
    <button
      type="button"
      onClick={onBack}
      className="rounded-lg p-1.5 transition-colors hover:bg-zinc-100"
      aria-label={t("common.back")}
    >
      <ArrowLeft className="h-4 w-4 text-zinc-600" />
    </button>
    <span className="flex-1 text-sm font-semibold text-zinc-700">
      {t(COMPLETION_TITLE_KEY)}
    </span>
    <LanguageToggle className="hidden sm:inline-flex" />
    <button
      type="button"
      onClick={onExport}
      className={
        "flex items-center gap-1.5 rounded-lg border border-zinc-200 " +
        "px-3 py-1.5 text-xs text-zinc-600 transition-colors " +
        "hover:bg-zinc-50 hover:text-zinc-900"
      }
    >
      <FileDown className="h-3.5 w-3.5" />
      {t("completion.export")}
    </button>
  </div>
);

const MissingNoteState = ({ message, onBack, t }) => (
  <div className="flex min-h-screen flex-col items-center justify-center gap-3">
    <p className="text-sm text-zinc-500">{message}</p>
    <button
      type="button"
      onClick={onBack}
      className="text-xs text-teal-600 hover:underline"
    >
      {t("completion.back")}
    </button>
  </div>
);

const NoteArticle = ({ note, contentRef, generatedLabel, t }) => (
  <article
    className={
      "mx-auto my-10 max-w-3xl px-6 py-8 print:my-0 print:max-w-none " +
      "print:p-0 sm:px-10 sm:py-10"
    }
  >
    <img
      src={completionIllustration}
      alt=""
      className="notion-illustration mx-auto mb-10 w-full max-w-lg print:hidden"
    />
    <div className="mb-8 border-b border-black/[0.1] pb-5">
      <p className="notion-section-label">LearningMaster</p>
      <h1 className="mt-2 text-3xl font-bold tracking-[-0.03em] text-[#202020]">
        {t(COMPLETION_TITLE_KEY)}
      </h1>
    </div>
    <div ref={contentRef} className="note-zhihu">
      <MarkdownContent content={note.content} />
    </div>
    <p className="mt-12 text-xs text-zinc-400 print:hidden">{generatedLabel}</p>
  </article>
);

export default function CompletionNotePage() {
  const { planId, nodeId, noteId } = useParams();
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const { note, loading, error } = useCompletionNote(noteId, t);
  const contentRef = useRef(null);
  const goBack = () => navigate(`/deep-learn/${planId}/${nodeId}`);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-zinc-500">
        {t("completion.loading")}
      </div>
    );
  }

  if (error || !note) {
    return (
      <MissingNoteState
        message={error || t("completion.missing")}
        onBack={goBack}
        t={t}
      />
    );
  }

  const generatedLabel = t("completion.generated", {
    date: new Date(note.created_at).toLocaleDateString(
      language === "zh-CN" ? "zh-CN" : "en-US",
    ),
  });

  const exportHtml = () => {
    const html = buildCompletionHtmlDocument({
      title: t(COMPLETION_TITLE_KEY),
      contentHtml: contentRef.current?.innerHTML || "",
      generatedLabel,
      language,
    });
    const slug = toSafeFileSlug(nodeId || note.node_id || note.id);
    downloadHtmlDocument(html, `learning-note-${slug}.html`);
  };

  return (
    <div className="min-h-screen bg-[var(--color-canvas)]">
      <NoteToolbar onBack={goBack} onExport={exportHtml} t={t} />
      <NoteArticle
        note={note}
        contentRef={contentRef}
        generatedLabel={generatedLabel}
        t={t}
      />
    </div>
  );
}
