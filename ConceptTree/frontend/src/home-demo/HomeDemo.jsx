import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp, BookOpen, Check, CheckCircle2, ChevronDown, ChevronRight,
  Circle, FileText, Home, Menu, MoreHorizontal, PanelLeftClose,
  Plus, Search, Target, X,
} from 'lucide-react';
import learningMapIllustration from '../assets/illustrations/learning-map.jpg';

const initialPlans = [
  { id: 1, title: '深度学习基础', description: '从神经网络到反向传播', status: '进行中', progress: 80, count: '16 / 20', updated: '今天 09:42', color: 'green' },
  { id: 2, title: '大模型原理', description: 'Transformer 与注意力机制', status: '进行中', progress: 45, count: '9 / 20', updated: '昨天', color: 'brown' },
  { id: 3, title: 'Python 进阶', description: '装饰器、迭代器与并发', status: '已暂停', progress: 62, count: '13 / 21', updated: '3 天前', color: 'blue' },
];

const suggestions = ['理解反向传播', '用 Python 做数据分析', '探索 Transformer'];

function Sidebar({ open, setOpen, collapsed, setCollapsed, onNew, notify }) {
  return <>
    {open && <button className="v2-scrim" aria-label="关闭导航" onClick={() => setOpen(false)} />}
    <aside className={`v2-sidebar ${collapsed ? 'collapsed' : ''} ${open ? 'mobile-open' : ''}`}>
      <div className="v2-workspace">
        <button className="v2-workspace-button"><span className="v2-logo"><i /><i /><i /></span><span className="v2-sidebar-label">Victor 的工作区</span><ChevronDown size={13} /></button>
        <button className="v2-icon v2-collapse" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? '展开侧栏' : '收起侧栏'}><PanelLeftClose size={16} /></button>
        <button className="v2-icon v2-mobile-close" onClick={() => setOpen(false)} aria-label="关闭导航"><X size={17} /></button>
      </div>
      <button className="v2-search" onClick={() => notify('可使用 Ctrl / ⌘ + K 快速搜索')}><Search size={16} /><span className="v2-sidebar-label">搜索</span><kbd>⌘ K</kbd></button>
      <nav className="v2-nav" aria-label="产品导航">
        <button className="active"><Home size={16} /><span className="v2-sidebar-label">首页</span></button>
        <button onClick={onNew}><Plus size={16} /><span className="v2-sidebar-label">新建学习计划</span></button>
        <button onClick={() => notify('我的学习：正式版将保留现有页面')}><BookOpen size={16} /><span className="v2-sidebar-label">我的学习</span></button>
        <button onClick={() => notify('学习笔记：正式版将保留现有页面')}><FileText size={16} /><span className="v2-sidebar-label">学习笔记</span></button>
      </nav>
      <div className="v2-recent">
        <p className="v2-sidebar-label">最近学习</p>
        {initialPlans.map(plan => <button key={plan.id} onClick={() => notify(`已选择「${plan.title}」`)}><span className={`v2-page-icon ${plan.color}`}><FileText size={13} /></span><span className="v2-sidebar-label">{plan.title}</span></button>)}
      </div>
      <div className="v2-sidebar-footer">
        <button><span className="v2-avatar">V</span><span className="v2-sidebar-label"><strong>Victor</strong><small>个人工作区</small></span><MoreHorizontal size={16} /></button>
      </div>
    </aside>
  </>;
}

function PlanRow({ plan, onClick }) {
  return <button className="v2-plan-row" onClick={onClick}>
    <span className={`v2-plan-document ${plan.color}`}><FileText size={17} strokeWidth={1.6} /></span>
    <span className="v2-plan-main"><strong>{plan.title}</strong><small>{plan.description}</small></span>
    <span className={`v2-plan-status ${plan.status === '已暂停' ? 'paused' : ''}`}><i />{plan.status}</span>
    <span className="v2-plan-progress"><span><i style={{ width: `${plan.progress}%` }} /></span><small>{plan.count}</small></span>
    <span className="v2-plan-updated">{plan.updated}</span>
    <ChevronRight className="v2-row-arrow" size={15} />
  </button>;
}

