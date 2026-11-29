import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useDeepLearnSession } from "../hooks/useDeepLearnSession";
import { useLanguage } from "../contexts/LanguageContext";
import NotesModal from "../components/deep-learn/NotesModal";
import NotesSuggestionToast
  from "../components/deep-learn/NotesSuggestionToast";
import {
  ErrorBanner,
  FullScreenLoader,
  Header,
  RestartConfirmDialog,
} from "./deep-learn/DeepLearnChrome";
import { DeepLearnWorkspace } from "./deep-learn/DeepLearnWorkspace";
import { useNodeNotes } from "./deep-learn/useNodeNotes";
import { useResizablePanes } from "./deep-learn/useResizablePanes";

const PAGE_SHELL_CLASS =
  "flex h-screen flex-col overflow-hidden bg-[var(--color-canvas)]";

function SessionLoadingScreen({ error, onBack }) {
  const { t } = useLanguage();
  return (
    <div className={PAGE_SHELL_CLASS}>
      <Header
        nodeName={null}
        onBack={onBack}
        onRestart={null}
        noteHref={null}
        isGeneratingNote={false}
      />
      {error && <ErrorBanner message={error} />}
      <FullScreenLoader text={t(error ? "deep.failed" : "deep.preparing")} />
    </div>
  );
}

export default function DeepLearnPage() {
  const { planId, nodeId } = useParams();
  const navigate = useNavigate();
  const { language } = useLanguage();
  const [restartConfirmOpen, setRestartConfirmOpen] = useState(false);
  const sessionState = useDeepLearnSession({ planId, nodeId, language });
  const { session, error, noteId, isCompleted, sendCommand } = sessionState;
  const layout = useResizablePanes();
  const notes = useNodeNotes({ planId, nodeId, session });

  const noteHref = noteId
    ? `/deep-learn/${planId}/${nodeId}/note/${noteId}`
    : null;
  const goBack = useCallback(
    () => navigate(`/graph/${planId}`),
    [navigate, planId],
  );
  const busy =
    sessionState.isRestarting ||
    sessionState.isInitializing ||
    sessionState.isStreaming;

  const handleConfirmRestart = useCallback(() => {
    setRestartConfirmOpen(false);
    sendCommand("restart");
  }, [sendCommand]);

  useEffect(() => {
    if (isCompleted) {
      navigate(noteHref || `/graph/${planId}`, { replace: true });
    }
  }, [isCompleted, navigate, noteHref, planId]);

  if (!session) {
    return <SessionLoadingScreen error={error} onBack={goBack} />;
  }

  return (
    <div className={`relative ${PAGE_SHELL_CLASS}`}>
      <Header
        nodeName={session.nodeName}
        onBack={goBack}
        onRestart={busy ? null : () => setRestartConfirmOpen(true)}
        noteHref={noteHref}
        isGeneratingNote={sessionState.isGeneratingNote}
      />
      <RestartConfirmDialog
        open={restartConfirmOpen}
        onCancel={() => setRestartConfirmOpen(false)}
        onConfirm={handleConfirmRestart}
      />
      <DeepLearnWorkspace
        layout={layout}
        sessionState={sessionState}
        notes={notes}
        noteHref={noteHref}
        onBack={goBack}
      />
      <NotesModal
        open={notes.notesOpen}
        onClose={() => notes.setNotesOpen(false)}
        planId={planId}
        nodeId={nodeId}
        initialContent={notes.notesInitial}
        selectedNoteId={notes.notesEditingId}
      />
      <NotesSuggestionToast
        suggestion={sessionState.noteSuggestion}
        onAdd={(snippet) => {
          notes.openNotesEditor(null, snippet);
          sessionState.dismissNoteSuggestion();
        }}
        onDismiss={sessionState.dismissNoteSuggestion}
      />
    </div>
  );
}
