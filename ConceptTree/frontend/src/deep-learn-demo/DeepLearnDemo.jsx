import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, ArrowUp, BookOpen, Check, CheckCircle2,
  ChevronRight, FileText, Link2, Menu, MessageSquare, MoreHorizontal,
  Paperclip, Pin, Plus, RotateCcw, Send, X,
} from 'lucide-react';

const concepts = [
  { title: '计算图与复合函数', duration: '约 20 分钟', eyebrow: '先建立表示方法', question: '为什么计算图能帮助我们理解复合函数？' },
  { title: '反向传播与链式法则', duration: '约 35 分钟', eyebrow: '从直觉开始', question: '用自己的话说说：梯度为什么能沿着计算图反向传播？' },
  { title: '梯度与参数更新', duration: '约 30 分钟', eyebrow: '连接学习过程', question: '得到梯度之后，网络参数为什么会朝着损失减小的方向更新？' },
  { title: '常见误区与小结', duration: '约 20 分钟', eyebrow: '检查自己的理解', question: '反向传播和梯度下降，分别解决了什么问题？' },
];

const tutorReplies = {
  answer: '你的理解抓住了重点：每个节点只需要处理自己的局部梯度。再补充一点——上游梯度会把“输出变化的影响”带回来，局部梯度则决定这份影响如何继续向前传递。',
  example: '可以把每个节点想象成驿站。驿站收到从下游送来的信，再按照自己负责的转换规则，把信分发给上游。信里写的不是结果，而是“结果对输入有多敏感”。',
  simple: '先不看公式。你只需要记住：正向传播负责算出结果，反向传播负责追问——如果输入改变一点点，结果会改变多少？',
};

function ConceptSidebar({ current, completed, onSelect, open, onClose, notify }) {
  return <>
    {open && <button className="dl-scrim" onClick={onClose} aria-label="关闭学习目录" />}
    <aside className={`dl-concepts ${open ? 'mobile-open' : ''}`}>
      <div className="dl-concepts-heading"><div><span>深度学习基础</span><strong>本章学习路径</strong></div><button className="dl-icon dl-mobile-close" onClick={onClose}><X size={17} /></button></div>
      <div className="dl-progress-copy"><span>本章进度</span><strong>{completed.size} / {concepts.length}</strong></div>
      <div className="dl-progress-track"><span style={{ width: `${completed.size / concepts.length * 100}%` }} /></div>
      <nav className="dl-concept-list" aria-label="本章概念">
        {concepts.map((concept, index) => <button key={concept.title} className={current === index ? 'active' : ''} onClick={() => { onSelect(index); onClose(); }}>
          <span className={`dl-concept-status ${completed.has(index) ? 'done' : ''}`}>{completed.has(index) ? <Check size={12} /> : <span>{String(index + 1).padStart(2, '0')}</span>}</span>
          <span><strong>{concept.title}</strong><small>{index === current ? '正在学习' : completed.has(index) ? '已完成' : concept.duration}</small></span>
        </button>)}
      </nav>
      <div className="dl-left-notes"><p>本章资料</p><button onClick={() => notify('已打开本章学习笔记')}><FileText size={15} /><span>我的学习笔记</span><ChevronRight size={14} /></button><button onClick={() => notify('已打开本章收藏内容')}><Pin size={14} /><span>收藏的图示</span><span className="dl-count">2</span></button></div>
      <button className="dl-restart" onClick={() => notify('正式版将提供重新开始确认')}><RotateCcw size={14} />重新开始本章</button>
    </aside>
  </>;
}

function ComputationDiagram({ pinned, onPin }) {
  return <figure className="dl-diagram">
    <div className="dl-diagram-top"><span>计算图 · 一个简单的例子</span><button className={pinned ? 'pinned' : ''} onClick={onPin}><Pin size={13} />{pinned ? '已收藏' : '收藏图示'}</button></div>
    <div className="dl-graph" aria-label="输入 x 经过节点 f 得到输出 y 的计算图">
      <div className="dl-graph-node"><small>输入</small><strong>x</strong></div><span className="dl-graph-arrow"><i />正向计算<ArrowRight size={16} /></span><div className="dl-graph-node function"><small>局部运算</small><strong>f</strong></div><span className="dl-graph-arrow"><i />得到结果<ArrowRight size={16} /></span><div className="dl-graph-node"><small>输出</small><strong>y</strong></div>
      <div className="dl-backward"><span>∂y / ∂x</span><i /><small>梯度沿原路返回</small></div>
    </div>
    <figcaption>先沿着箭头算出结果，再沿着反方向理解每个输入对结果的影响。</figcaption>
  </figure>;
}

function TutorBlock({ label = '学习导师', children, subtle = false }) {
  return <section className={`dl-tutor-block ${subtle ? 'subtle' : ''}`}><div className="dl-speaker"><span>{label}</span><i /></div><div className="dl-tutor-content">{children}</div></section>;
}

