import { useEffect, useRef } from 'react';
import { useLanguage } from '../../contexts/LanguageContext';

let mermaidPromise;
let uid = 0;

function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then(({ default: mermaid }) => {
      mermaid.initialize({
        startOnLoad: false,
        theme: 'neutral',
        securityLevel: 'loose',
        suppressErrorRendering: true,
      });
      mermaid.setParseErrorHandler?.(() => {});
      return mermaid;
    });
  }
  return mermaidPromise;
}

function removeLeakedMermaidErrors() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('.error-icon, .error-text').forEach(node => {
    const svg = node.closest('svg');
    if (!svg) return;
    const wrapper = svg.parentElement;
    if (wrapper?.parentElement === document.body) {
      wrapper.remove();
      return;
    }
    svg.remove();
  });
}

export default function MermaidDiagram({ code }) {
  const { t } = useLanguage();
  const ref = useRef(null);

  useEffect(() => {
    if (!ref.current || !code) return;
    let cancelled = false;
    const id = `mermaid-${++uid}`;
    const displayFailure = () => {
      if (!ref.current || cancelled) return;
      removeLeakedMermaidErrors();
      ref.current.replaceChildren();
      ref.current.textContent = t('deep.diagramFailed');
    };

    loadMermaid().then(mermaid => {
      if (cancelled || !ref.current) return null;
      ref.current.replaceChildren();
      return mermaid.parse(code, { suppressErrors: true })
        .then(parseResult => {
          if (!parseResult || cancelled) {
            displayFailure();
            return null;
          }
          return mermaid.render(id, code, ref.current);
        })
        .then(renderResult => {
          if (!renderResult || !ref.current || cancelled) return;
          removeLeakedMermaidErrors();
          ref.current.replaceChildren();
          ref.current.innerHTML = renderResult.svg;
        });
    }).catch(displayFailure);

    return () => { cancelled = true; };
  }, [code, t]);

  return <div ref={ref} className="my-3 overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-4" />;
}
