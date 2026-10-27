import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, ArrowUpRight, BarChart3, Bell, BookOpen, CalendarDays,
  Check, CheckCircle2, ChevronDown, ChevronRight, Circle,
  Clock3, Command, FileText, Flame, Home, Layers, Menu, MoreHorizontal,
  PanelLeftClose, Plus, Search, Settings2, Sparkles, Target, X,
} from 'lucide-react';

const navItems = [
  { id: 'overview', label: '今日概览', icon: Home },
  { id: 'plans', label: '学习计划', icon: Layers, count: 3 },
  { id: 'notes', label: '学习笔记', icon: FileText },
  { id: 'stats', label: '数据统计', icon: BarChart3 },
];

const chartData = {
  week: [35, 58, 42, 76, 62, 88, 72],
  month: [24, 32, 28, 48, 43, 60, 55, 72, 65, 81, 76, 88],
};

const notes = [
  { title: '链式法则：从计算图理解梯度', plan: '深度学习基础', time: '今天 09:42', tag: '反向传播' },
  { title: 'Transformer 中的注意力机制', plan: '大模型原理', time: '昨天 21:18', tag: 'Attention' },
  { title: '梯度消失与激活函数的选择', plan: '深度学习基础', time: '10 月 25 日', tag: '神经网络' },
];

const scheduleByDay = {
  25: [{ time: '20:00', title: '复习：计算图与偏导', duration: '25 分钟', done: true }],
  26: [{ time: '19:30', title: '注意力机制自测', duration: '20 分钟', done: true }],
  27: [
    { time: '09:30', title: '反向传播 · 链式法则', duration: '35 分钟', done: true },
    { time: '20:00', title: '整理本周学习笔记', duration: '15 分钟', done: false },
  ],
  28: [{ time: '19:00', title: '激活函数与梯度消失', duration: '40 分钟', done: false }],
  29: [{ time: '20:30', title: '小批量梯度下降', duration: '30 分钟', done: false }],
  30: [{ time: '18:45', title: '本周知识回顾', duration: '25 分钟', done: false }],
  31: [{ time: '10:00', title: '阶段测验', duration: '45 分钟', done: false }],
};

function TrendChart({ range }) {
  const [activePoint, setActivePoint] = useState(null);
  const values = chartData[range];
  const width = 720;
  const height = 220;
  const points = values.map((value, index) => ({
    x: 20 + (index * (width - 40)) / (values.length - 1),
    y: 190 - (value / 100) * 155,
    value,
  }));
  const path = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
  const labels = range === 'week'
    ? ['周三', '周四', '周五', '周六', '周日', '周一', '今天']
    : ['10/01', '', '', '10/07', '', '', '10/13', '', '', '10/20', '', '今天'];

  return (
    <div className="chart-wrap">
      <svg className="trend-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="学习专注时长趋势图">
        <defs>
          <linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#78917b" stopOpacity=".2" />
            <stop offset="100%" stopColor="#78917b" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[35, 85, 135, 185].map((y) => <line key={y} x1="20" x2="700" y1={y} y2={y} className="chart-grid" />)}
        <path className="chart-area" d={`${path} L ${points.at(-1).x} 190 L 20 190 Z`} />
        <path key={range} className="chart-line" d={path} />
        {points.map((point, index) => (
          <g key={index} onMouseEnter={() => setActivePoint(index)} onMouseLeave={() => setActivePoint(null)} className="chart-point">
            <circle cx={point.x} cy={point.y} r="14" fill="transparent" />
            <circle cx={point.x} cy={point.y} r={activePoint === index ? 5 : 3} className="chart-dot" />
            {activePoint === index && (
              <g className="chart-tooltip">
                <rect x={Math.min(point.x - 35, 630)} y={point.y - 47} width="70" height="29" rx="6" />
                <text x={Math.min(point.x, 665)} y={point.y - 28} textAnchor="middle">{point.value} 分钟</text>
              </g>
            )}
          </g>
        ))}
      </svg>
      <div className="chart-labels">{labels.map((label, index) => <span key={index}>{label}</span>)}</div>
    </div>
  );
}

