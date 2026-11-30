import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Globe2,
  ExternalLink,
  Plus,
  RefreshCcw,
  Sparkles,
} from "lucide-react";
import AssistantChatPane from "./AssistantChatPane";
import { aiApi } from "../../services/api";
import { useLanguage } from "../../contexts/LanguageContext";

const MAX_MARKDOWN_FILE_SIZE = 256 * 1024;
const ASSISTANT = "assistant";

function normalizeUrl(value) {
  const text = value.trim();
  if (!text) {
    return "";
  }
  if (/^(https?:|http:|about:|data:)/i.test(text)) {
    return text;
  }
  if (/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?/i.test(text)) {
    return `http://${text}`;
  }
  return `https://${text}`;
}

function isMarkdownFile(file) {
  return Boolean(file?.name && /\.md$/i.test(file.name));
}

function buildAttachedMarkdownPrompt(text, files, t) {
  if (!files.length) {
    return text;
  }

  const fileBlocks = files
    .map(
      (file) =>
        `### ${file.name}\n\n\`\`\`markdown\n${file.content}\n\`\`\``,
    )
    .join("\n\n");

  const requestText = text || t("assistant.prompt.fallback");
  return (
    `${t("assistant.prompt.files")}\n\n${fileBlocks}\n\n` +
    `${t("assistant.prompt.request")}\n${requestText}`
  );
}

