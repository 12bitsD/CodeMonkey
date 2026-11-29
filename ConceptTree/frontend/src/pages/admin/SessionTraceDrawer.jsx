import { useState } from "react";
import { AlertTriangle, GitCommit } from "lucide-react";

import { adminApi } from "../../services/adminApi";
import {
  Drawer,
  EmptyState,
  ErrorBlock,
  LoadMoreButton,
  LoadingBlock,
  Panel,
  StatusBadge,
} from "./AdminUi";
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  statusTone,
} from "./adminFormat";

const TraceEventMeta = ({ event }) => {
  const tokens = (event.inputTokens || 0) + (event.outputTokens || 0);
  return (
    <div
      className={
        "mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-[#716b63]"
      }
    >
      <span>耗时 {formatDuration(event.durationMs)}</span>
      {event.provider ? (
        <span>
          {event.provider} / {event.model || "—"}
        </span>
      ) : null}
      {tokens ? <span>Tokens {formatNumber(tokens)}</span> : null}
      {event.retryCount ? <span>重试 {event.retryCount}</span> : null}
      {event.errorCode ? (
        <span className="text-rose-700">{event.errorCode}</span>
      ) : null}
    </div>
  );
};

const TraceEventItem = ({ event, isLast }) => {
  const isError = event.status === "error";
  const iconTone = isError
    ? "bg-rose-100 text-rose-700"
    : "bg-[#fff0d6] text-[#b96515]";
  return (
    <li className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-3 pb-5">
      {!isLast ? (
        <span
          className="absolute bottom-0 left-[13px] top-6 w-px bg-black/10"
        />
      ) : null}
      <span
        className={
          "relative mt-1 flex h-7 w-7 items-center justify-center " +
          `rounded-full ${iconTone}`
        }
      >
        {isError ? <AlertTriangle size={13} /> : <GitCommit size={13} />}
      </span>
      <div
        className={
          "min-w-0 rounded-2xl border border-black/[0.075] bg-white p-4"
        }
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-semibold text-[#2b2824]">{event.eventName}</p>
            <p className="mt-1 text-[11px] text-[#8d867d]">
              {event.eventType} · {formatDateTime(event.createdAt)}
            </p>
          </div>
          <StatusBadge tone={statusTone(event.status)}>
            {event.status}
          </StatusBadge>
        </div>
        <TraceEventMeta event={event} />
        {event.attributes && Object.keys(event.attributes).length ? (
          <pre className="mt-3 overflow-x-auto rounded-xl bg-[#f7f5f0] p-3 text-[10px] leading-5 text-[#625c54] custom-scrollbar">
            {JSON.stringify(event.attributes, null, 2)}
          </pre>
        ) : null}
      </div>
    </li>
  );
};

const TraceTimeline = ({ items }) => {
  if (!items.length) {
    return <EmptyState>这个 Session 暂无追踪事件</EmptyState>;
  }
  return (
    <ol className="space-y-0">
      {items.map((event, index) => (
        <TraceEventItem
          key={event.id}
          event={event}
          isLast={index === items.length - 1}
        />
      ))}
    </ol>
  );
};

const TraceSummary = ({ session }) => {
  const stats = [
    ["状态", session.status],
    ["难度", session.difficultyLevel],
    ["薄弱点", session.weakPoints?.length || 0],
    ["测试", session.testResults?.length || 0],
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {stats.map(([label, value]) => (
        <div
          key={label}
          className="rounded-2xl border border-black/[0.08] bg-white p-3"
        >
          <p className="truncate text-lg font-semibold">{value ?? "—"}</p>
          <p
            className={
              "mt-1 text-[10px] uppercase tracking-wider text-[#918a80]"
            }
          >
            {label}
          </p>
        </div>
      ))}
    </div>
  );
};

const TraceDrawerBody = ({ traceState }) => {
  const { trace, loading, loadingMore, loadMore } = traceState;
  if (loading) {
    return <LoadingBlock label="正在读取 Session Trace…" />;
  }
  if (trace?.error) {
    return <ErrorBlock error={{ message: trace.error }} />;
  }
  if (!trace) {
    return null;
  }
  return (
    <div className="space-y-5">
      <TraceSummary session={trace.session} />
      {trace.session.conversationSummary ? (
        <Panel className="p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#918a80]">
            对话摘要
          </p>
          <p className="mt-2 text-sm leading-6 text-[#5f5a53]">
            {trace.session.conversationSummary}
          </p>
        </Panel>
      ) : null}
      <div>
        <h3 className="mb-4 text-sm font-semibold">
          事件时间线 · {trace.items.length}
        </h3>
        <TraceTimeline items={trace.items} />
        {trace.nextCursor ? (
          <LoadMoreButton
            onClick={loadMore}
            loading={loadingMore}
            label="加载更多事件"
          />
        ) : null}
      </div>
    </div>
  );
};

export function useSessionTrace() {
  const [trace, setTrace] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const openTrace = async (session) => {
    setTrace({ session, items: [], nextCursor: null });
    setLoading(true);
    try {
      setTrace(await adminApi.trace(session.id, { limit: 100 }));
    } catch (requestError) {
      setTrace({ session, items: [], error: requestError.message });
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (!trace?.nextCursor || loadingMore) {
      return;
    }
    setLoadingMore(true);
    try {
      const result = await adminApi.trace(trace.session.id, {
        limit: 100,
        cursor: trace.nextCursor,
      });
      setTrace((current) => ({
        ...current,
        session: result.session,
        items: [...current.items, ...(result.items || [])],
        nextCursor: result.nextCursor || null,
      }));
    } catch (requestError) {
      setTrace((current) => ({ ...current, error: requestError.message }));
    } finally {
      setLoadingMore(false);
    }
  };

  return {
    trace,
    loading,
    loadingMore,
    openTrace,
    loadMore,
    close: () => setTrace(null),
  };
}

export function SessionTraceDrawer({ traceState }) {
  const { trace, close } = traceState;
  return (
    <Drawer
      open={Boolean(trace)}
      onClose={close}
      title={trace?.session?.node?.name || "Session Trace"}
      subtitle={trace?.session?.id}
    >
      <TraceDrawerBody traceState={traceState} />
    </Drawer>
  );
}
