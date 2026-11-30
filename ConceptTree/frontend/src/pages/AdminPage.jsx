import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, BarChart3, BookOpen, CheckCircle2, ChevronLeft, ChevronRight,
  Clock3, FileText, Layers, List, Search, ShieldCheck, Users,
} from 'lucide-react';
import { adminApi } from '../services/api';
import AdminResourceView from '../components/admin/AdminResourceView';
import './AdminPage.css';

function TrendChart({ data }) {
  const values = data.map(item => item.sessions);
  const max = Math.max(1, ...values);
  const points = values.map((value, index) => ({
    x: 24 + index * (652 / Math.max(1, values.length - 1)),
    y: 178 - (value / max) * 125,
    value,
    date: data[index].date,
  }));
  const path = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
  return <div className="admin-chart">
    <svg viewBox="0 0 700 210" role="img" aria-label="学习记录趋势">
      {[53, 95, 137, 179].map(y => <line key={y} x1="24" x2="676" y1={y} y2={y} />)}
      {points.length > 0 && <path className="admin-chart-line" d={path} />}
      {points.map(point => <g key={point.date} className="admin-chart-point"><circle cx={point.x} cy={point.y} r="4" /><title>{point.date}: {point.value} 次学习</title></g>)}
    </svg>
    <div className="admin-chart-labels"><span>{data[0]?.date}</span><span>{data.at(-1)?.date}</span></div>
  </div>;
}

const adminNavigation = [
  { id: 'overview', label: '运营概览', icon: BarChart3 },
  { id: 'users', label: '用户管理', icon: Users },
  { id: 'plans', label: '学习计划', icon: Layers },
  { id: 'nodes', label: '知识节点', icon: BookOpen },
  { id: 'notes', label: '学习笔记', icon: FileText },
  { id: 'activity', label: '学习记录', icon: Clock3 },
  { id: 'traces', label: 'Trace 请求追踪', icon: List },
];

function AdminShell({ children, onBack, activeView, onNavigate }) {
  return <div className="admin-app">
    <aside className="admin-sidebar">
      <div className="admin-brand"><span><ShieldCheck size={18} /></span><div><strong>LearningMaster</strong><small>Admin Console</small></div></div>
      <p>工作区</p>
      <nav className="admin-navigation" aria-label="管理导航">{adminNavigation.map(({ id, label, icon: Icon }) => <button key={id} className={activeView === id ? 'active' : ''} onClick={() => onNavigate(id)}><Icon size={16} />{label}</button>)}</nav>
      <button className="admin-back" onClick={onBack}><ArrowLeft size={16} />返回用户工作区</button>
      <div className="admin-sidebar-note">只读管理视图<br />数据来自实时聚合接口</div>
    </aside>
    <main className="admin-main">{children}</main>
  </div>;
}

