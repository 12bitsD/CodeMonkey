import { useRef, useState } from "react";
import {
  clampScale,
  COMPACT_MIN_SCALE,
  COMPACT_SCALE,
  MIN_SCALE,
  SCALE_STEP,
} from "./diagramGeometry";

export function useDiagramPanZoom({ compact, canvasWidth, canvasHeight }) {
  const viewportRef = useRef(null);
  const dragRef = useRef(null);
  const pointersRef = useRef(new Map());
  const [scale, setScale] = useState(compact ? COMPACT_SCALE : 1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const minimumScale = compact ? COMPACT_MIN_SCALE : MIN_SCALE;

  const updateScale = (next) =>
    setScale((current) =>
      clampScale(
        typeof next === "function" ? next(current) : next,
        minimumScale,
      ),
    );

  const fitDiagram = () => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    const next = Math.min(
      (viewport.clientWidth - 24) / canvasWidth,
      (viewport.clientHeight - 24) / canvasHeight,
      1,
    );
    setOffset({ x: 0, y: 0 });
    updateScale(next || 1);
  };

  const resetDiagram = () => {
    setScale(compact ? COMPACT_SCALE : 1);
    setOffset({ x: 0, y: 0 });
  };

  const trackPointer = (event) => {
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    return [...pointersRef.current.values()];
  };

  const startDrag = (event) => {
    if (event.button !== 0) {
      return;
    }
    const points = trackPointer(event);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (points.length >= 2) {
      dragRef.current = {
        kind: "pinch",
        distance: Math.hypot(
          points[1].x - points[0].x,
          points[1].y - points[0].y,
        ),
        scale,
      };
      return;
    }
    dragRef.current = {
      kind: "pan",
      x: event.clientX,
      y: event.clientY,
      origin: offset,
    };
  };

  const moveDrag = (event) => {
    if (pointersRef.current.has(event.pointerId)) {
      trackPointer(event);
    }
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    const points = [...pointersRef.current.values()];
    if (drag.kind === "pinch" && points.length >= 2 && drag.distance > 0) {
      const distance = Math.hypot(
        points[1].x - points[0].x,
        points[1].y - points[0].y,
      );
      setScale(
        clampScale(drag.scale * (distance / drag.distance), minimumScale),
      );
      return;
    }
    if (drag.kind === "pan") {
      setOffset({
        x: drag.origin.x + event.clientX - drag.x,
        y: drag.origin.y + event.clientY - drag.y,
      });
    }
  };

  const stopDrag = (event) => {
    pointersRef.current.delete(event.pointerId);
    const remaining = [...pointersRef.current.values()];
    dragRef.current =
      remaining.length === 1
        ? {
            kind: "pan",
            x: remaining[0].x,
            y: remaining[0].y,
            origin: offset,
          }
        : null;
  };

  const handleWheel = (event) => {
    if (!event.ctrlKey && !event.metaKey) {
      return;
    }
    event.preventDefault();
    updateScale((value) =>
      value + (event.deltaY < 0 ? SCALE_STEP : -SCALE_STEP),
    );
  };

  return {
    viewportRef,
    scale,
    offset,
    updateScale,
    fitDiagram,
    resetDiagram,
    startDrag,
    moveDrag,
    stopDrag,
    handleWheel,
  };
}

