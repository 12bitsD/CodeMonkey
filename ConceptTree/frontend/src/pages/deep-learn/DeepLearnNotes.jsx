import { FileText, Pencil, Trash2, X } from "lucide-react";
import MarkdownContent from "../../components/common/MarkdownContent";
import { useLanguage } from "../../contexts/LanguageContext";

const UNTITLED_NOTE_KEY = "deep.note.untitled";
const ICON_BUTTON_CLASS =
  "flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 " +
  "transition-colors";

export function getNoteTitle(note, fallback = "Untitled note") {
  const firstLine = (note?.content || "")
    .split("\n")
    .find((line) => line.trim());
  return firstLine?.replace(/^#+\s*/, "").trim() || fallback;
}

function getNoteSnippet(note) {
  return (note?.content || "")
    .replace(/^#+\s*/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function SidebarNoteCard({ note, selected, onSelect, onDelete, t }) {
  const title = getNoteTitle(note, t(UNTITLED_NOTE_KEY));
  return (
    <div
      className={`group rounded-xl border p-2 transition-colors ${
        selected
          ? "border-amber-200 bg-amber-50 text-zinc-900"
          : "border-zinc-100 bg-white text-zinc-600 hover:border-amber-200 hover:bg-amber-50/40"
      }`}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => onSelect(note.id)}
          className="min-w-0 flex-1 text-left"
        >
          <div className="flex items-start gap-2">
            <FileText
              size={14}
              className="mt-0.5 shrink-0 text-amber-600"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">{title}</p>
              <p
                className={
                  "mt-1 line-clamp-2 text-[11px] leading-5 text-zinc-400"
                }
              >
                {getNoteSnippet(note).slice(0, 72)}
              </p>
            </div>
          </div>
          <p className="mt-2 text-[10px] text-zinc-300">
            {note.date || note.createdAt || ""}
          </p>
        </button>
        <button
          type="button"
          onClick={() => onDelete(note.id)}
          aria-label={t("deep.note.deleteNamed", { name: title })}
          className={
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg " +
            "text-zinc-300 opacity-0 transition-all hover:bg-red-50 " +
            "hover:text-red-500 group-hover:opacity-100 focus:opacity-100"
          }
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}

export function SidebarNoteList({
  notes,
  selectedNoteId,
  onSelectNote,
  onDeleteNote,
}) {
  const { t } = useLanguage();
  if (!notes.length) {
    return null;
  }

  return (
    <div className="mt-3 space-y-2">
      {notes.map((note) => (
        <SidebarNoteCard
          key={note.id}
          note={note}
          selected={selectedNoteId === note.id}
          onSelect={onSelectNote}
          onDelete={onDeleteNote}
          t={t}
        />
      ))}
    </div>
  );
}

export function NoteReaderPanel({ note, onEdit, onDelete, onClose }) {
  const { t } = useLanguage();
  return (
    <aside
      aria-label={t("deep.note.reader")}
      className="flex h-full min-h-0 w-full flex-col border-l border-black/[0.07] bg-[#fbfbfa] text-zinc-900"
    >
      <header className="flex min-h-12 items-center gap-2 border-b border-zinc-100 px-4 py-3">
        <FileText size={16} className="shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-zinc-900">
            {getNoteTitle(note, t(UNTITLED_NOTE_KEY))}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-400">
            {note.date || note.createdAt || t("deep.note.label")}
          </p>
        </div>
        <button
          type="button"
          onClick={onEdit}
          aria-label={t("deep.note.edit")}
          className={
            `${ICON_BUTTON_CLASS} hover:bg-amber-50 hover:text-amber-700`
          }
        >
          <Pencil size={15} />
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={t("deep.note.delete")}
          className={`${ICON_BUTTON_CLASS} hover:bg-red-50 hover:text-red-500`}
        >
          <Trash2 size={15} />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("deep.note.close")}
          className={
            `${ICON_BUTTON_CLASS} hover:bg-zinc-100 hover:text-zinc-700`
          }
        >
          <X size={16} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto bg-[#fbfbfa] px-5 py-5">
        <div className="rounded-xl border border-zinc-100 bg-white p-5">
          <MarkdownContent content={note.content || ""} />
        </div>
      </div>
    </aside>
  );
}
