import { createElement, useMemo, useRef, useEffect, useState } from "react";
import { List, Pin, Send } from "lucide-react";
import ChatMarkdownMessage from "../chat/ChatMarkdownMessage";
import MarkdownContent from "../common/MarkdownContent";
import CommandBar from "./CommandBar";
import DalleImage from "./DalleImage";
import TeachingDiagram from "./TeachingDiagram";
import IllustrationOffer from "./IllustrationOffer";
import { useLanguage } from "../../contexts/LanguageContext";

const DALLE_IMAGE = "dalle_image";
const DALLE_PENDING = "dalle_pending";
const OUTLINE_KIND_KEYS = {
  questions: "deep.outline.question",
  assessment: "deep.outline.feedback",
  legacy_diagram_unavailable: "deep.outline.diagram",
  [DALLE_IMAGE]: "deep.outline.image",
};
const HEADING_LINE =
  /^(#{1,4}\s+|[一二三四五六七八九十]+[、.]\s*|\d+[.、]\s*)/;

function AssessmentCard({ data, feedbackLabel }) {
  return (
    <div
      className={`rounded-xl border px-4 py-3 text-sm ${
        data.is_correct
          ? "border-green-200 bg-green-50"
          : "border-red-200 bg-red-50"
      }`}
    >
      {feedbackLabel && (
        <div className="mb-1 text-xs font-medium text-zinc-500">
          {feedbackLabel}
        </div>
      )}
      <div className="font-medium mb-1">
        <span aria-hidden="true">{data.is_correct ? "✅" : "❌"}</span>{" "}
        <span>{data.explanation}</span>
      </div>
      {data.feedback && <div className="text-zinc-600">{data.feedback}</div>}
    </div>
  );
}

function QuestionsCard({ items }) {
  const { t } = useLanguage();
  return (
    <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm shadow-sm">
      <p className="mb-3 font-medium text-zinc-500">{t("deep.answerPrompt")}</p>
      <ol className="list-decimal space-y-2 pl-5 text-zinc-700">
        {items.map((q, i) => (
          <li key={i} className="pl-1">
            <MarkdownContent content={q} className="space-y-1 leading-6" />
          </li>
        ))}
      </ol>
    </div>
  );
}

function getTextOutlineTitle(content) {
  const lines = String(content || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const heading = lines.find((line) => HEADING_LINE.test(line));
  const fallback = heading || lines[0];
  if (!fallback) {
    return null;
  }
  return fallback
    .replace(/^#{1,4}\s+/, "")
    .replace(/\*\*/g, "")
    .slice(0, 32);
}

function getOutlineTitle(msg, index, t) {
  const count = index + 1;
  if (OUTLINE_KIND_KEYS[msg.kind]) {
    return t(OUTLINE_KIND_KEYS[msg.kind], { count });
  }
  if (msg.kind === "diagram") {
    return msg.content?.title || t("deep.outline.diagram", { count });
  }
  if (msg.kind === "illustration_offer") {
    return msg.content?.caption || t("deep.outline.image", { count });
  }
  if (msg.kind !== "text") {
    return null;
  }
  return getTextOutlineTitle(msg.content);
}

function TextMessageBody({ msg, isStreaming, t }) {
  const pending = isStreaming && !msg.content;
  if (pending) {
    return (
      <div className="deep-tutor-message w-full rounded-xl border border-black/[0.08] bg-[#fbfbfa] px-4 py-3">
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-teal-500">
          {t("deep.mentor")}
        </div>
        <div className="deep-pending-lines space-y-2">
          <div className="h-3 w-3/4 animate-pulse rounded-full bg-teal-100" />
          <div className="h-3 w-full animate-pulse rounded-full bg-zinc-100" />
          <div className="h-3 w-4/5 animate-pulse rounded-full bg-zinc-100" />
        </div>
      </div>
    );
  }
  const widthClass = "w-fit min-w-[min(360px,100%)]";
  return (
    <div className="min-w-0 w-full max-w-[85%]">
      <ChatMarkdownMessage
        content={msg.content}
        isPending={pending}
        className={widthClass}
      />
    </div>
  );
}

function DiagramMessageBody({ msg, onPinImage, t }) {
  return (
    <>
      <TeachingDiagram spec={msg.content} />
      <button
        type="button"
        onClick={() =>
          onPinImage?.(
            msg.id,
            msg.content,
            msg.content?.title || t("deep.diagram"),
            "diagram",
          )
        }
        className={
          "absolute right-3 top-[58px] z-10 rounded-full bg-white/90 p-1.5 " +
          "shadow opacity-0 transition-opacity hover:bg-white " +
          "group-hover:opacity-100 focus:opacity-100"
        }
        title={t("deep.pin")}
      >
        <Pin size={14} />
      </button>
    </>
  );
}

const MESSAGE_VIEWS = {
  text: TextMessageBody,
  diagram: DiagramMessageBody,
  legacy_diagram_unavailable: ({ t }) => (
    <div
      className={
        "max-w-[85%] rounded-xl border border-zinc-200 bg-zinc-50 " +
        "px-4 py-3 text-sm text-zinc-500"
      }
    >
      {t("deep.diagram.legacyUnavailable")}
    </div>
  ),
  illustration_offer: ({ msg, onGenerateIllustration }) => (
    <IllustrationOffer
      id={msg.id}
      caption={msg.content?.caption}
      onGenerate={onGenerateIllustration}
    />
  ),
  [DALLE_PENDING]: ({ msg, onPinImage }) => (
    <DalleImage
      id={msg.id}
      url={null}
      reason={msg.reason}
      pending
      onPin={onPinImage}
    />
  ),
  [DALLE_IMAGE]: ({ msg, onPinImage }) => (
    <DalleImage
      id={msg.id}
      url={msg.content}
      reason={msg.reason}
      pending={false}
      onPin={onPinImage}
    />
  ),
  questions: ({ msg }) => <QuestionsCard items={msg.content} />,
  assessment: ({ msg, feedbackLabel }) => (
    <AssessmentCard data={msg.content} feedbackLabel={feedbackLabel} />
  ),
};

const MESSAGE_WRAPPERS = {
  text: "flex min-w-0 max-w-full justify-start",
  diagram: "group relative max-w-full",
  illustration_offer: "max-w-[85%]",
  [DALLE_PENDING]: "max-w-[85%]",
  [DALLE_IMAGE]: "max-w-[85%]",
};

function UserMessageBody({ msg, registerRef }) {
  return (
    <div ref={registerRef} className="flex min-w-0 justify-end">
      <div
        className={
          "max-w-[70%] break-words rounded-xl rounded-tr-sm bg-[#202020] " +
          "px-4 py-2.5 text-sm text-white [overflow-wrap:anywhere]"
        }
      >
        {msg.content}
      </div>
    </div>
  );
}

function ChatMessageItem({ msg, registerRef, ...viewProps }) {
  if (msg.role === "user") {
    return <UserMessageBody msg={msg} registerRef={registerRef} />;
  }
  const messageView = MESSAGE_VIEWS[msg.kind];
  if (!messageView) {
    return null;
  }
  return (
    <div ref={registerRef} className={MESSAGE_WRAPPERS[msg.kind]}>
      {createElement(messageView, { msg, ...viewProps })}
    </div>
  );
}

function composerPlaceholder({
  isStreaming,
  isGeneratingNote,
  canSendMessage,
  t,
}) {
  if (isGeneratingNote) {
    return t("deep.noteGenerating");
  }
  if (isStreaming) {
    return t("deep.input.thinking");
  }
  if (canSendMessage) {
    return t("deep.input.answer");
  }
  return t("deep.input.choose");
}

function ChatComposer({
  input,
  setInput,
  isStreaming,
  isGeneratingNote = false,
  canSendMessage,
  uiFlags,
  onSubmit,
  onSendCommand,
  t,
}) {
  const { showCommands, showTestConfirm, showFailOptions } = uiFlags;
  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    }
  };
  const placeholder = composerPlaceholder({
    isStreaming,
    isGeneratingNote,
    canSendMessage,
    t,
  });

  return (
    <div
      data-testid="deep-learn-composer"
      className={
        "min-w-0 space-y-3 border-t border-black/[0.06] bg-white/75 " +
        "px-4 py-3 backdrop-blur-xl sm:px-6"
      }
    >
      {showTestConfirm && (
        <div className="rounded-lg border border-black/[0.12] bg-[#f7f6f3] px-4 py-3 text-sm">
          <p className="mb-2 text-zinc-800">
            {showTestConfirm.message || t("deep.testConfirm")}
          </p>
          <CommandBar
            commands={showTestConfirm.commands}
            onCommand={onSendCommand}
          />
        </div>
      )}
      {showFailOptions && (
        <div className="rounded-xl border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm">
          <p className="text-yellow-800 mb-2">
            {showFailOptions.message || t("deep.failPrompt")}
          </p>
          <CommandBar
            commands={showFailOptions.options.map((o) => o.command)}
            labels={Object.fromEntries(
              showFailOptions.options.map((o) => [o.command, o.label]),
            )}
            onCommand={onSendCommand}
          />
        </div>
      )}
      {showCommands && !showTestConfirm && !showFailOptions && (
        <CommandBar
          commands={["continue", "expand", "skip", "reteach"]}
          onCommand={onSendCommand}
        />
      )}
      <div className="flex min-w-0 items-end gap-2">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isStreaming || isGeneratingNote || !canSendMessage}
          placeholder={placeholder}
          rows={2}
          className={
            "apple-input min-w-0 flex-1 resize-none rounded-xl px-3 py-2 " +
            "text-sm outline-none disabled:bg-zinc-50 disabled:text-zinc-400"
          }
        />
        <button
          onClick={onSubmit}
          disabled={
            isStreaming || isGeneratingNote || !canSendMessage || !input.trim()
          }
          className={
            "self-end rounded-lg bg-[#202020] p-2.5 text-white " +
            "transition-[background-color,transform] duration-150 " +
            "hover:bg-black active:scale-[0.96] disabled:opacity-40"
          }
          aria-label={t("deep.send")}
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export default function DeepLearnChat({
  messages,
  isStreaming,
  isGeneratingNote = false,
  progressLabel = null,
  canSendMessage = true,
  uiFlags,
  onSendMessage,
  onSendCommand,
  onPinImage,
  onGenerateIllustration,
}) {
  const { t } = useLanguage();
  const [input, setInput] = useState("");
  const [outlineOpen, setOutlineOpen] = useState(false);
  const scrollAreaRef = useRef(null);
  const messageRefs = useRef(new Map());

  useEffect(() => {
    const scrollArea = scrollAreaRef.current;
    if (!scrollArea) {
      return;
    }
    scrollArea.scrollTop = scrollArea.scrollHeight;
  }, [messages]);

  const outlineItems = useMemo(
    () =>
      messages
        .map((msg, index) => ({
          id: msg.id,
          title: getOutlineTitle(msg, index, t),
        }))
        .filter((item) => item.title)
        .slice(-10),
    [messages, t],
  );

  const scrollToMessage = (id) => {
    const scrollArea = scrollAreaRef.current;
    const element = messageRefs.current.get(id);
    if (!scrollArea || !element) {
      return;
    }
    scrollArea.scrollTo({
      top: element.offsetTop - scrollArea.offsetTop - 12,
      behavior: "smooth",
    });
    setOutlineOpen(false);
  };

  const handleSubmit = () => {
    const text = input.trim();
    if (!text || isStreaming || isGeneratingNote || !canSendMessage) {
      return;
    }
    setInput("");
    onSendMessage(text);
  };

  const hasPendingAssistant =
    isStreaming &&
    messages.some(
      (msg) =>
        msg.role === "assistant" && msg.kind === "text" && !msg.content,
    );

  return (
    <div
      data-testid="deep-learn-chat"
      className="relative flex h-full min-w-0 flex-col overflow-hidden"
    >
      {outlineItems.length > 0 && (
        <div className="absolute right-4 top-4 z-20">
          <button
            type="button"
            aria-label={t("deep.outline.open")}
            onClick={() => setOutlineOpen((open) => !open)}
            className={
              "flex h-9 w-9 items-center justify-center rounded-full " +
              "border border-zinc-200 bg-white/95 text-zinc-500 shadow-sm " +
              "transition-colors hover:bg-zinc-50 hover:text-zinc-900"
            }
          >
            <List size={17} />
          </button>
          {outlineOpen && (
            <div
              className={
                "mt-2 w-64 rounded-2xl border border-zinc-800/10 " +
                "bg-zinc-950/95 p-3 text-sm text-zinc-300 shadow-2xl"
              }
            >
              {outlineItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToMessage(item.id)}
                  className={
                    "block w-full truncate rounded-lg px-3 py-2 text-left " +
                    "transition-colors hover:bg-white/10 hover:text-white"
                  }
                >
                  {item.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {progressLabel && (
        <div className="px-4 pt-3 text-xs font-medium text-zinc-500 sm:px-6">
          {progressLabel}
        </div>
      )}
      {isGeneratingNote && (
        <div
          role="status"
          className="mx-4 mt-3 rounded-xl border border-teal-100 bg-teal-50/60 px-4 py-3 sm:mx-6"
        >
          <p className="text-sm font-medium text-teal-800">
            {t("deep.noteGenerating")}
          </p>
          <p className="mt-1 text-xs text-teal-700">
            {t("deep.noteGeneratingHelp")}
          </p>
        </div>
      )}
      <div
        ref={scrollAreaRef}
        data-testid="deep-learn-scroll-area"
        className={
          "min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden " +
          "overflow-y-auto px-4 py-4 sm:px-6"
        }
      >
        {messages.map((msg, index) => {
          const feedbackCount = messages
            .slice(0, index + 1)
            .filter((item) => item.kind === "assessment").length;
          return (
            <div key={msg.id} className="contents">
              <ChatMessageItem
                msg={msg}
                isStreaming={isStreaming}
                feedbackLabel={
                  msg.kind === "assessment"
                    ? t("deep.outline.feedback", {
                        count: msg.content?.sequence || feedbackCount,
                      })
                    : null
                }
                registerRef={(el) => {
                  if (el) {
                    messageRefs.current.set(msg.id, el);
                  }
                }}
                onPinImage={onPinImage}
                onGenerateIllustration={onGenerateIllustration}
                t={t}
              />
            </div>
          );
        })}
        {isStreaming && !hasPendingAssistant && !isGeneratingNote && (
          <div className="flex justify-start">
            <div
              className={
                "w-full max-w-[85%] rounded-xl rounded-bl-sm border " +
                "border-black/[0.1] bg-[#fbfbfa] px-4 py-3"
              }
            >
              <div
                className={
                  "mb-2 flex items-center gap-2 text-[10px] font-semibold " +
                  "uppercase tracking-[0.22em] text-teal-500"
                }
              >
                <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                {t("deep.aiReply")}
              </div>
              <div className="space-y-2">
                <div
                  className={
                    "h-3 w-3/4 animate-pulse rounded-full bg-teal-100"
                  }
                />
                <div
                  className={
                    "h-3 w-full animate-pulse rounded-full bg-zinc-100"
                  }
                />
                <div
                  className={
                    "h-3 w-4/5 animate-pulse rounded-full bg-zinc-100"
                  }
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <ChatComposer
        input={input}
        setInput={setInput}
        isStreaming={isStreaming}
        isGeneratingNote={isGeneratingNote}
        canSendMessage={canSendMessage}
        uiFlags={uiFlags}
        onSubmit={handleSubmit}
        onSendCommand={onSendCommand}
        t={t}
      />
    </div>
  );
}
