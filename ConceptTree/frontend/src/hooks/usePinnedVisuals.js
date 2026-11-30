import { useCallback, useEffect, useRef, useState } from "react";
import { readLocalCache, writeLocalCache } from "../services/localCache";
import { migratePinnedVisuals }
  from "../components/deep-learn/diagram/legacyMermaid";

export function usePinnedVisuals({ planId, nodeId }) {
  const [pinnedImages, setPinnedImages] = useState([]);
  const storageLoadedRef = useRef(false);
  const storageKey =
    planId && nodeId ? `deep-learn:pinned:${planId}:${nodeId}` : null;

  useEffect(() => {
    storageLoadedRef.current = false;
    if (!storageKey) {
      return;
    }
    const cached = readLocalCache(storageKey, []);
    setPinnedImages(migratePinnedVisuals(cached));
    storageLoadedRef.current = true;
  }, [storageKey]);

  useEffect(() => {
    if (storageKey && storageLoadedRef.current) {
      writeLocalCache(storageKey, pinnedImages);
    }
  }, [pinnedImages, storageKey]);

  const pinImage = useCallback((id, content, caption, kind = "image") => {
    setPinnedImages((prev) => {
      if (prev.some((item) => item.id === id)) {
        return prev;
      }
      const entry =
        kind === "diagram"
          ? { id, kind, content, caption }
          : { id, kind: "image", content, url: content, caption };
      return [...prev, entry];
    });
  }, []);

  const unpinImage = useCallback((id) => {
    setPinnedImages((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearPinned = useCallback(() => setPinnedImages([]), []);

  return { pinnedImages, pinImage, unpinImage, clearPinned };
}