function ProgressRing({ value }) {
  const radius = 35;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="progress-ring" aria-label={`本周目标完成 ${value}%`}>
      <svg viewBox="0 0 84 84">
        <circle cx="42" cy="42" r={radius} className="ring-track" />
        <circle cx="42" cy="42" r={radius} className="ring-value" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - value / 100)} />
      </svg>
      <strong>{value}<small>%</small></strong>
    </div>
  );
}

function Sidebar({ page, setPage, collapsed, setCollapsed, mobileOpen, setMobileOpen }) {
  const navigate = (id) => { setPage(id); setMobileOpen(false); };
  return (
    <>
      {mobileOpen && <button className="sidebar-scrim" aria-label="关闭菜单" onClick={() => setMobileOpen(false)} />}
      <aside className={`demo-sidebar ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-mobile-open' : ''}`}>
        <div className="brand-row">
          <button className="brand" onClick={() => navigate('overview')} aria-label="LearningMaster 首页">
            <span className="brand-mark"><span /><span /><span /></span>
            <span className="brand-name">LearningMaster</span>
          </button>
          <button className="icon-button collapse-button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? '展开侧栏' : '收起侧栏'}><PanelLeftClose size={17} /></button>
          <button className="icon-button mobile-close" onClick={() => setMobileOpen(false)} aria-label="关闭菜单"><X size={18} /></button>
        </div>
        <button className="new-plan-button" onClick={() => navigate('new')}><Plus size={17} /><span>新建学习计划</span><kbd>⌘ N</kbd></button>
        <nav className="sidebar-nav" aria-label="主导航">
          <p className="nav-caption">工作区</p>
          {navItems.map(({ id, label, icon: Icon, count }) => (
            <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => navigate(id)} title={label}>
              <Icon size={17} strokeWidth={1.8} /><span>{label}</span>{count && <em>{count}</em>}
            </button>
          ))}
          <p className="nav-caption recent-caption">最近学习</p>
          <button className="recent-plan" onClick={() => navigate('plans')}><i className="plan-dot sage" /><span>深度学习基础</span></button>
          <button className="recent-plan" onClick={() => navigate('plans')}><i className="plan-dot ochre" /><span>大模型原理</span></button>
          <button className="recent-plan" onClick={() => navigate('plans')}><i className="plan-dot blue" /><span>Python 进阶</span></button>
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item"><Settings2 size={17} /><span>设置与偏好</span></button>
          <button className="profile-row"><span className="avatar">V</span><span className="profile-copy"><strong>Victor</strong><small>保持好奇，持续进步</small></span><MoreHorizontal size={17} /></button>
        </div>
      </aside>
    </>
  );
}

