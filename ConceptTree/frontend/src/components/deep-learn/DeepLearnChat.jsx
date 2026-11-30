import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, FileText, List, Paperclip, Pin } from 'lucide-react';
import MarkdownContent from '../common/MarkdownContent';
import CommandBar from './CommandBar';
import DalleImage from './DalleImage';
import MermaidDiagram from './MermaidDiagram';
import { useLanguage } from '../../contexts/LanguageContext';

function getOutlineTitle(msg, index, t) {
  if (msg.kind === 'questions') return t('deep.outline.question', { count: index + 1 });
  if (msg.kind === 'assessment') return t('deep.outline.feedback', { count: index + 1 });
  if (msg.kind === 'mermaid') return t('deep.outline.diagram', { count: index + 1 });
  if (msg.kind === 'dalle_image') return t('deep.outline.image', { count: index + 1 });
  if (msg.kind !== 'text') return null;
  const lines = String(msg.content || '').split('\n').map(line => line.trim()).filter(Boolean);
  const heading = lines.find(line => /^#{1,4}\s+/.test(line) || /^[一二三四五六七八九十]+[、.]\s*/.test(line) || /^\d+[.、]\s*/.test(line));
  const fallback = heading || lines[0];
  return fallback ? fallback.replace(/^#{1,4}\s+/, '').replace(/\*\*/g, '').slice(0, 32) : null;
}

const MessageSpeaker = ({ children }) => <div className="deep-message-speaker"><span>{children}</span><i /></div>;

const DeepMessage = memo(function DeepMessage({ msg, isStreaming, onPinImage, registerRef, assessmentNumber }) {
  const { t } = useLanguage();
  if (msg.role === 'user') {
    return <section className="deep-user-message" ref={registerRef}><MessageSpeaker>{t('deep.userAnswer')}</MessageSpeaker><p>{msg.content}</p></section>;
  }
  if (msg.kind === 'text') {
    return <section className="deep-tutor-message" ref={registerRef}>
      <MessageSpeaker>{t('deep.aiReply')}</MessageSpeaker>
      <div className="deep-tutor-content">
        {isStreaming && !msg.content ? <div className="deep-pending-lines" aria-label={t('common.loading')}><i /><i /><i /></div> : <MarkdownContent content={msg.content} />}
      </div>
    </section>;
  }
  if (msg.kind === 'mermaid') {
    return <figure className="deep-media-message" ref={registerRef}><MermaidDiagram code={msg.content} /><button onClick={() => onPinImage?.(msg.id, `mermaid:${msg.content}`, t('deep.diagram'))} title={t('deep.pin')}><Pin size={14} />{t('deep.pin')}</button></figure>;
  }
  if (msg.kind === 'dalle_pending' || msg.kind === 'dalle_image') {
    return <div className="deep-media-message" ref={registerRef}><DalleImage id={msg.id} url={msg.kind === 'dalle_image' ? msg.content : null} reason={msg.reason} pending={msg.kind === 'dalle_pending'} onPin={onPinImage} /></div>;
  }
  if (msg.kind === 'questions') {
    return <section className="deep-question-card" ref={registerRef}><MessageSpeaker>{t('deep.answerPrompt')}</MessageSpeaker><ol>{msg.content.map((question, index) => <li key={index}><MarkdownContent content={question} /></li>)}</ol></section>;
  }
  if (msg.kind === 'assessment') {
    const assessment = msg.content || {};
    return <section className={`deep-assessment ${assessment.is_correct ? 'correct' : 'incorrect'}`} ref={registerRef}><MessageSpeaker>{t('deep.outline.feedback', { count: assessmentNumber })}</MessageSpeaker><div><strong>{assessment.is_correct ? '✓' : '!'}</strong><p>{assessment.explanation}</p>{assessment.feedback && <small>{assessment.feedback}</small>}</div></section>;
  }
  return null;
}, (previous, next) => previous.msg === next.msg && previous.isStreaming === next.isStreaming && previous.onPinImage === next.onPinImage && previous.assessmentNumber === next.assessmentNumber);

export default function DeepLearnChat({ messages, isStreaming, canSendMessage = true, uiFlags, onSendMessage, onSendCommand, onPinImage, nodeName, nodeWhy, isGeneratingNote = false, progressLabel = null }) {
  const { t } = useLanguage();
  const [input, setInput] = useState('');
  const [outlineOpen, setOutlineOpen] = useState(false);
  const scrollAreaRef = useRef(null);
  const messageRefs = useRef(new Map());
  const outlineItems = useMemo(() => messages.map((msg, index) => ({ id: msg.id, title: getOutlineTitle(msg, index, t) })).filter(item => item.title).slice(-10), [messages, t]);
  const { showCommands, showTestConfirm, showFailOptions } = uiFlags;
  const hasPendingAssistant = isStreaming && messages.some(msg => msg.role === 'assistant' && msg.kind === 'text' && !msg.content);

  useEffect(() => {
    const scrollArea = scrollAreaRef.current;
    if (!scrollArea) return;
    const remaining = scrollArea.scrollHeight - scrollArea.scrollTop - scrollArea.clientHeight;
    if (remaining < 240 || isStreaming) scrollArea.scrollTop = scrollArea.scrollHeight;
  }, [messages, isStreaming]);

  const scrollToMessage = id => {
    const scrollArea = scrollAreaRef.current;
    const element = messageRefs.current.get(id);
    if (!scrollArea || !element) return;
    scrollArea.scrollTo({ top: element.offsetTop - scrollArea.offsetTop - 12, behavior: 'smooth' });
    setOutlineOpen(false);
  };
  const handleSubmit = () => {
    const text = input.trim();
    if (!text || isStreaming || !canSendMessage) return;
    setInput('');
    onSendMessage(text);
  };

  return <div data-testid="deep-learn-chat" className="deep-chat-v2 relative flex h-full min-w-0 flex-col overflow-hidden">
    {outlineItems.length > 0 && <div className="deep-outline"><button aria-label={t('deep.outline.open')} onClick={() => setOutlineOpen(open => !open)}><List size={16} /></button>{outlineOpen && <div>{outlineItems.map(item => <button key={item.id} onClick={() => scrollToMessage(item.id)}>{item.title}</button>)}</div>}</div>}
    <div ref={scrollAreaRef} data-testid="deep-learn-scroll-area" className="deep-document-scroll min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div className="deep-message-document">
        <header className="deep-lesson-header">
          <div className="deep-lesson-heading"><p>{t('deep.title')}</p>{progressLabel && <span className="deep-session-progress">{progressLabel}</span>}</div>
          <h1>{nodeName}</h1>
          {nodeWhy && <blockquote><span>{t('deep.nodeWhy')}</span><p>{nodeWhy}</p></blockquote>}
        </header>
        {messages.map((msg, index) => <DeepMessage key={msg.id} msg={msg} isStreaming={isStreaming} onPinImage={onPinImage} assessmentNumber={messages.slice(0, index + 1).filter(message => message.kind === 'assessment').length} registerRef={element => element && messageRefs.current.set(msg.id, element)} />)}
        {isStreaming && !hasPendingAssistant && <section className="deep-tutor-message"><MessageSpeaker>{t('deep.aiReply')}</MessageSpeaker><div className="deep-pending-lines"><i /><i /><i /></div></section>}
        <div className="deep-document-end"><i /><span>{t('deep.title')}</span><i /></div>
      </div>
    </div>
    <div data-testid="deep-learn-composer" className="deep-response-area min-w-0">
      <div className="deep-response-inner">
        {isGeneratingNote && <div className="deep-note-generation" role="status"><FileText size={17} /><div><strong>{t('deep.note.generatingTitle')}</strong><p>{t('deep.note.generatingHelp')}</p></div></div>}
        {showTestConfirm && <div className="deep-command-callout"><p>{showTestConfirm.message}</p><CommandBar commands={showTestConfirm.commands} onCommand={onSendCommand} /></div>}
        {showFailOptions && <div className="deep-command-callout"><p>{showFailOptions.message}</p><CommandBar commands={showFailOptions.options.map(option => option.command)} labels={Object.fromEntries(showFailOptions.options.map(option => [option.command, option.label]))} onCommand={onSendCommand} /></div>}
        {showCommands && !showTestConfirm && !showFailOptions && <CommandBar commands={['continue', 'expand', 'skip', 'reteach']} onCommand={onSendCommand} />}
        <div className="deep-response-composer">
          <textarea value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); handleSubmit(); } }} disabled={isStreaming || !canSendMessage} placeholder={isGeneratingNote ? t('deep.note.generatingTitle') : isStreaming ? t('deep.input.thinking') : canSendMessage ? t('deep.input.answer') : t('deep.input.choose')} rows={2} aria-label={t('deep.input.answer')} />
          <div><span><Paperclip size={14} />Enter · Shift + Enter</span><button onClick={handleSubmit} disabled={isStreaming || !canSendMessage || !input.trim()} aria-label={t('deep.send')}><ArrowUp size={16} /></button></div>
        </div>
        {!showCommands && !showTestConfirm && !showFailOptions && <div className="deep-quick-commands"><span>{isGeneratingNote ? t('deep.note.generatingTitle') : isStreaming ? t('deep.input.thinking') : t('deep.quickActions')}</span><div><button disabled={isStreaming} onClick={() => onSendCommand('reteach')}>{t('deep.command.reteach')}</button><button disabled={isStreaming} onClick={() => onSendCommand('expand')}>{t('deep.command.expand')}</button><button disabled={isStreaming} onClick={() => onSendCommand('continue')}>{t('deep.command.continue')}</button></div></div>}
      </div>
    </div>
  </div>;
}
