import { useEffect, useRef } from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import './MermaidDiagram.css';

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

function fitSvgToContent(container) {
  const svg = container.querySelector('svg');
  if (!svg || typeof svg.getBBox !== 'function') return;
  try {
    const bounds = svg.getBBox();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const padding = 24;
    svg.setAttribute(
      'viewBox',
      `${bounds.x - padding} ${bounds.y - padding} ${bounds.width + padding * 2} ${bounds.height + padding * 2}`,
    );
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  } catch {
    // Keep Mermaid's original viewBox when the browser cannot measure the SVG.
  }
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
          fitSvgToContent(ref.current);
        });
    }).catch(displayFailure);

    return () => { cancelled = true; };
  }, [code, t]);

  return <div ref={ref} className="mermaid-diagram my-3 overflow-x-auto rounded-lg border border-zinc-200" />;
}