function Overview({ range, setRange, selectedDay, setSelectedDay, completed, onStudy, onNewPlan, onNavigate, notify }) {
  const [assistantTip, setAssistantTip] = useState(0);
  const tips = ['先回想计算图中的正向路径，再动手推导梯度，会更容易建立直觉。', '今天的学习量刚刚好。完成后，用两分钟写下最容易混淆的一个概念。'];
  const dayNames = { 25: '周日', 26: '周一', 27: '周二', 28: '周三', 29: '周四', 30: '周五', 31: '周六' };
  return (
    <div className="page-content page-enter">
      <header className="page-heading">
        <div><p className="eyebrow">10 月 27 日 · 星期二</p><h1>早上好，Victor。</h1><p>今天也为自己留一点专注的时间。</p></div>
        <button className="primary-button heading-action" onClick={onNewPlan}><Plus size={17} />新建学习计划</button>
      </header>

      <section className="hero-grid" aria-label="今日学习目标">
        <article className="goal-card lift-card">
          <div className="goal-topline"><span className="soft-tag"><Target size={13} />今日目标</span><button className="text-button" onClick={() => onNavigate('plans')}>深度学习基础<ArrowUpRight size={14} /></button></div>
          <div className="goal-body">
            <div className="goal-copy"><h2>{completed ? '今天的目标，已经完成。' : '理解反向传播，掌握链式法则。'}</h2><p>{completed ? '很棒。花两分钟回顾笔记，让新知识真正留下来。' : '从计算图出发，理解梯度如何一层层传回网络。'}</p>
              <div className="goal-progress"><div className="progress-meta"><span>本周学习进度</span><strong>{completed ? '5 / 5' : '4 / 5'} 个节点</strong></div><div className="progress-track"><span style={{ width: completed ? '100%' : '80%' }} /></div></div>
              <div className="goal-actions"><button className={`primary-button ${completed ? 'is-complete' : ''}`} onClick={onStudy}>{completed ? <CheckCircle2 size={17} /> : <BookOpen size={17} />}{completed ? '回顾学习内容' : '继续学习'}<ArrowRight size={16} /></button><button className="secondary-button" onClick={() => notify('已打开知识图谱预览')}>查看图谱</button></div>
            </div>
            <ProgressRing value={completed ? 100 : 80} />
          </div>
        </article>
        <aside className="assistant-card lift-card">
          <div className="assistant-title"><span><Sparkles size={16} />学习助手</span><span className="ai-status">已就绪</span></div>
          <blockquote key={assistantTip}>“{tips[assistantTip]}”</blockquote>
          <button className="assistant-link" onClick={() => setAssistantTip((assistantTip + 1) % tips.length)}>给我另一条建议<ArrowRight size={14} /></button>
          <div className="streak-row"><span><Flame size={15} />连续学习</span><strong>12 天</strong></div>
        </aside>
      </section>

      <section className="metrics-grid" aria-label="本周关键数据">
        {[['本周专注', '6.8', '小时', '比上周 +18%', Clock3], ['已掌握', '24', '个概念', '本周新增 4 个', CheckCircle2], ['学习笔记', '18', '篇', '本周新增 3 篇', FileText], ['当前计划', '3', '个', '都在按计划进行', Layers]].map(([label, value, unit, detail, Icon]) => (
          <article className="metric-card" key={label}><div className="metric-label"><span>{label}</span><Icon size={16} /></div><div className="metric-value">{value}<small>{unit}</small></div><p>{detail}</p></article>
        ))}
      </section>

      <section className="dashboard-lower">
        <article className="panel trend-panel">
          <div className="panel-heading"><div><h3>学习趋势</h3><p>让每一次专注都有迹可循</p></div><div className="segmented-control">{['week', 'month'].map((item) => <button key={item} className={range === item ? 'active' : ''} onClick={() => setRange(item)}>{item === 'week' ? '近 7 天' : '近 30 天'}</button>)}</div></div>
          <div className="chart-summary"><strong>{range === 'week' ? '6.8' : '26.4'}<small>小时</small></strong><span>总专注时长 <em>↗ 18%</em></span></div>
          <TrendChart range={range} />
        </article>
        <article className="panel schedule-panel">
          <div className="panel-heading"><div><h3>学习日程</h3><p>看完数据，接着处理任务</p></div><button className="icon-button" aria-label="日程选项"><MoreHorizontal size={18} /></button></div>
          <div className="calendar-strip">{[25, 26, 27, 28, 29, 30, 31].map((day) => <button key={day} onClick={() => setSelectedDay(day)} className={selectedDay === day ? 'active' : ''}><span>{dayNames[day]}</span><strong>{day}</strong><i /></button>)}</div>
          <div className="schedule-title"><strong>{selectedDay === 27 ? '今天' : `10 月 ${selectedDay} 日`}</strong><span>{scheduleByDay[selectedDay].length} 项安排</span></div>
          <div className="schedule-list" key={selectedDay}>{scheduleByDay[selectedDay].map((item) => <button className={`schedule-item ${item.done ? 'done' : ''}`} key={item.time} onClick={item.done ? undefined : onStudy}><span className="schedule-time">{item.time}</span><span className="schedule-marker">{item.done ? <Check size={12} /> : <Circle size={11} />}</span><span className="schedule-copy"><strong>{item.title}</strong><small>{item.duration}</small></span>{!item.done && <ChevronRight size={15} />}</button>)}</div>
        </article>
      </section>

      <section className="panel recent-notes">
        <div className="panel-heading"><div><h3>最近的思考</h3><p>学习留下的，不只是进度</p></div><button className="text-button" onClick={() => onNavigate('notes')}>全部笔记<ArrowRight size={14} /></button></div>
        <div className="note-grid">{notes.map((note) => <button className="note-card" key={note.title} onClick={() => onNavigate('notes')}><span className="note-tag">{note.tag}</span><h4>{note.title}</h4><p>{note.plan}</p><footer>{note.time}<ArrowUpRight size={15} /></footer></button>)}</div>
      </section>
    </div>
  );
}

