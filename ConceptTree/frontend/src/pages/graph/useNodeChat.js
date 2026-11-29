import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import { useNoteContext } from "../../contexts/NoteContext";
import { useToast } from "../../contexts/ToastContext";
import { aiApi } from "../../services/api";
import {
  clampChatPanelSize,
  getDefaultChatPanelSize,
  getResizedChatPanelSize,
} from "../../utils/chatPanel";
import { saveChatSummaryToNotes } from "../../utils/noteCapture";

const EMPTY_STREAM_STATE = {
  content: "",
  sources: [],
  searchStatus: null,
};

function getViewportSize() {
  if (typeof window === "undefined") {
    return undefined;
  }
  return { width: window.innerWidth, height: window.innerHeight };
}

function useChatPanelSize() {
  const [size, setSize] = useState(() =>
    getDefaultChatPanelSize(getViewportSize()),
  );
  const [isResizing, setIsResizing] = useState(false);
  const resizeStartRef = useRef(null);

  useEffect(() => {
    const onResize = () => {
      setSize((prev) => clampChatPanelSize(prev, getViewportSize()));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!isResizing) {
      return undefined;
    }
    const onMouseMove = (event) => {
      const start = resizeStartRef.current;
      if (!start) {
        return;
      }
      setSize(
        getResizedChatPanelSize(
          start.size,
          event.clientX - start.pointerX,
          event.clientY - start.pointerY,
          getViewportSize(),
        ),
      );
    };
    const onMouseUp = () => {
      setIsResizing(false);
      resizeStartRef.current = null;
    };
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      document.body.style.userSelect = prevSelect;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [isResizing]);

  const startResize = (event) => {
    event.preventDefault();
    event.stopPropagation();
    resizeStartRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      size,
    };
    setIsResizing(true);
  };

  return { size, isResizing, startResize };
}

function isStaleRequest(registry, requestKey, request) {
  return (
    request.signal.aborted ||
    !registry.isCurrent(requestKey, request.requestId)
  );
}

function buildFailedStreamState(current, t) {
  return {
    ...current,
    content: t("graph.replyFailed"),
    searchStatus:
      current.searchStatus === "searching"
        ? "fallback"
        : current.searchStatus,
  };
}

async function executeChatStream({
  conversation,
  context,
  webSearch,
  language,
  registry,
  requestKey,
  request,
  handlers,
  streamRef,
  flushNow,
  t,
}) {
  try {
    await aiApi.chatStream(conversation, context, {
      enableWebSearch: webSearch,
      ...handlers,
      signal: request.signal,
      language,
    });
    if (isStaleRequest(registry, requestKey, request)) {
      return;
    }
    if (!streamRef.current.content) {
      streamRef.current.content = t("graph.emptyContent");
    }
    flushNow();
  } catch (err) {
    if (
      err?.name === "AbortError" ||
      !registry.isCurrent(requestKey, request.requestId)
    ) {
      return;
    }
    streamRef.current = buildFailedStreamState(streamRef.current, t);
    flushNow();
  }
}

export function useNodeChat({
  planId,
  planTitle,
  plan,
  selectedNode,
  selectedNodeId,
  nodeNotes,
  registryRef,
}) {
  const { language, t } = useLanguage();
  const { actions: noteActions } = useNoteContext();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [savingSummary, setSavingSummary] = useState(false);
  const [summarySaved, setSummarySaved] = useState(false);
  const messagesRef = useRef(null);
  const streamRef = useRef(EMPTY_STREAM_STATE);
  const rafRef = useRef(null);
  const panel = useChatPanelSize();

  useEffect(() => {
    const container = messagesRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      registryRef.current.abortAll();
    },
    [registryRef],
  );

  useEffect(() => {
    setMessages([]);
    setInput("");
    setLoading(false);
    setWebSearch(false);
    setSavingSummary(false);
    setSummarySaved(false);
  }, [selectedNodeId]);

  useEffect(() => {
    setSummarySaved(false);
  }, [messages]);

  const patchLastMessage = (patch) => {
    setMessages((prev) => {
      if (prev.length === 0) {
        return prev;
      }
      const updated = [...prev];
      updated[updated.length - 1] = {
        ...updated[updated.length - 1],
        role: "assistant",
        ...patch,
      };
      return updated;
    });
  };

  const flushNow = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    patchLastMessage({ ...streamRef.current });
  };

  const scheduleFlush = () => {
    if (rafRef.current !== null) {
      return;
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      patchLastMessage({ ...streamRef.current });
    });
  };

  const updateStream = (patch) => {
    streamRef.current = { ...streamRef.current, ...patch };
    scheduleFlush();
  };

  const createStreamHandlers = (registry, requestKey, request) => ({
    onChunk: (chunk) => {
      if (registry.isCurrent(requestKey, request.requestId)) {
        updateStream({ content: `${streamRef.current.content}${chunk}` });
      }
    },
    onSources: (sources) => {
      if (registry.isCurrent(requestKey, request.requestId)) {
        updateStream({ sources });
      }
    },
    onSearchStatus: (searchStatus) => {
      if (registry.isCurrent(requestKey, request.requestId)) {
        updateStream({ searchStatus });
      }
    },
  });

  const send = async () => {
    if (!input.trim() || loading || !selectedNode) {
      return;
    }
    const userMsg = { role: "user", content: input.trim() };
    const conversation = [...messages, userMsg];
    const searchStatus = webSearch ? "searching" : null;
    streamRef.current = { ...EMPTY_STREAM_STATE, searchStatus };
    setMessages([
      ...conversation,
      { role: "assistant", content: "", sources: [], searchStatus },
    ]);
    setInput("");
    setLoading(true);
    const registry = registryRef.current;
    const requestKey = `chat:${planId}:${selectedNode.id}:${language}`;
    const request = registry.begin(requestKey);

    try {
      await executeChatStream({
        conversation,
        context: {
          nodeName: selectedNode.name,
          why: selectedNode.why,
          planTitle: planTitle || plan?.title,
        },
        webSearch,
        language,
        registry,
        requestKey,
        request,
        handlers: createStreamHandlers(registry, requestKey, request),
        streamRef,
        flushNow,
        t,
      });
    } finally {
      if (registry.isCurrent(requestKey, request.requestId)) {
        registry.finish(requestKey, request.requestId);
        setLoading(false);
      }
    }
  };

  const saveSummary = async () => {
    if (!selectedNode || savingSummary) {
      return;
    }
    setSavingSummary(true);
    try {
      const result = await saveChatSummaryToNotes({
        messages,
        nodeName: selectedNode.name,
        existingNotes: nodeNotes,
        planId,
        nodeId: selectedNode.id,
        selectedNodeId,
        noteActions,
        toast,
      });
      if (result.saved) {
        setSummarySaved(true);
      }
    } finally {
      setSavingSummary(false);
    }
  };

  const toggleOpen = () => {
    setOpen((prev) => !prev);
    if (!open) {
      setMessages([]);
    }
  };

  return {
    open,
    messages,
    setMessages,
    input,
    setInput,
    loading,
    webSearch,
    setWebSearch,
    savingSummary,
    summarySaved,
    messagesRef,
    panel,
    send,
    saveSummary,
    toggleOpen,
  };
}
