import { useCallback, useEffect, useMemo, useState } from "react";
import { useNoteContext } from "../../contexts/NoteContext";
import { useToast } from "../../contexts/ToastContext";
import { saveChatSummaryToNotes } from "../../utils/noteCapture";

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

export function useNodeNotes({ planId, nodeId, session }) {
  const { allNotes, actions: noteActions } = useNoteContext();
  const toast = useToast();
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesInitial, setNotesInitial] = useState("");
  const [notesEditingId, setNotesEditingId] = useState(null);
  const [selectedNoteId, setSelectedNoteId] = useState(null);

  const nodeNotes = useMemo(
    () => allNotes.filter((note) => noteBelongsToNode(note, planId, nodeId)),
    [allNotes, nodeId, planId],
  );
  const selectedNote = useMemo(
    () => nodeNotes.find((note) => note.id === selectedNoteId) || null,
    [nodeNotes, selectedNoteId],
  );

  const openNotesEditor = useCallback((editingId = null, initial = "") => {
    setNotesEditingId(editingId);
    setNotesInitial(initial);
    setNotesOpen(true);
  }, []);

  const handleDeleteNote = useCallback(
    async (targetNoteId) => {
      try {
        await noteActions.deleteNote(targetNoteId);
        if (selectedNoteId === targetNoteId) {
          setSelectedNoteId(null);
        }
        if (notesEditingId === targetNoteId) {
          setNotesEditingId(null);
        }
      } catch (error) {
        console.error("delete note failed:", error);
      }
    },
    [noteActions, notesEditingId, selectedNoteId],
  );

  const handleSaveAssistantSummary = useCallback(
    (assistantMessages) =>
      saveChatSummaryToNotes({
        messages: assistantMessages,
        nodeName: session?.nodeName,
        existingNotes: nodeNotes,
        planId,
        nodeId,
        selectedNodeId: nodeId,
        noteActions,
        toast,
      }),
    [nodeId, nodeNotes, noteActions, planId, session?.nodeName, toast],
  );

  useEffect(() => {
    if (selectedNoteId && !selectedNote) {
      setSelectedNoteId(null);
    }
  }, [selectedNote, selectedNoteId]);

  return {
    nodeNotes,
    selectedNote,
    selectedNoteId,
    setSelectedNoteId,
    notesOpen,
    setNotesOpen,
    notesInitial,
    notesEditingId,
    openNotesEditor,
    handleDeleteNote,
    handleSaveAssistantSummary,
  };
}