function PlansPage({ onStudy, onNewPlan }) {
  const [filter, setFilter] = useState('进行中');
  const plans = [
    { title: '深度学习基础', desc: '从神经网络到反向传播，建立扎实的深度学习直觉。', progress: 80, count: '16 / 20 个节点', color: 'sage', status: '进行中', date: '今天学习' },
    { title: '大模型原理', desc: '理解 Transformer、注意力机制与大语言模型的训练。', progress: 45, count: '9 / 20 个节点', color: 'ochre', status: '进行中', date: '昨天学习' },
    { title: 'Python 进阶', desc: '掌握迭代器、装饰器、并发与工程化实践。', progress: 62, count: '13 / 21 个节点', color: 'blue', status: '进行中', date: '3 天前学习' },
  ];
  return <div className="page-content page-enter"><header className="page-heading"><div><p className="eyebrow">你的知识路径</p><h1>学习计划</h1><p>一次专注一个目标，让成长清晰可见。</p></div><button className="primary-button heading-action" onClick={onNewPlan}><Plus size={17} />新建学习计划</button></header><div className="filter-tabs">{['进行中', '已暂停', '已完成'].map((item) => <button className={filter === item ? 'active' : ''} key={item} onClick={() => setFilter(item)}>{item}{item === '进行中' && <span>3</span>}</button>)}</div>{filter === '进行中' ? <div className="plans-grid">{plans.map((plan) => <article className="plan-card lift-card" key={plan.title}><div className="plan-card-top"><i className={`plan-dot ${plan.color}`} /><button className="icon-button"><MoreHorizontal size={18} /></button></div><h2>{plan.title}</h2><p>{plan.desc}</p><div className="plan-card-meta"><span>{plan.count}</span><strong>{plan.progress}%</strong></div><div className="progress-track"><span style={{ width: `${plan.progress}%` }} /></div><footer><small>{plan.date}</small><button className="secondary-button" onClick={onStudy}>继续学习<ArrowUpRight size={15} /></button></footer></article>)}</div> : <div className="empty-state"><CheckCircle2 size={32} /><h3>这里还没有计划</h3><p>切换到其他状态，或创建一个新的学习目标。</p></div>}</div>;
}

function NotesPage() {
  const [query, setQuery] = useState('');
  const filtered = notes.filter((note) => note.title.includes(query) || note.tag.toLowerCase().includes(query.toLowerCase()));
  return <div className="page-content page-enter"><header className="page-heading"><div><p className="eyebrow">沉淀你的理解</p><h1>学习笔记</h1><p>把零散的想法，慢慢连成自己的知识。</p></div><button className="primary-button heading-action"><Plus size={17} />写笔记</button></header><div className="notes-toolbar"><div className="inline-search"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索标题或标签…" /></div><button className="secondary-button">全部计划<ChevronDown size={14} /></button></div><div className="notes-list">{filtered.map((note, index) => <article className="full-note" key={note.title}><span className="note-index">0{index + 1}</span><div><span className="note-tag">{note.tag}</span><h2>{note.title}</h2><p>{note.plan} · {note.time}</p><div className="note-preview">记录学习中的关键理解、疑问与可以再次回顾的知识点。用自己的语言解释一次，是掌握的开始。</div></div><button className="icon-button"><ArrowUpRight size={18} /></button></article>)}</div></div>;
}

