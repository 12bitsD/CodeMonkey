import { useCallback, useEffect, useRef, useState } from "react";

const MIN_LEFT_WIDTH = 220;
const MAX_LEFT_WIDTH = 420;
const MIN_CENTER_WIDTH = 420;
const MIN_RIGHT_WIDTH = 320;
const MAX_RIGHT_WIDTH = 640;
const DEFAULT_LEFT_WIDTH = 288;
const DEFAULT_RIGHT_WIDTH = 440;
const DEFAULT_VIEWPORT_WIDTH = 1440;

const DEFAULT_WIDTHS = {
  left: DEFAULT_LEFT_WIDTH,
  right: DEFAULT_RIGHT_WIDTH,
};

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function getMaxWidth(side, widths, totalWidth) {
  if (side === "left") {
    const available = totalWidth - widths.right - MIN_CENTER_WIDTH;
    return Math.max(MIN_LEFT_WIDTH, Math.min(MAX_LEFT_WIDTH, available));
  }
  const available = totalWidth - widths.left - MIN_CENTER_WIDTH;
  return Math.max(MIN_RIGHT_WIDTH, Math.min(MAX_RIGHT_WIDTH, available));
}

export function useResizablePanes() {
  const layoutRef = useRef(null);
  const resizeRef = useRef(null);
  const [paneWidths, setPaneWidths] = useState(DEFAULT_WIDTHS);

  const startResize = useCallback((side, event) => {
    event.preventDefault();
    resizeRef.current = {
      side,
      pointerX: event.clientX,
      left: paneWidths.left,
      right: paneWidths.right,
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, [paneWidths]);

  const resetPaneWidths = useCallback(() => {
    setPaneWidths(DEFAULT_WIDTHS);
  }, []);

  useEffect(() => {
    const stopResize = () => {
      if (!resizeRef.current) {
        return;
      }
      resizeRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    const handleMouseMove = (event) => {
      const resize = resizeRef.current;
      if (!resize) {
        return;
      }
      const deltaX = event.clientX - resize.pointerX;
      const totalWidth =
        layoutRef.current?.getBoundingClientRect().width ||
        window.innerWidth ||
        DEFAULT_VIEWPORT_WIDTH;

      setPaneWidths((current) => {
        const baseWidths = { ...current, ...resize };
        const maxWidth = getMaxWidth(resize.side, baseWidths, totalWidth);
        if (resize.side === "left") {
          const left = clamp(resize.left + deltaX, MIN_LEFT_WIDTH, maxWidth);
          return { ...current, left };
        }
        const right = clamp(resize.right - deltaX, MIN_RIGHT_WIDTH, maxWidth);
        return { ...current, right };
      });
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", stopResize);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", stopResize);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, []);

  return { layoutRef, paneWidths, startResize, resetPaneWidths };
}