export default function AdminPage() {
  const navigate = useNavigate();
  const [activeView, setActiveView] = useState('overview');
  const [days, setDays] = useState(7);
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState({ items: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [usersLoading, setUsersLoading] = useState(true);
  const [error, setError] = useState(null);
  const overviewLoadedRef = useRef(false);
  const usersLoadedRef = useRef(false);
  const overviewDaysRef = useRef(days);
  const usersRequestRef = useRef({ query, page });
  const overviewInFlightRef = useRef(false);
  const usersInFlightRef = useRef(false);

  useEffect(() => {
    if (activeView !== 'overview') return;
    if (overviewLoadedRef.current && overviewDaysRef.current === days) return;
    overviewDaysRef.current = days;
    let cancelled = false;
    const load = () => {
      if (overviewInFlightRef.current) return;
      overviewInFlightRef.current = true;
      if (!overviewLoadedRef.current) setLoading(true);
      adminApi.getOverview(days).then(result => {
        if (!cancelled) {
          overviewLoadedRef.current = true;
          setOverview(result);
          setError(null);
        }
      }).catch(reason => {
        if (!cancelled) setError(reason);
      }).finally(() => {
        overviewInFlightRef.current = false;
        if (!cancelled) setLoading(false);
      });
    };
    load();
    const timer = window.setInterval(load, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeView, days]);

  useEffect(() => {
    if (activeView !== 'overview') return;
    if (usersLoadedRef.current && usersRequestRef.current.query === query && usersRequestRef.current.page === page) return;
    usersRequestRef.current = { query, page };
    let cancelled = false;
    const load = () => {
      if (usersInFlightRef.current) return;
      usersInFlightRef.current = true;
      if (!usersLoadedRef.current) setUsersLoading(true);
      adminApi.getUsers({ query, page, pageSize: 20 }).then(result => {
        if (!cancelled) {
          usersLoadedRef.current = true;
          setUsers(result);
        }
      }).catch(reason => {
        if (!cancelled) setError(reason);
      }).finally(() => {
        usersInFlightRef.current = false;
        if (!cancelled) setUsersLoading(false);
      });
    };
    load();
    const timer = window.setInterval(load, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeView, query, page]);

  const metrics = useMemo(() => {
    const summary = overview?.summary || {};
    return [
      { label: '注册用户', value: summary.totalUsers, detail: '平台全部账户', icon: Users },
      { label: '管理员', value: summary.adminUsers, detail: '拥有只读管理权限', icon: ShieldCheck },
      { label: '学习计划', value: summary.totalPlans, detail: '全部学习计划', icon: Layers },
      { label: '进行中计划', value: summary.activePlans, detail: '当前活跃目标', icon: BookOpen },
      { label: '知识节点', value: summary.totalNodes, detail: '全部学习内容', icon: Layers },
      { label: '已掌握节点', value: summary.masteredNodes, detail: '已完成学习的节点', icon: CheckCircle2 },
      { label: '学习笔记', value: summary.totalNotes, detail: '全部学习沉淀', icon: FileText },
      { label: '本周学习记录', value: summary.weeklySessions, detail: '近 7 天全部学习行为', icon: BookOpen },
    ];
  }, [overview]);

  const supplementalMetrics = useMemo(() => {
    const summary = overview?.summary || {};
    const masteryRate = summary.totalNodes ? Math.round(summary.masteredNodes * 100 / summary.totalNodes) : 0;
    return [
      { label: '已完成计划', value: summary.completedPlans },
      { label: '已暂停计划', value: summary.pausedPlans },
      { label: '已归档计划', value: summary.archivedPlans },
      { label: '累计学习记录', value: summary.totalSessions },
      { label: '今日学习记录', value: summary.todaySessions },
      { label: '本周新增用户', value: summary.weeklyNewUsers },
      { label: '本周新增笔记', value: summary.weeklyNewNotes },
      { label: '节点掌握率', value: `${masteryRate}%` },
    ];
  }, [overview]);

  if (error?.status === 403) {
    return <AdminShell activeView={activeView} onNavigate={setActiveView} onBack={() => navigate('/')}><div className="admin-access-state"><ShieldCheck size={30} /><h1>需要管理员权限</h1><p>当前账号无法访问运营数据。请使用管理员账号，或由部署方配置管理员 ID。</p><button onClick={() => navigate('/')}>返回用户工作区</button></div></AdminShell>;
  }

  return <AdminShell activeView={activeView} onNavigate={setActiveView} onBack={() => navigate('/')}>
    <div className="admin-topbar"><span>Admin</span><ChevronRight size={12} /><strong>{adminNavigation.find(item => item.id === activeView)?.label}</strong><button onClick={() => navigate('/')}><ArrowLeft size={14} />用户工作区</button></div>
    {activeView === 'overview' ? <div className="admin-content">
      <header className="admin-heading"><div><p>运营管理</p><h1>学习数据，一目了然。</h1><span>查看平台整体学习进展，而不是单个用户的统计。</span></div><div className="admin-range">{[7, 30].map(value => <button key={value} className={days === value ? 'active' : ''} onClick={() => setDays(value)}>近 {value} 天</button>)}</div></header>
      {error && <div className="admin-error" role="alert">运营数据暂时无法加载，请稍后重试。</div>}
      <section className="admin-metrics">{metrics.map(({ label, value, detail, icon: Icon }) => <article key={label}><div><span>{label}</span><Icon size={16} /></div><strong>{loading ? '—' : value ?? 0}</strong><p>{detail}</p></article>)}</section>
      <section className="admin-supplemental" aria-label="计划状态与运营指标">{supplementalMetrics.map(metric => <div key={metric.label}><span>{metric.label}</span><strong>{loading ? '—' : metric.value ?? 0}</strong></div>)}</section>
      <section className="admin-data-grid">
        <article className="admin-panel admin-trend"><div className="admin-panel-heading"><div><h2>学习趋势</h2><p>每日有效学习记录</p></div><BookOpen size={17} /></div><div className="admin-chart-summary"><strong>{overview?.summary?.weeklySessions ?? 0}</strong><span>近 7 天学习记录</span></div><TrendChart data={overview?.trend || []} /></article>
        <article className="admin-panel admin-distribution"><div className="admin-panel-heading"><div><h2>知识领域</h2><p>已掌握节点分布</p></div></div>{overview?.distribution?.length ? overview.distribution.map(item => <div className="admin-domain" key={item.domain}><div><span>{item.domain}</span><strong>{item.percentage}%</strong></div><div><i style={{ width: `${item.percentage}%` }} /></div><small>{item.count} 个节点</small></div>) : <div className="admin-empty">还没有已掌握的知识节点。</div>}</article>
      </section>
      <section className="admin-panel admin-users">
        <div className="admin-users-heading"><div><h2>用户与学习计划</h2><p>共 {users.pagination.total} 位用户</p></div><form onSubmit={event => { event.preventDefault(); setPage(1); setQuery(queryInput); }}><Search size={15} /><input value={queryInput} onChange={event => setQueryInput(event.target.value)} placeholder="搜索邮箱或用户 ID" aria-label="搜索用户" /><button type="submit">搜索</button></form></div>
        <div className="admin-table-wrap"><table><thead><tr><th>用户</th><th>角色</th><th>学习计划</th><th>已掌握节点</th><th>笔记</th><th>最近学习</th></tr></thead><tbody>{users.items.map(user => <tr key={user.id}><td><strong>{user.email}</strong><small>{user.id}</small></td><td><span className={`admin-role ${user.role}`}>{user.role === 'admin' ? '管理员' : '用户'}</span></td><td>{user.planCount}</td><td>{user.masteredNodes}</td><td>{user.noteCount}</td><td>{user.lastActiveAt ? new Date(user.lastActiveAt).toLocaleDateString('zh-CN') : '暂无记录'}</td></tr>)}</tbody></table>{usersLoading && <div className="admin-table-state">正在加载用户…</div>}{!usersLoading && users.items.length === 0 && <div className="admin-table-state">没有匹配的用户。</div>}</div>
        <footer className="admin-pagination"><span>第 {users.pagination.page} 页{users.pagination.totalPages > 0 && `，共 ${users.pagination.totalPages} 页`}</span><div><button disabled={page <= 1} onClick={() => setPage(value => value - 1)} aria-label="上一页"><ChevronLeft size={16} /></button><button disabled={page >= users.pagination.totalPages} onClick={() => setPage(value => value + 1)} aria-label="下一页"><ChevronRight size={16} /></button></div></footer>
      </section>
    </div> : <div className="admin-content"><AdminResourceView resource={activeView} /></div>}
  </AdminShell>;
}