function PlanPreview({ plan, onClose, notify }) {
  return <div className="v2-drawer-layer">
    <button className="v2-drawer-backdrop" onClick={onClose} aria-label="关闭计划预览" />
    <aside className="v2-plan-preview">
      <header><span className={`v2-preview-icon ${plan.color}`}><FileText size={21} /></span><button className="v2-icon" onClick={onClose} aria-label="关闭"><X size={18} /></button></header>
      <p className="v2-overline">学习计划</p><h2>{plan.title}</h2><p className="v2-preview-description">{plan.description}</p>
      <div className="v2-property"><span>状态</span><strong>{plan.status}</strong></div>
      <div className="v2-property"><span>最近学习</span><strong>{plan.updated}</strong></div>
      <div className="v2-property"><span>学习进度</span><strong>{plan.count} 个节点</strong></div>
      <div className="v2-preview-progress"><span><i style={{ width: `${plan.progress}%` }} /></span><strong>{plan.progress}%</strong></div>
      <hr />
      <h3>下一步</h3><button className="v2-next-lesson" onClick={() => notify('正式版将跳转到对应知识节点')}><span><Circle size={16} /><span><strong>反向传播与链式法则</strong><small>建议学习 35 分钟</small></span></span><ChevronRight size={16} /></button>
      <button className="v2-dark-button" onClick={() => notify('正式版将打开完整知识图谱')}>打开知识图谱<ArrowUp size={16} /></button>
      <p className="v2-demo-note">V2 交互原型 · 不连接真实数据</p>
    </aside>
  </div>;
}

