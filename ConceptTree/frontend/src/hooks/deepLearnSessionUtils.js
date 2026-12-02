import { normalizeLegacyVisualMessage }
  from "../components/deep-learn/diagram/legacyMermaid";
import { EN_US_LOCALE as EN_US } from "../config/locales";

export const ASSISTANT = "assistant";
export const NOTE_SUGGESTION_TTL_MS = 5000;

export const SESSION_STATES = Object.freeze({
  INITIALIZING: "INITIALIZING",
  QUESTIONING: "QUESTIONING",
  TESTING: "TESTING",
  AWAITING_COMMAND: "AWAITING_COMMAND",
  CONFIRMING_TEST: "CONFIRMING_TEST",
  CHOOSING_AFTER_FAIL: "CHOOSING_AFTER_FAIL",
});

export const DEEP_LEARN_EVENTS = Object.freeze({
  ASSISTANT_START: "assistant_start",
  CHUNK: "chunk",
  STATE_CHANGE: "state_change",
  CONCEPT_UPDATE: "concept_update",
  QUESTIONS: "questions",
  ASSESSMENT: "assessment",
  SHOW_COMMANDS: "show_commands",
  TEST_CONFIRM_PROMPT: "test_confirm_prompt",
  FAIL_OPTIONS: "fail_options",
  NODE_COMPLETED: "node_completed",
  RESTART: "restart",
  IMAGE_MERMAID: "image_mermaid",
  VISUAL_DIAGRAM: "visual_diagram",
  ILLUSTRATION_OFFER: "illustration_offer",
  IMAGE_DALLE_PENDING: "image_dalle_pending",
  IMAGE_DALLE_DONE: "image_dalle_done",
  NOTES_SUGGESTION: "notes_suggestion",
  NOTE_GENERATING: "note_generating",
  NOTE_READY: "note_ready",
  ERROR: "error",
  DONE: "done",
});

export const DALLE_PENDING = "dalle_pending";
export const DALLE_IMAGE = "dalle_image";
export const RESTART_COMMAND = "restart";
export const DEFAULT_ERROR_MESSAGE = "未知错误";

export const EMPTY_UI_FLAGS = Object.freeze({
  showCommands: false,
  showTestConfirm: null,
  showFailOptions: null,
});

export const nextId = () => Date.now() + Math.random();

export const deriveUiFlagsForState = (state) => {
  if (state === SESSION_STATES.AWAITING_COMMAND) {
    return { ...EMPTY_UI_FLAGS, showCommands: true };
  }
  if (state === SESSION_STATES.CONFIRMING_TEST) {
    return {
      ...EMPTY_UI_FLAGS,
      showTestConfirm: {
        type: DEEP_LEARN_EVENTS.TEST_CONFIRM_PROMPT,
        message: "",
        commands: ["confirm_test", "not_ready"],
      },
    };
  }
  if (state === SESSION_STATES.CHOOSING_AFTER_FAIL) {
    return {
      ...EMPTY_UI_FLAGS,
      showFailOptions: {
        type: DEEP_LEARN_EVENTS.FAIL_OPTIONS,
        message: "",
        options: [{ command: "restart" }, { command: "not_ready" }],
      },
    };
  }
  return { ...EMPTY_UI_FLAGS };
};

export const canAcceptFreeTextState = (state) =>
  state === SESSION_STATES.QUESTIONING || state === SESSION_STATES.TESTING;

export const withOptionalLanguage = (args, language) =>
  language ? [...args, language] : args;

export const uiFlagsForPromptEvent = (event) => {
  switch (event.type) {
    case DEEP_LEARN_EVENTS.SHOW_COMMANDS:
      return { ...EMPTY_UI_FLAGS, showCommands: true };
    case DEEP_LEARN_EVENTS.TEST_CONFIRM_PROMPT:
      return { ...EMPTY_UI_FLAGS, showTestConfirm: event };
    case DEEP_LEARN_EVENTS.FAIL_OPTIONS:
      return { ...EMPTY_UI_FLAGS, showFailOptions: event };
    default:
      return EMPTY_UI_FLAGS;
  }
};

export const appendAssistantChunk = (setMessages, streamingMsgIdRef, text) => {
  const msgId = streamingMsgIdRef.current;
  if (msgId) {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, content: m.content + text } : m,
      ),
    );
    return;
  }
  const id = nextId();
  streamingMsgIdRef.current = id;
  setMessages((prev) => [
    ...prev,
    { id, role: ASSISTANT, kind: "text", content: text },
  ]);
};

export const visualMessageForEvent = (event) => {
  switch (event.type) {
    case DEEP_LEARN_EVENTS.IMAGE_MERMAID:
      return normalizeLegacyVisualMessage({
        id: nextId(),
        role: ASSISTANT,
        kind: "mermaid",
        content: event.code,
      });
    case DEEP_LEARN_EVENTS.VISUAL_DIAGRAM:
      return {
        id: event.id || nextId(),
        role: ASSISTANT,
        kind: "diagram",
        content: event.spec,
        reason: event.reason,
      };
    case DEEP_LEARN_EVENTS.ILLUSTRATION_OFFER:
      return {
        id: event.id || nextId(),
        role: ASSISTANT,
        kind: DEEP_LEARN_EVENTS.ILLUSTRATION_OFFER,
        content: { caption: event.caption },
        reason: event.reason,
      };
    case DEEP_LEARN_EVENTS.IMAGE_DALLE_PENDING:
      return {
        id: event.id,
        role: ASSISTANT,
        kind: DALLE_PENDING,
        content: null,
        reason: event.reason,
      };
    default:
      return null;
  }
};

export const restoreSessionMessages = (data, language) => {
  const restored = data.recent_turns.map((turn) =>
    normalizeLegacyVisualMessage({
      id: turn.id || nextId(),
      role: turn.role,
      kind: turn.kind || "text",
      content: turn.content,
      reason: turn.reason,
      sourceOfferId: turn.source_offer_id,
    }),
  );
  const hasQuestionCard = restored.some(
    (m) => m.kind === DEEP_LEARN_EVENTS.QUESTIONS,
  );
  if (data.state !== SESSION_STATES.QUESTIONING || hasQuestionCard) {
    return restored;
  }
  const concept =
    data.what_list?.[data.current_concept_index] || data.node_name;
  const prompt =
    language === EN_US
      ? `Explain “${concept}” in your own words and give one concrete use case.`
      : `请用你自己的话解释「${concept}」，并举一个具体使用场景。`;
  return [
    ...restored,
    {
      id: nextId(),
      role: ASSISTANT,
      kind: DEEP_LEARN_EVENTS.QUESTIONS,
      content: [prompt],
    },
  ];
};

