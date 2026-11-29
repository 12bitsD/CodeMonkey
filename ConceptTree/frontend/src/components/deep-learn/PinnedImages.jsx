import { useEffect, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import TeachingDiagram from './TeachingDiagram';
import { useLanguage } from '../../contexts/LanguageContext';

export default function PinnedImages({ pinned = [], onUnpin }) {
  const { t } = useLanguage();
  const [previewImage, setPreviewImage] = useState(null);

  useEffect(() => {
    if (!previewImage) {
      return undefined;
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setPreviewImage(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewImage]);

  if (pinned.length === 0) {
    return null;
  }

  const openPreview = (img) => setPreviewImage(img);
  const closePreview = () => setPreviewImage(null);

  const renderPinnedContent = (img, enlarged = false) => {
    if (img.kind === 'diagram' && img.content) {
      return <TeachingDiagram spec={img.content} compact={!enlarged} />;
    }
    const imageUrl = img.kind === 'image' ? img.content : img.url;
    if (imageUrl) {
      return (
        <img
          src={imageUrl}
          alt={img.caption || ''}
          className={enlarged ? 'max-h-[76vh] w-full object-contain' : 'w-full'}
        />
      );
    }
    return (
      <div className="p-6 text-center text-zinc-400 text-sm">
        {t('deep.image.loadFailed')}
      </div>
    );
  };

  return (
    <>
      <div className="px-4 pb-4 space-y-3 border-t border-zinc-100 pt-3">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-zinc-400">{t('deep.image.pinned')}</p>
        {pinned.map(img => (
          <div key={img.id} className="relative bg-zinc-50 rounded-xl overflow-hidden border border-zinc-200">
            {img.kind === 'diagram' ? renderPinnedContent(img) : (
              <div
                role="button"
                tabIndex={0}
                onClick={() => openPreview(img)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openPreview(img);
                  }
                }}
                className={
                  "group cursor-zoom-in outline-none focus-visible:ring-2 " +
                  "focus-visible:ring-amber-400 focus-visible:ring-offset-2"
                }
              >
                {renderPinnedContent(img)}
                <span
                  className={
                    "absolute bottom-2 right-2 rounded-full bg-white/85 " +
                    "p-1.5 " +
                    "text-zinc-600 opacity-0 shadow transition-opacity " +
                    "group-hover:opacity-100 group-focus-visible:opacity-100"
                  }
                >
                  <Maximize2 size={14} />
                </span>
              </div>
            )}
            {img.kind === 'diagram' && (
              <button
                type="button"
                aria-label={t('deep.image.openPreview')}
                onClick={() => openPreview(img)}
                className="absolute right-9 top-1.5 z-30 rounded-full bg-white/90 p-1 text-zinc-600 shadow hover:bg-white"
              >
                <Maximize2 size={14} />
              </button>
            )}
            <button
              type="button"
              aria-label={t('deep.image.unpin')}
              onClick={(event) => {
                event.stopPropagation();
                onUnpin(img.id);
              }}
              className="absolute top-1.5 right-1.5 z-30 p-1 rounded-full bg-white/80 hover:bg-white shadow"
            >
              <X size={14} />
            </button>
            {img.caption && (
              <p className="px-3 py-2 text-xs text-zinc-500">{img.caption}</p>
            )}
          </div>
        ))}
      </div>

      {previewImage && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-5"
          onClick={closePreview}
        >
          <div
            className="relative max-h-[88vh] w-full max-w-6xl overflow-auto rounded-xl bg-white p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              aria-label={t('deep.image.closePreview')}
              onClick={closePreview}
              className="absolute right-3 top-3 z-10 rounded-full bg-white/90 p-2 text-zinc-700 shadow hover:bg-white"
            >
              <X size={18} />
            </button>
            <div className="pt-6">
              {renderPinnedContent(previewImage, true)}
            </div>
            {previewImage.caption && (
              <p className="px-2 pt-3 text-sm text-zinc-600">
                {previewImage.caption}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
