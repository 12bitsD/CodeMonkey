import { useState, useEffect, useCallback, useRef } from "react";
import { deepLearnApi } from "../services/deepLearnApi";
import { iterateSseEvents } from "../services/sseClient";
import { useIllustrationOffers } from "./useIllustrationOffers";
import { usePinnedVisuals } from "./usePinnedVisuals";
import { useSessionEventHandlers } from "./useSessionEventHandlers";
import {
  canAcceptFreeTextState,
  deriveUiFlagsForState,
  EMPTY_UI_FLAGS,
  nextId,
  RESTART_COMMAND,
  restoreSessionMessages,
  SESSION_STATES,
  withOptionalLanguage,
} from "./deepLearnSessionUtils";

const USER = "user";

export function useDeepLearnSession({ planId, nodeId, language = null }) {
  const [session, setSession] = useState(null);
  const [messages, setMessages] = useState([]);
  const [conceptsStatus, setConceptsStatus] = useState({});
  const [weakPoints, setWeakPoints] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isInitializing, setIsInitializing] = useState(false);
  const [uiFlags, setUiFlags] = useState(EMPTY_UI_FLAGS);
  const [error, setError] = useState(null);
  const [noteSuggestion, setNoteSuggestion] = useState(null);
  const [noteId, setNoteId] = useState(null);
  const [isGeneratingNote, setIsGeneratingNote] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);

  const sessionIdRef = useRef(null);
  const streamingMsgIdRef = useRef(null);
  const sessionStateRef = useRef(null);
  const handleEventRef = useRef(null);
  const restartInProgressRef = useRef(false);
  const restartSessionReceivedRef = useRef(false);
  const languageRef = useRef(language);
  const noteSuggestionTimestampRef = useRef(null);
  const { pinnedImages, pinImage, unpinImage, clearPinned } =
    usePinnedVisuals({ planId, nodeId });
  const { generateIllustration } = useIllustrationOffers({
    sessionIdRef,
    setMessages,
    setError,
  });

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  const resetLocalSession = useCallback(() => {
    sessionStateRef.current = SESSION_STATES.INITIALIZING;
    streamingMsgIdRef.current = null;
    setIsInitializing(true);
    setIsRestarting(true);
    setError(null);
    setMessages([]);
    setConceptsStatus({});
    setWeakPoints([]);
    clearPinned();
    setNoteSuggestion(null);
    setNoteId(null);
    setIsGeneratingNote(false);
    setIsCompleted(false);
    setUiFlags(EMPTY_UI_FLAGS);
  }, [clearPinned]);

  const { handleEvent } = useSessionEventHandlers({
    setters: {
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
    },
    refs: {
      sessionIdRef,
      streamingMsgIdRef,
      sessionStateRef,
      handleEventRef,
      restartInProgressRef,
      restartSessionReceivedRef,
      languageRef,
      noteSuggestionTimestampRef,
    },
    resetLocalSession,
  });

  useEffect(() => {
    handleEventRef.current = handleEvent;
  }, [handleEvent]);
  const streamFrom = useCallback(
    async (fetchPromise) => {
      setIsStreaming(true);
      setError(null);
      streamingMsgIdRef.current = null;
      try {
        const res = await fetchPromise;
        for await (const event of iterateSseEvents(res)) {
          handleEvent(event);
        }
      } catch (e) {
        setError(e.message);
      } finally {
        setIsStreaming(false);
        streamingMsgIdRef.current = null;
      }
    },
    [handleEvent],
  );

  const isBusy =
    !sessionIdRef.current || isStreaming || restartInProgressRef.current;

  const sendMessage = useCallback(
    async (text) => {
      if (isBusy) {
        return;
      }
      if (!canAcceptFreeTextState(sessionStateRef.current)) {
        setUiFlags(deriveUiFlagsForState(sessionStateRef.current));
        return;
      }
      setMessages((prev) => [
        ...prev,
        { id: nextId(), role: USER, kind: "text", content: text },
      ]);
      setUiFlags(EMPTY_UI_FLAGS);
      const args = withOptionalLanguage(
        [sessionIdRef.current, text],
        languageRef.current,
      );
      await streamFrom(deepLearnApi.sendMessage(...args));
    },
    [isBusy, streamFrom],
  );

  const sendCommand = useCallback(
    async (cmd) => {
      if (isBusy) {
        return;
      }
      const isRestart = cmd === RESTART_COMMAND;
      if (isRestart) {
        restartInProgressRef.current = true;
        restartSessionReceivedRef.current = false;
        resetLocalSession();
        setSession((prev) =>
          prev ? { ...prev, state: SESSION_STATES.INITIALIZING } : prev,
        );
      }
      setUiFlags(EMPTY_UI_FLAGS);
      const args = withOptionalLanguage(
        [sessionIdRef.current, cmd],
        languageRef.current,
      );
      await streamFrom(deepLearnApi.sendCommand(...args));
      if (isRestart && !restartSessionReceivedRef.current) {
        restartInProgressRef.current = false;
        setIsRestarting(false);
        setIsInitializing(false);
      }
    },
    [isBusy, resetLocalSession, streamFrom],
  );

  useEffect(() => {
    if (!planId || !nodeId) {
      return undefined;
    }
    let cancelled = false;

    const bootstrap = async () => {
      try {
        const res = await deepLearnApi.createSession({
          nodeId,
          planId,
          ...(languageRef.current
            ? { language: languageRef.current }
            : {}),
        });
        if (cancelled) {
          return;
        }
        const data = res.data;
        sessionIdRef.current = data.session_id;
        sessionStateRef.current = data.state;
        setSession({
          sessionId: data.session_id,
          state: data.state,
          nodeName: data.node_name,
          nodeWhy: data.node_why,
          whatList: data.what_list,
        });
        setConceptsStatus(data.concepts_status);
        setWeakPoints(data.weak_points);

        if (data.state === SESSION_STATES.INITIALIZING) {
          setIsInitializing(true);
          const args = withOptionalLanguage(
            [data.session_id],
            languageRef.current,
          );
          await streamFrom(deepLearnApi.initialize(...args));
          setIsInitializing(false);
          return;
        }
        setMessages(restoreSessionMessages(data, languageRef.current));
        setUiFlags(deriveUiFlagsForState(data.state));
      } catch (e) {
        setIsInitializing(false);
        if (!cancelled) {
          setError(e.message);
        }
      }
    };

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [language, planId, nodeId, streamFrom]);

  const dismissNoteSuggestion = useCallback(() => {
    setNoteSuggestion(null);
  }, []);

  return {
    session,
    messages,
    conceptsStatus,
    weakPoints,
    isStreaming,
    isInitializing,
    isRestarting,
    canSendMessage: canAcceptFreeTextState(session?.state),
    uiFlags,
    sendMessage,
    sendCommand,
    generateIllustration,
    error,
    pinnedImages,
    pinImage,
    unpinImage,
    noteSuggestion,
    dismissNoteSuggestion,
    noteId,
    isGeneratingNote,
    isCompleted,
  };
}