function StatsPage({ range, setRange }) {
  return <div className="page-content page-enter"><header className="page-heading"><div><p className="eyebrow">看见长期积累</p><h1>数据统计</h1><p>不追求每一天都完美，只关注持续向前。</p></div><div className="segmented-control">{['week', 'month'].map((item) => <button key={item} className={range === item ? 'active' : ''} onClick={() => setRange(item)}>{item === 'week' ? '本周' : '本月'}</button>)}</div></header><section className="metrics-grid">{[['总专注时长', range === 'week' ? '6.8' : '26.4', '小时', '保持稳定的学习节奏', Clock3], ['掌握概念', '24', '个', '本月新增 11 个', CheckCircle2], ['完成计划', '2', '个', '累计完成 68 个节点', Target], ['连续学习', '12', '天', '个人最佳 21 天', Flame]].map(([label, value, unit, detail, Icon]) => <article className="metric-card" key={label}><div className="metric-label"><span>{label}</span><Icon size={16} /></div><div className="metric-value">{value}<small>{unit}</small></div><p>{detail}</p></article>)}</section><section className="stats-layout"><article className="panel trend-panel"><div className="panel-heading"><div><h3>专注趋势</h3><p>每日有效学习时长</p></div></div><div className="chart-summary"><strong>{range === 'week' ? '58' : '66'}<small>分钟 / 天</small></strong></div><TrendChart range={range} /></article><article className="panel domain-panel"><div className="panel-heading"><div><h3>知识分布</h3><p>已掌握的 24 个概念</p></div></div>{[['深度学习', 42, 'sage'], ['大模型', 33, 'ochre'], ['Python', 25, 'blue']].map(([label, value, color]) => <div className="domain-row" key={label}><div><span><i className={`plan-dot ${color}`} />{label}</span><strong>{value}%</strong></div><div className="progress-track"><span style={{ width: `${value}%` }} /></div></div>)}</article></section></div>;
}

function NewPlanModal({ onClose, notify }) {
  const [goal, setGoal] = useState('');
  const [creating, setCreating] = useState(false);
  const submit = () => {
    if (!goal.trim()) return;
    setCreating(true);
    setTimeout(() => { setCreating(false); onClose(); notify('学习计划草案已生成（Demo）'); }, 900);
  };
  return <div className="modal-layer"><button className="modal-backdrop" onClick={onClose} aria-label="关闭弹窗" /><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="new-plan-title"><div className="modal-header"><span className="modal-symbol"><Sparkles size={20} /></span><button className="icon-button" onClick={onClose}><X size={19} /></button></div><p className="eyebrow">新的知识路径</p><h2 id="new-plan-title">这次，你想学会什么？</h2><p>描述你的目标与当前基础，AI 会为你梳理一条清晰的学习路径。</p><textarea autoFocus value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="例如：我会 Python，想在 4 周内理解 Transformer，并能实现一个简化版本。" /><div className="suggestion-row">{['理解 Transformer', '入门数据分析'].map((item) => <button key={item} onClick={() => setGoal(item)}>{item}</button>)}</div><div className="modal-actions"><button className="text-button" onClick={onClose}>取消</button><button className="primary-button" onClick={submit} disabled={!goal.trim() || creating}>{creating ? <span className="spinner" /> : <Sparkles size={16} />}{creating ? '正在梳理…' : '生成学习路径'}</button></div></section></div>;
}

function StudyDrawer({ onClose, completed, setCompleted, notify }) {
  return <div className="drawer-layer"><button className="drawer-backdrop" onClick={onClose} aria-label="关闭学习面板" /><aside className="study-drawer"><header><div><p className="eyebrow">深度学习基础 · 第 17 节</p><h2>反向传播与链式法则</h2></div><button className="icon-button" onClick={onClose}><X size={19} /></button></header><div className="lesson-meta"><span><Clock3 size={14} />约 35 分钟</span><span><BookOpen size={14} />概念学习</span></div><div className="lesson-visual"><div className="network-node n1">x</div><div className="network-node n2">f</div><div className="network-node n3">y</div><span className="network-line l1" /><span className="network-line l2" /><span className="gradient-arrow">∂y / ∂x</span><p>梯度沿着计算图，反向流动。</p></div><section className="lesson-section"><h3>这一节，你会理解</h3>{['用计算图表示复合函数', '沿反向路径应用链式法则', '解释梯度如何更新网络参数'].map((item, index) => <div className="lesson-check" key={item}>{completed || index === 0 ? <CheckCircle2 size={18} /> : <Circle size={18} />}<span>{item}</span></div>)}</section><blockquote className="lesson-quote">不要急着记公式。先回答：输出的微小变化，会如何影响每一个输入？</blockquote><button className={`primary-button lesson-complete ${completed ? 'is-complete' : ''}`} onClick={() => { if (!completed) { setCompleted(true); notify('已完成本节学习，进度已更新'); } else onClose(); }}>{completed ? <CheckCircle2 size={17} /> : <Check size={17} />}{completed ? '已完成 · 返回概览' : '标记为已学会'}</button><p className="demo-footnote">交互原型 · 不写入真实学习记录</p></aside></div>;
}