function BrowserPane({ t }) {
  const [browserInput, setBrowserInput] = useState("");
  const [browserUrl, setBrowserUrl] = useState("");
  const [browserKey, setBrowserKey] = useState(0);

  const openBrowser = (event) => {
    event?.preventDefault();
    const nextUrl = normalizeUrl(browserInput);
    if (!nextUrl) {
      return;
    }
    setBrowserUrl(nextUrl);
  };

  return (
    <>
      <div
        className={
          "flex h-12 items-center gap-2 border-b border-zinc-100 px-3"
        }
      >
        <button
          type="button"
          disabled
          aria-label={t("assistant.browser.back")}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-300"
        >
          <ArrowLeft size={14} />
        </button>
        <button
          type="button"
          disabled
          aria-label={t("assistant.browser.forward")}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-300"
        >
          <ArrowRight size={14} />
        </button>
        <button
          type="button"
          onClick={() => setBrowserKey((key) => key + 1)}
          disabled={!browserUrl}
          aria-label={t("assistant.browser.refresh")}
          className={
            "flex h-7 w-7 items-center justify-center rounded-lg " +
            "text-zinc-400 transition-colors hover:bg-zinc-100 " +
            "hover:text-zinc-900 disabled:text-zinc-200"
          }
        >
          <RefreshCcw size={13} />
        </button>
        <form onSubmit={openBrowser} className="min-w-0 flex-1">
          <input
            value={browserInput}
            onChange={(event) => setBrowserInput(event.target.value)}
            placeholder={t("assistant.browser.placeholder")}
            aria-label={t("assistant.browser.address")}
            className={
              "h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 " +
              "text-xs text-zinc-700 outline-none transition-colors " +
              "placeholder:text-zinc-400 focus:border-teal-400 focus:bg-white"
            }
          />
        </form>
        <button
          type="button"
          onClick={openBrowser}
          disabled={!browserInput.trim()}
          className={
            "h-8 rounded-lg bg-zinc-900 px-3 text-xs font-semibold " +
            "text-white transition-colors hover:bg-zinc-700 " +
            "disabled:bg-zinc-100 disabled:text-zinc-300"
          }
        >
          {t("assistant.browser.open")}
        </button>
      </div>

      {browserUrl && (
        <div
          className={
            "flex items-center gap-2 border-b border-zinc-100 bg-amber-50 " +
            "px-3 py-2 text-[11px] leading-5 text-amber-800"
          }
        >
          <span className="min-w-0 flex-1">
            {t("assistant.browser.embedWarning")}
          </span>
          <a
            href={browserUrl}
            target="_blank"
            rel="noreferrer"
            className={
              "inline-flex shrink-0 items-center gap-1 rounded-md bg-white " +
              "px-2 py-1 font-semibold text-amber-900 shadow-sm " +
              "ring-1 ring-amber-200 transition-colors hover:bg-amber-100"
            }
          >
            <ExternalLink size={12} />
            {t("assistant.browser.newWindow")}
          </a>
        </div>
      )}

      <div className="min-h-0 flex-1 bg-zinc-50">
        {browserUrl ? (
          <iframe
            key={browserKey}
            src={browserUrl}
            title={t("assistant.browser.title")}
            className="h-full w-full border-0 bg-white"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="flex h-full items-center justify-center px-8 text-center text-xs text-zinc-400">
            <div>
              <Globe2 size={28} className="mx-auto mb-3 opacity-40" />
              <p>{t("assistant.browser.empty")}</p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export default function DeepLearnAssistant({
  nodeName,
  nodeWhy,
  onSaveSummary,
}) {
  const { language, t } = useLanguage();
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState([]);
  const [fileError, setFileError] = useState("");
  const [activeTool, setActiveTool] = useState("chat");
  const [summaryState, setSummaryState] = useState("idle");
  const fileInputRef = useRef(null);
  const chatScrollRef = useRef(null);
  const streamRef = useRef({ content: "" });

  const scrollToBottom = () => {
    const el = chatScrollRef.current;
    if (!el) {
      return;
    }
    el.scrollTop = el.scrollHeight;
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading]);

  const flushAssistant = (patch = {}) => {
    setMessages((prev) =>
      prev.map((msg, index) =>
        index === prev.length - 1 && msg.role === ASSISTANT
          ? { ...msg, content: streamRef.current.content, ...patch }
          : msg,
      ),
    );
  };

  const send = async () => {
    const text = input.trim();
    if ((!text && attachedFiles.length === 0) || loading) {
      return;
    }

    const filesForMessage = attachedFiles;
    const userMsg = {
      role: "user",
      content: buildAttachedMarkdownPrompt(text, filesForMessage, t),
      displayContent: text || t("assistant.addedFiles"),
      attachments: filesForMessage.map(({ name, size }) => ({ name, size })),
    };
    streamRef.current = { content: "" };
    setMessages([...messages, userMsg, { role: ASSISTANT, content: "" }]);
    setInput("");
    setAttachedFiles([]);
    setFileError("");
    setLoading(true);
    setSummaryState("idle");

    try {
      await aiApi.chatStream(
        [...messages, userMsg],
        { nodeName, why: nodeWhy },
        {
          language,
          onChunk: (chunk) => {
            streamRef.current.content += chunk;
            flushAssistant();
          },
        },
      );
      if (!streamRef.current.content) {
        streamRef.current.content = t("assistant.emptyResponse");
        flushAssistant();
      }
    } catch {
      streamRef.current.content = t("assistant.failed");
      flushAssistant({ failed: true });
    } finally {
      setLoading(false);
    }
  };

  const openFilePicker = () => {
    if (loading) {
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    setFileError("");

    if (!files.length) {
      return;
    }

    if (files.some((file) => !isMarkdownFile(file))) {
      setFileError(t("assistant.fileType"));
      return;
    }

    if (files.some((file) => file.size > MAX_MARKDOWN_FILE_SIZE)) {
      const sizeKb = Math.round(MAX_MARKDOWN_FILE_SIZE / 1024);
      setFileError(t("assistant.fileSize", { size: `${sizeKb} KB` }));
      return;
    }

    try {
      const nextFiles = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          size: file.size,
          content: await file.text(),
        })),
      );
      setAttachedFiles((prev) => [...prev, ...nextFiles]);
      setActiveTool("chat");
    } catch {
      setFileError(t("assistant.fileRead"));
    }
  };

  const removeAttachedFile = (indexToRemove) => {
    setAttachedFiles((prev) =>
      prev.filter((_, index) => index !== indexToRemove),
    );
  };

  const canSaveSummary =
    !loading &&
    messages.some(
      (message) =>
        message.role === ASSISTANT &&
        !message.failed &&
        String(message.content || "").trim(),
    );

  const saveSummary = async () => {
    if (!onSaveSummary || !canSaveSummary || summaryState === "saving") {
      return;
    }
    setSummaryState("saving");
    try {
      const result = await onSaveSummary(messages);
      setSummaryState(result?.saved ? "saved" : "idle");
    } catch {
      setSummaryState("idle");
    }
  };

  const clearMessages = () => {
    setMessages([]);
    setSummaryState("idle");
  };

  const toolButtonClass = (tool) =>
    "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs " +
    `font-semibold transition-colors ${
      activeTool === tool
        ? "bg-white text-zinc-900 shadow-sm"
        : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
    }`;

  return (
    <aside
      aria-label={t("deep.sidebar")}
      className={
        "flex h-full min-h-0 w-full flex-col border-l border-black/[0.07] " +
        "bg-white/70 text-zinc-900 backdrop-blur-xl"
      }
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,text/markdown"
        multiple
        className="hidden"
        aria-label={t("assistant.addMarkdown")}
        onChange={handleFileChange}
      />
      <div
        className={
          "flex h-11 items-center gap-2 border-b border-zinc-100 px-3"
        }
      >
        <button
          type="button"
          onClick={() => setActiveTool("chat")}
          className={toolButtonClass("chat")}
        >
          <Sparkles size={13} />
          {t("assistant.chat")}
        </button>
        <button
          type="button"
          onClick={() => setActiveTool("browser")}
          className={toolButtonClass("browser")}
        >
          <Globe2 size={13} />
          {t("assistant.browser")}
        </button>
        <button
          type="button"
          onClick={openFilePicker}
          aria-label={t("assistant.addMarkdown")}
          title={t("assistant.addMarkdown")}
          className={
            "ml-auto flex h-7 w-7 items-center justify-center rounded-lg " +
            "text-zinc-400 transition-colors hover:bg-zinc-100 " +
            "hover:text-zinc-900"
          }
        >
          <Plus size={15} />
        </button>
      </div>

      {activeTool !== "chat" ? (
        <BrowserPane t={t} />
      ) : (
        <AssistantChatPane
          nodeName={nodeName}
          messages={messages}
          loading={loading}
          input={input}
          setInput={setInput}
          attachedFiles={attachedFiles}
          fileError={fileError}
          summaryState={summaryState}
          canSaveSummary={canSaveSummary}
          showSaveSummary={Boolean(onSaveSummary)}
          onSend={send}
          onOpenFilePicker={openFilePicker}
          onRemoveFile={removeAttachedFile}
          onSaveSummary={saveSummary}
          onClearMessages={clearMessages}
          chatScrollRef={chatScrollRef}
          onScrollToBottom={scrollToBottom}
          t={t}
        />
      )}
    </aside>
  );
}
