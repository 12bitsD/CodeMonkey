import { useLanguage } from "../../contexts/LanguageContext";
import ConceptProgress from "../../components/deep-learn/ConceptProgress";
import DeepLearnChat from "../../components/deep-learn/DeepLearnChat";
import DeepLearnAssistant
  from "../../components/deep-learn/DeepLearnAssistant";
import NotesButton from "../../components/deep-learn/NotesButton";
import {
  ErrorBanner,
  InitializationPanel,
  PaneResizeHandle,
} from "./DeepLearnChrome";
import { NoteReaderPanel, SidebarNoteList } from "./DeepLearnNotes";

function ConceptsPane({ sessionState, notes, width }) {
  const { t } = useLanguage();
  return (
    <aside
      aria-label={t("deep.conceptsArea")}
      className="shrink-0 overflow-y-auto bg-[#f7f6f3]"
      style={{ width: `${width}px` }}
    >
      <ConceptProgress
        whatList={sessionState.session.whatList}
        conceptsStatus={sessionState.conceptsStatus}
        weakPoints={sessionState.weakPoints}
        pinnedImages={sessionState.pinnedImages}
        onUnpinImage={sessionState.unpinImage}
      />
      <div className="px-4 pb-4">
        <NotesButton onClick={() => notes.openNotesEditor(null, "")} />
        <SidebarNoteList
          notes={notes.nodeNotes}
          selectedNoteId={notes.selectedNoteId}
          onSelectNote={notes.setSelectedNoteId}
          onDeleteNote={notes.handleDeleteNote}
        />
      </div>
    </aside>
  );
}

function ChatPane({ sessionState, noteHref, onBack }) {
  const { session, error } = sessionState;
  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
      {error && <ErrorBanner message={error} />}
      {sessionState.isInitializing && sessionState.messages.length === 0 ? (
        <InitializationPanel nodeName={session.nodeName} />
      ) : (
        <DeepLearnChat
          messages={sessionState.messages}
          isStreaming={sessionState.isStreaming}
          isGeneratingNote={sessionState.isGeneratingNote}
          canSendMessage={sessionState.canSendMessage}
          uiFlags={sessionState.uiFlags}
          onSendMessage={sessionState.sendMessage}
          onSendCommand={sessionState.sendCommand}
          onPinImage={sessionState.pinImage}
          onGenerateIllustration={sessionState.generateIllustration}
          noteHref={noteHref}
          onBack={onBack}
        />
      )}
    </main>
  );
}

function SideWorkspace({ sessionState, notes, width }) {
  const { t } = useLanguage();
  const { selectedNote } = notes;
  const { session } = sessionState;
  return (
    <div
      aria-label={t("deep.sidebarContainer")}
      className="shrink-0"
      style={{ width: `${width}px` }}
    >
      {selectedNote ? (
        <NoteReaderPanel
          note={selectedNote}
          onEdit={() => notes.openNotesEditor(selectedNote.id, "")}
          onDelete={() => notes.handleDeleteNote(selectedNote.id)}
          onClose={() => notes.setSelectedNoteId(null)}
        />
      ) : (
        <DeepLearnAssistant
          nodeName={session.nodeName}
          nodeWhy={session.nodeWhy}
          onSaveSummary={notes.handleSaveAssistantSummary}
        />
      )}
    </div>
  );
}

export function DeepLearnWorkspace({
  layout,
  sessionState,
  notes,
  noteHref,
  onBack,
}) {
  const { t } = useLanguage();
  const { layoutRef, paneWidths, startResize, resetPaneWidths } = layout;
  return (
    <div
      ref={layoutRef}
      className="mx-2 mb-2 mt-2 flex flex-1 overflow-hidden rounded-lg border border-black/[0.1] bg-white"
    >
      <ConceptsPane
        sessionState={sessionState}
        notes={notes}
        width={paneWidths.left}
      />
      <PaneResizeHandle
        label={t("deep.resizeConcepts")}
        hint={t("deep.resizeHint")}
        onMouseDown={(event) => startResize("left", event)}
        onDoubleClick={resetPaneWidths}
      />
      <ChatPane
        sessionState={sessionState}
        noteHref={noteHref}
        onBack={onBack}
      />
      <PaneResizeHandle
        label={t("deep.resizeAssistant")}
        hint={t("deep.resizeHint")}
        onMouseDown={(event) => startResize("right", event)}
        onDoubleClick={resetPaneWidths}
      />
      <SideWorkspace
        sessionState={sessionState}
        notes={notes}
        width={paneWidths.right}
      />
    </div>
  );
}
