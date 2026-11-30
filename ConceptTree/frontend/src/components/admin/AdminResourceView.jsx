import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { adminApi } from '../../services/api';

const resourceCache = new Map();
const statusLabels = {
  active: '进行中', paused: '已暂停', archived: '已归档',
  learned: '已掌握', unlearned: '未学习', skipped: '已跳过',
};
const dateLabel = value => value ? new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '暂无记录';
const configs = {
  traces: {
    title: 'Trace 请求追踪', description: '当前实例最近请求 · 缓存优先，30 秒自动更新', placeholder: '搜索请求 ID、用户、事件或路径',
    columns: [
      { key: 'requestId', label: '请求 ID', render: row => <><strong className="admin-trace-id">{row.requestId}</strong></> },
      { key: 'actorEmail', label: '触发用户', render: row => <><strong>{row.actorEmail || row.actorId || '匿名'}</strong><small>{[row.context?.planId, row.context?.nodeId, row.context?.sessionId].filter(Boolean).join(' · ') || '无案例上下文'}</small></> },
      { key: 'event', label: '具体事件', render: row => <><strong>{row.event}</strong><small>{row.path}</small></> },
      { key: 'method', label: '方法' },
      { key: 'path', label: '路径' },
      { key: 'statusCode', label: '状态码' },
      { key: 'durationMs', label: '耗时', render: row => `${row.durationMs} ms` },
      { key: 'timestamp', label: '时间', render: row => dateLabel(row.timestamp) },
    ],
  },
  users: {
    title: '用户管理', description: '查看全部注册用户与其学习积累', placeholder: '搜索邮箱或用户 ID',
    columns: [
      { key: 'email', label: '用户', render: row => <><strong>{row.email}</strong><small>{row.id}</small></> },
      { key: 'role', label: '角色', render: row => row.role === 'admin' ? '管理员' : '用户' },
      { key: 'planCount', label: '学习计划' },
      { key: 'masteredNodes', label: '已掌握节点' },
      { key: 'noteCount', label: '学习笔记' },
      { key: 'lastActiveAt', label: '最近学习', render: row => dateLabel(row.lastActiveAt) },
    ],
  },
  plans: {
    title: '学习计划', description: '查看全部用户的学习计划与当前进度', placeholder: '搜索计划标题或用户邮箱',
    columns: [
      { key: 'title', label: '学习计划', render: row => <><strong>{row.title}</strong><small>{row.nodeCount} 个节点 · {row.noteCount} 篇笔记</small></> },
      { key: 'ownerEmail', label: '所属用户' },
      { key: 'status', label: '状态', render: row => statusLabels[row.status] || row.status },
      { key: 'progress', label: '进度', render: row => `${row.progress} / ${row.total}` },
      { key: 'lastAccessAt', label: '最近学习', render: row => dateLabel(row.lastAccessAt) },
    ],
  },
  nodes: {
    title: '知识节点', description: '查看全部计划中的知识点与掌握状态', placeholder: '搜索节点、计划、领域或用户',
    columns: [
      { key: 'name', label: '知识节点', render: row => <><strong>{row.name}</strong><small>{row.domain}</small></> },
      { key: 'planTitle', label: '所属计划' },
      { key: 'ownerEmail', label: '所属用户' },
      { key: 'status', label: '状态', render: row => statusLabels[row.status] || row.status },
      { key: 'createdAt', label: '创建时间', render: row => dateLabel(row.createdAt) },
    ],
  },
  notes: {
    title: '学习笔记', description: '查看用户沉淀的学习理解与思考', placeholder: '搜索笔记、节点、计划或用户',
    columns: [
      { key: 'content', label: '笔记内容', render: row => <><strong className="admin-note-content">{row.content}</strong></> },
      { key: 'nodeName', label: '知识节点' },
      { key: 'planTitle', label: '所属计划' },
      { key: 'ownerEmail', label: '所属用户' },
      { key: 'updatedAt', label: '更新时间', render: row => dateLabel(row.updatedAt) },
    ],
  },
  activity: {
    title: '学习记录', description: '查看平台中的全部学习行为', placeholder: '搜索行为、节点、计划或用户',
    columns: [
      { key: 'action', label: '学习行为', render: row => <><strong>{row.action}</strong></> },
      { key: 'nodeName', label: '知识节点' },
      { key: 'planTitle', label: '所属计划' },
      { key: 'ownerEmail', label: '所属用户' },
      { key: 'createdAt', label: '发生时间', render: row => dateLabel(row.createdAt) },
    ],
  },
};

export default function AdminResourceView({ resource }) {
  const config = configs[resource];
  const [items, setItems] = useState([]);
  const [pageInfo, setPageInfo] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const inFlightRef = useRef(null);

  useEffect(() => {
    setQueryInput(''); setQuery(''); setPage(1);
  }, [resource]);

  useEffect(() => {
    let cancelled = false;
    const cacheKey = `${resource}|${query}|${page}`;
    const load = (background = false) => {
      const cached = resourceCache.get(cacheKey);
      if (cached) {
        setItems(cached.items);
        setPageInfo(cached.pagination);
        setLoading(false);
        if (!background) return;
      } else {
        if (!background) {
          setItems([]);
          setLoading(true);
        }
      }
      if (inFlightRef.current === cacheKey) return;
      inFlightRef.current = cacheKey;
      const request = resource === 'users'
        ? adminApi.getUsers({ query, page, pageSize: 20 })
        : adminApi.getContent(resource, { query, page, pageSize: 20 });
      return request.then(result => {
        if (cancelled) return;
        resourceCache.set(cacheKey, result);
        setItems(result.items);
        setPageInfo(result.pagination);
        setError(null);
      }).catch(reason => {
        if (!cancelled) setError(reason);
      }).finally(() => {
        if (inFlightRef.current === cacheKey) inFlightRef.current = null;
        if (!cancelled) setLoading(false);
      });
    };
    load();
    const timer = window.setInterval(() => load(true), 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [resource, query, page]);

  return <section className="admin-panel admin-users admin-resource-view">
    <div className="admin-users-heading"><div><h2>{config.title}</h2><p>{config.description} · 共 {pageInfo.total} 条</p></div><form onSubmit={event => { event.preventDefault(); setPage(1); setQuery(queryInput); }}><Search size={15} /><input value={queryInput} onChange={event => setQueryInput(event.target.value)} placeholder={config.placeholder} aria-label={`搜索${config.title}`} /><button type="submit">搜索</button></form></div>
    {error && <div className="admin-error" role="alert">数据暂时无法加载，请稍后重试。</div>}
    <div className="admin-table-wrap"><table><thead><tr>{config.columns.map(column => <th key={column.key}>{column.label}</th>)}</tr></thead><tbody>{items.map(row => <tr key={row.id || row.requestId}>{config.columns.map(column => <td key={column.key}>{column.render ? column.render(row) : row[column.key]}</td>)}</tr>)}</tbody></table>{loading && <div className="admin-table-state">正在加载数据…</div>}{!loading && items.length === 0 && <div className="admin-table-state">没有匹配的数据。</div>}</div>
    <footer className="admin-pagination"><span>第 {pageInfo.page} 页{pageInfo.totalPages > 0 && `，共 ${pageInfo.totalPages} 页`}</span><div><button disabled={page <= 1} onClick={() => setPage(value => value - 1)} aria-label="上一页"><ChevronLeft size={16} /></button><button disabled={page >= pageInfo.totalPages} onClick={() => setPage(value => value + 1)} aria-label="下一页"><ChevronRight size={16} /></button></div></footer>
  </section>;
}
