import { useCallback } from "react";
import { deepLearnApi } from "../services/deepLearnApi";
import { iterateSseEvents } from "../services/sseClient";
import {
  appendAssistantChunk,
  ASSISTANT,
  DALLE_IMAGE,
  DALLE_PENDING,
  DEEP_LEARN_EVENTS,
  DEFAULT_ERROR_MESSAGE,
  EMPTY_UI_FLAGS,
  nextId,
  NOTE_SUGGESTION_TTL_MS,
  SESSION_STATES,
  uiFlagsForPromptEvent,
  visualMessageForEvent,
  withOptionalLanguage,
} from "./deepLearnSessionUtils";

export function useSessionEventHandlers({
  setters,
  refs,
  resetLocalSession,
}) {
  const {
    setSession,
    setMessages,
    setConceptsStatus,
    setUiFlags,
    setError,
    setIsCompleted,
    setIsStreaming,
    setIsInitializing,
    setIsRestarting,
    setIsGeneratingNote,
    setNoteId,
    setNoteSuggestion,
  } = setters;
  const {
    sessionIdRef,
    streamingMsgIdRef,
    sessionStateRef,
    handleEventRef,
    restartInProgressRef,
    restartSessionReceivedRef,
    languageRef,
    noteSuggestionTimestampRef,
  } = refs;

const handleRestartEvent = useCallback(
  (event) => {
    restartSessionReceivedRef.current = true;
    sessionIdRef.current = event.new_session_id;
    resetLocalSession();
    setSession((prev) =>
      prev
        ? {
            ...prev,
            sessionId: event.new_session_id,
            state: SESSION_STATES.INITIALIZING,
          }
        : prev,
    );
    const args = withOptionalLanguage(
      [event.new_session_id],
      languageRef.current,
    );
    deepLearnApi
      .initialize(...args)
      .then(async (res) => {
        for await (const next of iterateSseEvents(res)) {
          handleEventRef.current?.(next);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => {
        setIsInitializing(false);
        setIsRestarting(false);
        setIsStreaming(false);
        restartInProgressRef.current = false;
        streamingMsgIdRef.current = null;
      });
  },
  [
    resetLocalSession,
    sessionIdRef,
    handleEventRef,
    languageRef,
    restartInProgressRef,
    restartSessionReceivedRef,
    streamingMsgIdRef,
    setError,
    setIsInitializing,
    setIsRestarting,
    setIsStreaming,
    setSession,
  ],
);

const applyCardMessageEvent = useCallback((event) => {
  const cardBuilders = {
    [DEEP_LEARN_EVENTS.QUESTIONS]: () => ({
      kind: DEEP_LEARN_EVENTS.QUESTIONS,
      content: event.items,
    }),
    [DEEP_LEARN_EVENTS.ASSESSMENT]: () => ({
      kind: "assessment",
      content: event,
    }),
  };
  const build = cardBuilders[event.type];
  if (!build) {
    return false;
  }
  if (event.type === DEEP_LEARN_EVENTS.QUESTIONS) {
    setUiFlags(EMPTY_UI_FLAGS);
  }
  setMessages((prev) => [
    ...prev,
    { id: nextId(), role: ASSISTANT, ...build() },
  ]);
  return true;
}, [setMessages, setUiFlags]);

const handleNoteLifecycleEvent = useCallback((event) => {
  switch (event.type) {
    case DEEP_LEARN_EVENTS.NOTES_SUGGESTION: {
      const ts = Date.now();
      noteSuggestionTimestampRef.current = ts;
      setNoteSuggestion({ snippet: event.snippet, timestamp: ts });
      setTimeout(() => {
        setNoteSuggestion((curr) =>
          curr?.timestamp === ts ? null : curr,
        );
      }, NOTE_SUGGESTION_TTL_MS);
      return true;
    }
    case DEEP_LEARN_EVENTS.NOTE_GENERATING:
      setIsGeneratingNote(true);
      return true;
    case DEEP_LEARN_EVENTS.NOTE_READY:
      setIsGeneratingNote(false);
      setNoteId(event.note_id);
      return true;
    default:
      return false;
  }
}, [
  noteSuggestionTimestampRef,
  setIsGeneratingNote,
  setNoteId,
  setNoteSuggestion,
]);

const handleEvent = useCallback(
  (event) => {
    const visualMessage = visualMessageForEvent(event);
    if (visualMessage) {
      setMessages((prev) => [...prev, visualMessage]);
      return;
    }
    if (applyCardMessageEvent(event) || handleNoteLifecycleEvent(event)) {
      return;
    }
    switch (event.type) {
      case DEEP_LEARN_EVENTS.ASSISTANT_START:
        if (!streamingMsgIdRef.current) {
          appendAssistantChunk(setMessages, streamingMsgIdRef, "");
        }
        break;
      case DEEP_LEARN_EVENTS.CHUNK:
        appendAssistantChunk(setMessages, streamingMsgIdRef, event.text);
        break;
      case DEEP_LEARN_EVENTS.STATE_CHANGE:
        sessionStateRef.current = event.to;
        setSession((prev) =>
          prev ? { ...prev, state: event.to } : prev,
        );
        break;
      case DEEP_LEARN_EVENTS.CONCEPT_UPDATE:
        setConceptsStatus((prev) => ({
          ...prev,
          [String(event.index)]: event.status,
        }));
        break;
      case DEEP_LEARN_EVENTS.SHOW_COMMANDS:
      case DEEP_LEARN_EVENTS.TEST_CONFIRM_PROMPT:
      case DEEP_LEARN_EVENTS.FAIL_OPTIONS:
        setUiFlags(uiFlagsForPromptEvent(event));
        break;
      case DEEP_LEARN_EVENTS.NODE_COMPLETED:
        setUiFlags(EMPTY_UI_FLAGS);
        setIsCompleted(true);
        break;
      case DEEP_LEARN_EVENTS.RESTART:
        handleRestartEvent(event);
        break;
      case DEEP_LEARN_EVENTS.IMAGE_DALLE_DONE:
        setMessages((prev) =>
          prev.map((m) =>
            (m.kind === DALLE_PENDING || m.kind === DALLE_IMAGE) &&
            m.id === event.id
              ? { ...m, kind: DALLE_IMAGE, content: event.url }
              : m,
          ),
        );
        break;
      case DEEP_LEARN_EVENTS.ERROR:
        setError(event.error?.message || DEFAULT_ERROR_MESSAGE);
        break;
      case DEEP_LEARN_EVENTS.DONE:
        setIsStreaming(false);
        streamingMsgIdRef.current = null;
        break;
      default:
        break;
    }
  },
  [
    applyCardMessageEvent,
    handleNoteLifecycleEvent,
    handleRestartEvent,
    sessionStateRef,
    streamingMsgIdRef,
    setConceptsStatus,
    setError,
    setIsCompleted,
    setIsStreaming,
    setMessages,
    setSession,
    setUiFlags,
  ],
);

  return { handleEvent };
}
