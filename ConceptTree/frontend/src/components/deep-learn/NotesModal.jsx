import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Plus, Save, Trash2, X } from "lucide-react";
import MarkdownContent from "../common/MarkdownContent";
import { useNoteContext } from "../../contexts/NoteContext";
import { useLanguage } from "../../contexts/LanguageContext";

function noteBelongsToNode(note, planId, nodeId) {
  if (!note || note.planId !== planId || !nodeId) {
    return false;
  }
  const candidates = new Set([nodeId, `${planId}_${nodeId}`]);
  if (String(nodeId).startsWith(`${planId}_`)) {
    candidates.add(String(nodeId).slice(planId.length + 1));
  }
  return candidates.has(note.nodeId);
}

function getNoteTitle(note, fallback = "Untitled note") {
  const firstLine = (note?.content || "")
    .split("\n")
    .find((line) => line.trim());
  return firstLine?.replace(/^#+\s*/, "").trim() || fallback;
}

function resolveInitialSelection({
  nodeNotes,
  selectedNoteId,
  initialContent,
  editingNoteId,
  content,
  consumedInitial,
}) {
  if (selectedNoteId) {
    const selected = nodeNotes.find((note) => note.id === selectedNoteId);
    if (selected) {
      return { noteId: selected.id, content: selected.content || "" };
    }
  }
  if (initialContent.trim() && !consumedInitial) {
    return { noteId: null, content: initialContent, consumeInitial: true };
  }
  if (editingNoteId || content.trim() || !nodeNotes[0]) {
    return null;
  }
  return {
    noteId: nodeNotes[0].id,
    content: nodeNotes[0].content || "",
  };
}

export default function NotesModal({
  open,
  onClose,
  planId,
  nodeId,
  initialContent = "",
  selectedNoteId = null,
}) {
  if (!open) {
    return null;
  }

  return (
    <OpenNotesModal
      onClose={onClose}
      planId={planId}
      nodeId={nodeId}
      initialContent={initialContent}
      selectedNoteId={selectedNoteId}
    />
  );
}

function NoteListSidebar({
  nodeNotes,
  editingNoteId,
  isCreating,
  onNew,
  onSelect,
  t,
}) {
  return (
    <aside
      className={
        "flex w-72 shrink-0 flex-col border-r border-zinc-100 bg-zinc-50/70"
      }
    >
      <div className="border-b border-zinc-100 p-3">
        <button
          type="button"
          onClick={onNew}
          className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
            isCreating
              ? "border-black/[0.14] bg-black/[0.05] text-zinc-900"
              : "border-zinc-200 bg-white text-zinc-700 " +
                "hover:border-black/[0.16] hover:text-zinc-900"
          }`}
        >
          <Plus size={15} />
          {t("deep.note.new")}
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {nodeNotes.length === 0 && (
          <div
            className={
              "rounded-xl border border-dashed border-zinc-200 bg-white " +
              "p-4 text-center text-xs leading-5 text-zinc-400"
            }
          >
            {t("deep.note.empty")}
          </div>
        )}
        {nodeNotes.map((note) => (
          <button
            key={note.id}
            type="button"
            onClick={() => onSelect(note)}
            className={`w-full rounded-xl border p-3 text-left transition-colors ${
              editingNoteId === note.id
                ? "border-black/[0.14] bg-white text-zinc-900 shadow-sm"
                : "border-transparent bg-white/70 text-zinc-600 " +
                  "hover:border-zinc-200 hover:bg-white"
            }`}
          >
            <div className="flex items-start gap-2">
              <FileText
                size={14}
                className="mt-0.5 shrink-0 text-amber-600"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold">
                  {getNoteTitle(note, t("deep.note.untitled"))}
                </p>
                <p
                  className={
                    "mt-1 line-clamp-2 text-[11px] leading-5 text-zinc-400"
                  }
                >
                  {(note.content || "").replace(/\s+/g, " ").slice(0, 90)}
                </p>
              </div>
            </div>
            <p className="mt-2 text-[10px] text-zinc-300">
              {note.date || note.createdAt || ""}
            </p>
          </button>
        ))}
      </div>
    </aside>
  );
}

function OpenNotesModal({
  onClose,
  planId,
  nodeId,
  initialContent = "",
  selectedNoteId = null,
}) {
  const { t } = useLanguage();
  const { allNotes, actions: noteActions } = useNoteContext();
  const nodeNotes = useMemo(
    () =>
      allNotes.filter((note) => noteBelongsToNode(note, planId, nodeId)),
    [allNotes, nodeId, planId],
  );
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [content, setContent] = useState(initialContent);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const consumedInitialContentRef = useRef(false);
  const initializedSelectionRef = useRef(false);

  const selectedNote = editingNoteId
    ? nodeNotes.find((note) => note.id === editingNoteId)
    : null;
  const isCreating = !editingNoteId;

  useEffect(() => {
    if (initializedSelectionRef.current) {
      return;
    }
    const selection = resolveInitialSelection({
      nodeNotes,
      selectedNoteId,
      initialContent,
      editingNoteId,
      content,
      consumedInitial: consumedInitialContentRef.current,
    });
    if (!selection) {
      return;
    }
    if (selection.consumeInitial) {
      consumedInitialContentRef.current = true;
    }
    initializedSelectionRef.current = true;
    setEditingNoteId(selection.noteId);
    setContent(selection.content);
  }, [content, editingNoteId, initialContent, nodeNotes, selectedNoteId]);

  const openNewNote = () => {
    setEditingNoteId(null);
    setContent("");
    setSavedToast(false);
  };

  const openExistingNote = (note) => {
    setEditingNoteId(note.id);
    setContent(note.content || "");
    setSavedToast(false);
  };

  const handleSave = async () => {
    if (!content.trim()) {
      return;
    }
    setSaving(true);
    try {
      if (editingNoteId) {
        await noteActions.updateNote(editingNoteId, content);
      } else {
        const newNote = await noteActions.addNote(planId, nodeId, content);
        if (newNote?.id) {
          setEditingNoteId(newNote.id);
        }
      }
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 1200);
    } catch (e) {
      console.error("save note failed:", e);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingNoteId) {
      return;
    }
    setSaving(true);
    try {
      await noteActions.deleteNote(editingNoteId);
      setEditingNoteId(null);
      setContent("");
      setSavedToast(false);
      initializedSelectionRef.current = true;
    } catch (e) {
      console.error("delete note failed:", e);
    } finally {
      setSaving(false);
    }
  };

  const editorTitle = isCreating
    ? t("deep.note.new")
    : getNoteTitle(selectedNote, t("deep.note.untitled"));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className={
          "flex h-[82vh] w-full max-w-5xl flex-col overflow-hidden " +
          "rounded-xl border border-black/[0.12] bg-white " +
          "shadow-[var(--shadow-float)]"
        }
        onClick={(event) => event.stopPropagation()}
      >
        <header
          className={
            "flex items-center justify-between border-b border-zinc-200 " +
            "px-4 py-3"
          }
        >
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">
              {t("deep.notes")}
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              {t("deep.note.count", { count: nodeNotes.length })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={
              "rounded-lg p-1.5 text-zinc-500 transition-colors " +
              "hover:bg-zinc-100 hover:text-zinc-900"
            }
            aria-label={t("deep.note.close")}
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex min-h-0 flex-1">
          <NoteListSidebar
            nodeNotes={nodeNotes}
            editingNoteId={editingNoteId}
            isCreating={isCreating}
            onNew={openNewNote}
            onSelect={openExistingNote}
            t={t}
          />

          <main className="flex min-w-0 flex-1 flex-col">
            <div
              className={
                "flex items-center justify-between border-b " +
                "border-zinc-100 px-4 py-3"
              }
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-zinc-900">
                  {editorTitle}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t("deep.note.editorHelp")}
                </p>
              </div>
              {savedToast && (
                <span className="text-xs text-emerald-600">
                  {t("deep.note.saved")}
                </span>
              )}
            </div>

            <div className="flex min-h-0 flex-1">
              <textarea
                className={
                  "min-w-0 flex-1 resize-none border-r border-zinc-100 p-4 " +
                  "font-mono text-sm leading-6 text-zinc-800 outline-none " +
                  "placeholder:text-zinc-300"
                }
                value={content}
                onChange={(event) => setContent(event.target.value)}
                placeholder={t("deep.note.placeholder")}
              />
              <div className="min-w-0 flex-1 overflow-y-auto bg-zinc-50 p-4">
                <MarkdownContent
                  content={content || `_${t("deep.note.preview")}_`}
                />
              </div>
            </div>

            <footer
              className={
                "flex justify-end gap-2 border-t border-zinc-200 p-4"
              }
            >
              {!isCreating && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={saving}
                  className={
                    "mr-auto flex items-center gap-1.5 rounded-lg border " +
                    "border-red-100 px-3 py-1.5 text-sm text-red-500 " +
                    "transition-colors hover:bg-red-50 disabled:opacity-40"
                  }
                >
                  <Trash2 size={14} />
                  {t("deep.note.deleteAction")}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className={
                  "rounded-lg border border-zinc-200 px-3 py-1.5 text-sm " +
                  "text-zinc-700 transition-colors hover:bg-zinc-50"
                }
              >
                {t("common.close")}
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !content.trim()}
                className={
                  "flex items-center gap-1.5 rounded-md bg-[#202020] px-4 " +
                  "py-1.5 text-sm font-medium text-white " +
                  "transition-[background-color,transform] duration-150 " +
                  "hover:bg-black active:scale-[0.98] disabled:opacity-40"
                }
              >
                <Save size={14} />
                {saving ? t("common.saving") : t("common.save")}
              </button>
            </footer>
          </main>
        </div>
      </div>
    </div>
  );
}
