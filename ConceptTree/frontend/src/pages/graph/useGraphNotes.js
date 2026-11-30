import { useState } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import { useNoteContext } from "../../contexts/NoteContext";
import { useToast } from "../../contexts/ToastContext";

export function useGraphNotes({ planId, selectedNodeId }) {
  const { allNotes, actions: noteActions } = useNoteContext();
  const { t } = useLanguage();
  const toast = useToast();
  const [showEditor, setShowEditor] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [content, setContent] = useState("");

  const nodeNotes = allNotes.filter(
    (note) => note.planId === planId && note.nodeId === selectedNodeId,
  );

  const closeEditor = () => {
    setShowEditor(false);
    setEditingNoteId(null);
    setContent("");
  };

  const saveNote = async () => {
    if (content.trim()) {
      try {
        if (editingNoteId) {
          await noteActions.updateNote(editingNoteId, content);
          toast.success(t("graph.toast.noteUpdated"));
        } else {
          await noteActions.addNote(planId, selectedNodeId, content);
          toast.success(t("graph.toast.noteSaved"));
        }
      } catch {
        return;
      }
    }
    closeEditor();
  };

  const openNew = () => {
    setEditingNoteId(null);
    setContent("");
    setShowEditor(true);
  };

  const openEdit = (note) => {
    setEditingNoteId(note.id);
    setContent(note.content || "");
    setShowEditor(true);
  };

  return {
    nodeNotes,
    noteActions,
    showEditor,
    editingNoteId,
    content,
    setContent,
    closeEditor,
    saveNote,
    openNew,
    openEdit,
  };
}