function RightPanel({ tab, setTab, notes, setNotes, saveState, setSaveState, pinned, open, onClose }) {
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!notes) { setSaveState('已保存'); return; }
    setSaveState('保存中…');
    const timer = setTimeout(() => setSaveState('已保存'), 650);
    return () => clearTimeout(timer);
  }, [notes, setSaveState]);
  return <>
    {open && <button className="dl-scrim dl-right-scrim" onClick={onClose} aria-label="关闭侧栏" />}
    <aside className={`dl-right-panel ${open ? 'mobile-open' : ''}`}>
      <div className="dl-right-tabs"><button className={tab === 'notes' ? 'active' : ''} onClick={() => setTab('notes')}>学习笔记</button><button className={tab === 'assistant' ? 'active' : ''} onClick={() => setTab('assistant')}>随时提问</button><button className="dl-icon dl-mobile-close" onClick={onClose}><X size={16} /></button></div>
      {tab === 'notes' ? <div className="dl-notes-panel">
        <div className="dl-notes-title"><span>反向传播</span><small>{saveState}</small></div>
        <textarea value={notes} onChange={event => setNotes(event.target.value)} aria-label="学习笔记" placeholder="用自己的话，记下最重要的理解……" />
        <div className="dl-note-prompt"><span>可以记下</span><button onClick={() => setNotes(value => `${value}${value ? '\n' : ''}正向传播计算结果，反向传播计算结果对输入的敏感程度。`)}>+ 一句话总结</button><button onClick={() => setNotes(value => `${value}${value ? '\n' : ''}我还不理解：局部梯度和全局梯度如何衔接？`)}>+ 我的疑问</button></div>
        <div className="dl-saved-resources"><h3>收藏内容</h3>{pinned ? <div className="dl-resource-row"><span className="dl-resource-thumb"><ArrowRight size={17} /></span><div><strong>计算图与梯度流向</strong><small>来自本节图示</small></div><Check size={14} /></div> : <p>收藏图示后，可以在这里快速回顾。</p>}<button><Link2 size={14} />添加学习资料<Plus size={13} /></button></div>
      </div> : <div className="dl-ask-panel">
        <div className="dl-ask-intro"><MessageSquare size={19} /><h3>有哪里没想明白？</h3><p>提问会携带当前概念，不需要重复描述背景。</p></div>
        {asked && <div className="dl-ask-thread"><span>你</span><p>{asked}</p><span>学习导师</span><p>先把你卡住的公式放到一边。我们可以从一个只有输入、一次运算和输出的例子开始，一步一步看梯度的流向。</p></div>}
        <div className="dl-ask-examples">{['局部梯度是什么？', '给我一个具体例子'].map(item => <button key={item} onClick={() => setQuestion(item)}>{item}</button>)}</div>
        <div className="dl-ask-composer"><textarea value={question} onChange={event => setQuestion(event.target.value)} placeholder="输入你的问题……" /><div><button><Paperclip size={15} /></button><button className="dl-send" disabled={!question.trim()} onClick={() => { setAsked(question); setQuestion(''); }}><ArrowUp size={16} /></button></div></div>
      </div>}
    </aside>
  </>;
}