function CommandMenu({ onClose, setPage }) {
  const [query, setQuery] = useState('');
  const actions = [{ label: '回到今日概览', icon: Home, page: 'overview' }, { label: '查看学习计划', icon: Layers, page: 'plans' }, { label: '搜索学习笔记', icon: FileText, page: 'notes' }, { label: '新建学习计划', icon: Plus, page: 'new' }];
  const visible = actions.filter((action) => action.label.includes(query));
  return <div className="modal-layer command-layer"><button className="modal-backdrop" onClick={onClose} aria-label="关闭搜索" /><section className="command-menu"><div className="command-input"><Search size={19} /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索页面与操作…" /><kbd>ESC</kbd></div><p>快速前往</p>{visible.map(({ label, icon: Icon, page }) => <button key={label} onClick={() => { setPage(page); onClose(); }}><Icon size={17} /><span>{label}</span><ArrowRight size={15} /></button>)}</section></div>;
}

export default function DesignDemo() {
  const [page, setPage] = useState('overview');
  const [range, setRange] = useState('week');
  const [selectedDay, setSelectedDay] = useState(27);
  const [completed, setCompleted] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [studyOpen, setStudyOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [toast, setToast] = useState('');
  const toastTimer = useRef(null);
  const notify = (message) => { clearTimeout(toastTimer.current); setToast(message); toastTimer.current = setTimeout(() => setToast(''), 2800); };

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setCommandOpen(true); }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n') { event.preventDefault(); setPage('new'); }
      if (event.key === 'Escape') { setCommandOpen(false); setStudyOpen(false); setNotificationsOpen(false); if (page === 'new') setPage('overview'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [page]);

  const currentTitle = useMemo(() => navItems.find((item) => item.id === page)?.label || '新建学习计划', [page]);
  return <div className={`demo-app ${collapsed ? 'sidebar-collapsed' : ''}`}>
    <Sidebar page={page} setPage={setPage} collapsed={collapsed} setCollapsed={setCollapsed} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />
    <main className="demo-main">
      <div className="demo-topbar"><div className="breadcrumb"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)}><Menu size={19} /></button><span>LearningMaster</span><ChevronRight size={13} /><strong>{currentTitle}</strong></div><div className="topbar-actions"><span className="demo-badge">DESIGN DEMO</span><button className="search-trigger" onClick={() => setCommandOpen(true)}><Search size={15} /><span>搜索</span><kbd><Command size={11} /> K</kbd></button><div className="notification-wrap"><button className="icon-button notification-button" onClick={() => setNotificationsOpen(!notificationsOpen)} aria-label="通知"><Bell size={18} /><i /></button>{notificationsOpen && <div className="notification-popover"><strong>通知</strong><div><span className="notification-icon"><Flame size={16} /></span><p><b>连续学习 12 天</b><small>今天也别忘了给自己留 30 分钟。</small></p></div><div><span className="notification-icon"><CalendarDays size={16} /></span><p><b>今晚 20:00 · 整理笔记</b><small>来自「深度学习基础」的日程。</small></p></div></div>}</div><span className="avatar small">V</span></div></div>
      {page === 'overview' && <Overview range={range} setRange={setRange} selectedDay={selectedDay} setSelectedDay={setSelectedDay} completed={completed} onStudy={() => setStudyOpen(true)} onNewPlan={() => setPage('new')} onNavigate={setPage} notify={notify} />}
      {page === 'plans' && <PlansPage onStudy={() => setStudyOpen(true)} onNewPlan={() => setPage('new')} />}
      {page === 'notes' && <NotesPage />}
      {page === 'stats' && <StatsPage range={range} setRange={setRange} />}
      {page === 'new' && <NewPlanModal onClose={() => setPage('overview')} notify={notify} />}
    </main>
    {studyOpen && <StudyDrawer onClose={() => setStudyOpen(false)} completed={completed} setCompleted={setCompleted} notify={notify} />}
    {commandOpen && <CommandMenu onClose={() => setCommandOpen(false)} setPage={setPage} />}
    {toast && <div className="demo-toast"><CheckCircle2 size={17} />{toast}</div>}
  </div>;
}
