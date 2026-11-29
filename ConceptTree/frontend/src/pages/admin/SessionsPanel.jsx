import { useCallback, useState } from "react";
import { Filter } from "lucide-react";

import { adminApi } from "../../services/adminApi";
import {
  clickableRowClass,
  EmptyState,
  ErrorBlock,
  LoadMoreButton,
  LoadingBlock,
  PageIntro,
  Panel,
  StatusBadge,
  TableShell,
  tableCellClass,
  tableHeadClass,
} from "./AdminUi";
import { formatDateTime, statusTone } from "./adminFormat";
import {
  SessionTraceDrawer,
  useSessionTrace,
} from "./SessionTraceDrawer";
import { usePagedAdminList } from "./useAdminData";

const initialFilters = { userId: "", status: "", state: "" };
const FILTER_INPUT_CLASS =
  "min-h-10 rounded-xl border border-black/10 bg-white px-3 text-xs " +
  "outline-none focus:border-[#dc842c]";

const SessionFiltersForm = ({ draft, onDraftChange, onApply }) => {
  const updateField = (field) => (event) =>
    onDraftChange((current) => ({
      ...current,
      [field]: event.target.value,
    }));

  return (
    <Panel className="p-4">
      <form
        className="grid gap-3 md:grid-cols-[minmax(180px,1fr)_180px_180px_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          onApply({ ...draft });
        }}
      >
        <input
          value={draft.userId}
          onChange={updateField("userId")}
          placeholder="用户 ID"
          className={FILTER_INPUT_CLASS}
        />
        <select
          value={draft.status}
          onChange={updateField("status")}
          className="min-h-10 rounded-xl border border-black/10 bg-white px-3 text-xs outline-none"
        >
          <option value="">全部状态</option>
          <option value="in_progress">进行中</option>
          <option value="completed">已完成</option>
          <option value="abandoned">已放弃</option>
        </select>
        <input
          value={draft.state}
          onChange={updateField("state")}
          placeholder="状态机 State"
          className={FILTER_INPUT_CLASS}
        />
        <button
          type="submit"
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#24211d] px-4 text-xs font-semibold text-white"
        >
          <Filter size={14} />
          应用筛选
        </button>
      </form>
    </Panel>
  );
};

const SessionRow = ({ session, onSelect }) => (
  <tr
    tabIndex={0}
    onClick={() => onSelect(session)}
    onKeyDown={(event) => event.key === "Enter" && onSelect(session)}
    className={clickableRowClass}
  >
    <td className={tableCellClass}>
      <p className="max-w-44 truncate font-mono text-[11px]">{session.id}</p>
      <p className="mt-1 text-[10px] text-[#918a80]">
        {formatDateTime(session.createdAt)}
      </p>
    </td>
    <td className={tableCellClass}>
      <p className="font-medium">{session.user.email}</p>
      <p
        className={
          "mt-1 max-w-40 truncate font-mono text-[10px] text-[#918a80]"
        }
      >
        {session.user.id}
      </p>
    </td>
    <td className={tableCellClass}>
      <p className="max-w-52 truncate font-medium">{session.node.name}</p>
      <p className="mt-1 max-w-52 truncate text-[10px] text-[#918a80]">
        {session.plan.title}
      </p>
    </td>
    <td className={tableCellClass}>
      <StatusBadge tone={statusTone(session.status)}>
        {session.status}
      </StatusBadge>
      <p className="mt-1.5 text-[10px] text-[#918a80]">{session.state}</p>
    </td>
    <td className={tableCellClass}>
      {session.recentTurnCount} / {session.testResultCount}
    </td>
    <td className={tableCellClass}>{formatDateTime(session.updatedAt)}</td>
  </tr>
);

const SessionsTable = ({ list, onSelect }) => {
  if (list.loading) {
    return <LoadingBlock label="正在读取 Session…" />;
  }
  if (list.error) {
    return <ErrorBlock error={list.error} onRetry={list.reload} />;
  }
  return (
    <Panel className="overflow-hidden">
      {list.items.length ? (
        <>
          <TableShell>
            <thead>
              <tr>
                <th className={tableHeadClass}>Session</th>
                <th className={tableHeadClass}>用户</th>
                <th className={tableHeadClass}>学习内容</th>
                <th className={tableHeadClass}>状态</th>
                <th className={tableHeadClass}>轮次 / 测试</th>
                <th className={tableHeadClass}>更新时间</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((session) => (
                <SessionRow
                  key={session.id}
                  session={session}
                  onSelect={onSelect}
                />
              ))}
            </tbody>
          </TableShell>
          {list.cursor ? (
            <LoadMoreButton
              onClick={list.loadMore}
              loading={list.loadingMore}
            />
          ) : null}
        </>
      ) : (
        <EmptyState>没有匹配的 Session</EmptyState>
      )}
    </Panel>
  );
};

export default function SessionsPanel() {
  const [draftFilters, setDraftFilters] = useState(initialFilters);
  const [filters, setFilters] = useState(initialFilters);
  const fetchSessions = useCallback(
    (params) => adminApi.sessions({ limit: 50, ...params }),
    [],
  );
  const list = usePagedAdminList(fetchSessions, filters);
  const traceState = useSessionTrace();

  return (
    <div className="space-y-7">
      <PageIntro
        eyebrow="Control room / sessions"
        title="会话与追踪"
        description={
          "查看深入学习 Session 状态，并进入每个 Session 的结构化 " +
          "Trace 时间线。对话正文不会在列表中暴露。"
        }
      />
      <SessionFiltersForm
        draft={draftFilters}
        onDraftChange={setDraftFilters}
        onApply={setFilters}
      />
      <SessionsTable list={list} onSelect={traceState.openTrace} />
      <SessionTraceDrawer traceState={traceState} />
    </div>
  );
}