export default function HomeDemo() {
  const [goal, setGoal] = useState('');
  const [purpose, setPurpose] = useState('建立完整知识结构');
  const [purposeOpen, setPurposeOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [plans, setPlans] = useState(initialPlans);
  const [filter, setFilter] = useState('全部');
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [toast, setToast] = useState('');
  const inputRef = useRef(null);
  const toastTimer = useRef(null);
  const notify = message => { clearTimeout(toastTimer.current); setToast(message); toastTimer.current = setTimeout(() => setToast(''), 2600); };
  const startNew = () => { setReviewing(false); setGenerating(false); setGoal(''); inputRef.current?.focus(); };
  const generate = () => {
    setGenerating(true);
    setTimeout(() => {
      const title = goal.replace(/^我想/, '').replace(/^学习/, '').trim() || '新的学习计划';
      setPlans(prev => [{ id: Date.now(), title: title.slice(0, 24), description: '根据你的目标生成的个性化路径', status: '进行中', progress: 0, count: '0 / 12', updated: '刚刚', color: 'green' }, ...prev]);
      setGenerating(false); setReviewing(false); setGoal(''); notify('学习计划已添加到最近学习（Demo）');
    }, 1100);
  };

  useEffect(() => {
    const onKey = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setCommandOpen(true); }
      if (event.key === 'Escape') { setCommandOpen(false); setPurposeOpen(false); setSelectedPlan(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const visiblePlans = plans.filter(plan => filter === '全部' || plan.status === filter);
  return <div className={`v2-app ${collapsed ? 'sidebar-collapsed' : ''}`}>
    <Sidebar open={mobileOpen} setOpen={setMobileOpen} collapsed={collapsed} setCollapsed={setCollapsed} onNew={startNew} notify={notify} />
    <main className="v2-main">
      <header className="v2-topbar">
        <div><button className="v2-icon v2-mobile-menu" onClick={() => setMobileOpen(true)} aria-label="打开导航"><Menu size={18} /></button><span>首页</span><span className="v2-demo-label">首页设计 V2 · 交互原型</span></div>
        <div><button className="v2-top-search" onClick={() => setCommandOpen(true)}><Search size={15} /><span>搜索</span><kbd>⌘ K</kbd></button><button className="v2-avatar">V</button></div>
      </header>

      <div className="v2-document">
        <section className="v2-intro">
          <div className="v2-intro-copy">
            <p className="v2-overline">新学习计划</p>
            <h1>今天想学点什么？</h1>
            <p>告诉我你的目标和当前基础，我会把它整理成一条清晰的学习路径。</p>
          </div>
          <figure className="v2-intro-visual">
            <img src={learningMapIllustration} alt="由书本、便签与路径组成的学习地图" />
            <figcaption>把目标，慢慢连成路径。</figcaption>
          </figure>
        </section>

        <section className="v2-create-section" aria-label="创建学习计划">
          {!reviewing ? <div className="v2-composer">
            <textarea ref={inputRef} value={goal} onChange={event => setGoal(event.target.value)} placeholder="例如：我会 Python，但数学基础一般，想在四周内理解反向传播……" aria-label="学习目标" />
            <div className="v2-composer-footer">
              <div className="v2-purpose-wrap">
                <button className="v2-purpose-button" onClick={() => setPurposeOpen(!purposeOpen)}><Target size={14} />{purpose}<ChevronDown size={13} /></button>
                {purposeOpen && <div className="v2-purpose-menu">{['建立完整知识结构', '解决实际问题', '深入掌握并能运用'].map(item => <button key={item} onClick={() => { setPurpose(item); setPurposeOpen(false); }}><span>{item}</span>{purpose === item && <Check size={14} />}</button>)}</div>}
              </div>
              <button className="v2-send-button" disabled={!goal.trim()} onClick={() => setReviewing(true)} aria-label="分析学习目标"><ArrowUp size={18} /></button>
            </div>
          </div> : <div className="v2-review">
            <div className="v2-review-heading"><span><CheckCircle2 size={17} />目标已整理</span><button onClick={() => setReviewing(false)}>修改输入</button></div>
            <h2>{goal}</h2>
            <dl><div><dt>学习目的</dt><dd>{purpose}</dd></div><div><dt>路径形式</dt><dd>概念依赖图谱 · 渐进式学习</dd></div><div><dt>内容语言</dt><dd>中文</dd></div></dl>
            <div className="v2-review-actions"><button className="v2-plain-button" onClick={() => setReviewing(false)}>返回</button><button className="v2-dark-button" onClick={generate} disabled={generating}>{generating ? <span className="v2-spinner" /> : <Check size={15} />}{generating ? '正在生成学习路径…' : '确认并生成路径'}</button></div>
          </div>}
          {!reviewing && <div className="v2-suggestions"><span>可以试试</span>{suggestions.map(item => <button key={item} onClick={() => { setGoal(item); inputRef.current?.focus(); }}>{item}</button>)}</div>}
        </section>

        <section className="v2-continue">
          <span className="v2-continue-icon"><BookOpen size={18} strokeWidth={1.5} /></span>
          <div><p>接着上次继续</p><h2>反向传播与链式法则</h2><span>深度学习基础 · 约 35 分钟</span></div>
          <button onClick={() => setSelectedPlan(plans[0])}>继续学习<ArrowUp size={15} /></button>
        </section>

        <section className="v2-plans-section">
          <div className="v2-section-heading"><div><h2>最近学习</h2><span>{plans.length} 个学习计划</span></div><div className="v2-filter">{['全部', '进行中', '已暂停'].map(item => <button className={filter === item ? 'active' : ''} key={item} onClick={() => setFilter(item)}>{item}</button>)}</div></div>
          <div className="v2-plan-list">{visiblePlans.map(plan => <PlanRow key={plan.id} plan={plan} onClick={() => setSelectedPlan(plan)} />)}</div>
          {visiblePlans.length === 0 && <div className="v2-empty">这个状态下还没有学习计划。</div>}
          <button className="v2-all-plans" onClick={() => notify('正式版将前往「我的学习」')}>查看全部学习计划<ArrowUp size={14} /></button>
        </section>
        <footer className="v2-document-footer"><span>LearningMaster</span><span>一个目标，一条清晰的路径。</span></footer>
      </div>
    </main>

    {selectedPlan && <PlanPreview plan={selectedPlan} onClose={() => setSelectedPlan(null)} notify={notify} />}
    {commandOpen && <div className="v2-command-layer"><button className="v2-command-backdrop" onClick={() => setCommandOpen(false)} aria-label="关闭搜索" /><section className="v2-command"><div><Search size={18} /><input autoFocus value={commandQuery} onChange={event => setCommandQuery(event.target.value)} placeholder="搜索学习计划或页面……" /><kbd>ESC</kbd></div><p>快速前往</p>{['新建学习计划', '我的学习', '学习笔记', '深度学习基础'].filter(item => item.includes(commandQuery)).map(item => <button key={item} onClick={() => { setCommandOpen(false); if (item === '新建学习计划') startNew(); else notify(`已选择「${item}」`); }}><FileText size={15} /><span>{item}</span><ChevronRight size={14} /></button>)}</section></div>}
    {toast && <div className="v2-toast"><CheckCircle2 size={16} />{toast}</div>}
  </div>;
}