export default function DeepLearnDemo() {
  const [current, setCurrent] = useState(1);
  const [completed, setCompleted] = useState(new Set([0]));
  const [answer, setAnswer] = useState('');
  const [conversation, setConversation] = useState([]);
  const [thinking, setThinking] = useState(false);
  const [rightTab, setRightTab] = useState('notes');
  const [notes, setNotes] = useState('链式法则的核心：把复杂的求导拆成一连串简单的局部求导。');
  const [saveState, setSaveState] = useState('已保存');
  const [pinned, setPinned] = useState(true);
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const [toast, setToast] = useState('');
  const responseRef = useRef(null);
  const toastTimer = useRef(null);
  const concept = concepts[current];
  const notify = message => { clearTimeout(toastTimer.current); setToast(message); toastTimer.current = setTimeout(() => setToast(''), 2400); };
  const selectConcept = index => { setCurrent(index); setConversation([]); setAnswer(''); };
  const sendResponse = (kind = 'answer', text = answer) => {
    if (!text.trim() || thinking) return;
    setThinking(true);
    const entry = { kind, text, reply: tutorReplies[kind] };
    setTimeout(() => {
      setConversation(prev => [...prev, entry]);
      if (kind === 'answer') { setCompleted(prev => new Set([...prev, current])); setAnswer(''); }
      setThinking(false);
      setTimeout(() => responseRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    }, 650);
  };

  return <div className="dl-app">
    <header className="dl-topbar">
      <div className="dl-top-left"><button className="dl-icon dl-back" onClick={() => notify('正式版将返回知识图谱')}><ArrowLeft size={17} /></button><button className="dl-icon dl-mobile-menu" onClick={() => setLeftOpen(true)}><Menu size={18} /></button><div className="dl-breadcrumb"><span>深度学习基础</span><ChevronRight size={12} /><strong>{concept.title}</strong></div><span className="dl-demo-badge">DEEP LEARN DEMO</span></div>
      <div className="dl-top-actions"><span className="dl-save-indicator"><i />{saveState}</span><button className="dl-notes-button" onClick={() => { setRightTab('notes'); setRightOpen(true); }}><FileText size={15} />笔记</button><button className="dl-icon"><MoreHorizontal size={18} /></button></div>
    </header>
    <div className="dl-workspace">
      <ConceptSidebar current={current} completed={completed} onSelect={selectConcept} open={leftOpen} onClose={() => setLeftOpen(false)} notify={notify} />
      <main className="dl-main">
        <div className="dl-document-scroll">
          <article className="dl-document">
            <header className="dl-lesson-header"><p>{concept.eyebrow}</p><h1>{concept.title}</h1><div><span><BookOpen size={14} />概念学习</span><span>{concept.duration}</span><span>第 {current + 1} 节，共 {concepts.length} 节</span></div></header>
            <blockquote className="dl-why"><span>为什么值得学</span><p>理解反向传播，不是为了记住一个公式，而是弄清楚神经网络究竟怎样从误差中学习。</p></blockquote>
            <section className="dl-lesson-section"><h2><span>01</span>先建立直觉</h2><p>一个神经网络可以看成许多简单运算的组合。正向传播时，输入依次经过这些运算，最后得到输出。</p><p>计算图把这件事画了出来：每个节点只负责一件事，每条边负责把结果交给下一步。</p><ComputationDiagram pinned={pinned} onPin={() => { setPinned(!pinned); notify(pinned ? '已取消收藏图示' : '图示已收藏到学习笔记'); }} /></section>
            <section className="dl-lesson-section"><h2><span>02</span>再理解梯度的方向</h2><p>当最终结果产生误差，我们需要知道每个中间变量应该承担多少影响。链式法则提供了一种方法：把每一小段影响依次相乘，沿着计算图送回去。</p><div className="dl-key-point"><strong>一句话理解</strong><p>正向传播计算结果，反向传播计算结果对输入的敏感程度。</p></div></section>
            <TutorBlock><p>现在先不用记公式。试着把“误差的来源”和“参数的更新”分开：反向传播只负责第一件事——找出每个变量对误差的影响。</p></TutorBlock>
            {conversation.map((entry, index) => <div className="dl-conversation" key={index} ref={index === conversation.length - 1 ? responseRef : null}>
              <section className="dl-user-answer"><div className="dl-speaker"><span>你的回答</span><i /></div><p>{entry.text}</p></section>
              <TutorBlock label={entry.kind === 'answer' ? '学习导师 · 反馈' : '学习导师 · 补充'}><p>{entry.reply}</p>{entry.kind === 'answer' && <div className="dl-feedback-note"><CheckCircle2 size={15} />这一节的核心直觉已经建立，可以继续向下。</div>}</TutorBlock>
            </div>)}
            <div className="dl-end-mark"><i /><span>本节学习</span><i /></div>
          </article>
        </div>
        <footer className="dl-response-area">
          <div className="dl-response-inner">
            <div className="dl-question"><span>检查一下理解</span><p>{concept.question}</p></div>
            <div className="dl-response-composer"><textarea value={answer} onChange={event => setAnswer(event.target.value)} placeholder="用自己的话回答，不需要追求标准表述……" aria-label="回答学习问题" /><div className="dl-response-bottom"><div><Paperclip size={15} /><span>Enter 发送 · Shift + Enter 换行</span></div><button className="dl-send" disabled={!answer.trim() || thinking} onClick={() => sendResponse()}>{thinking ? <span className="dl-spinner" /> : <Send size={15} />}</button></div></div>
            <div className="dl-command-row"><span>{thinking ? '导师正在阅读…' : '也可以这样继续'}</span><div><button disabled={thinking} onClick={() => sendResponse('simple', '这部分我没太理解，可以换个说法吗？')}>换个说法</button><button disabled={thinking} onClick={() => sendResponse('example', '可以给我一个具体例子吗？')}>举个例子</button><button disabled={thinking} onClick={() => { setCompleted(prev => new Set([...prev, current])); selectConcept((current + 1) % concepts.length); }}>继续下一节<ArrowRight size={13} /></button></div></div>
          </div>
        </footer>
      </main>
      <RightPanel tab={rightTab} setTab={setRightTab} notes={notes} setNotes={setNotes} saveState={saveState} setSaveState={setSaveState} pinned={pinned} open={rightOpen} onClose={() => setRightOpen(false)} />
    </div>
    {toast && <div className="dl-toast"><CheckCircle2 size={15} />{toast}</div>}
  </div>;
}
