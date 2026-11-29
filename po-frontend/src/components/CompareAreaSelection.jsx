import React, { useEffect, useRef, useState } from 'react';

function rectangle(first, last) {
  return {
    left: Math.min(first.x, last.x),
    top: Math.min(first.y, last.y),
    width: Math.abs(first.x - last.x),
    height: Math.abs(first.y - last.y),
  };
}

export default function CompareAreaSelection({ onSelect, onCancel }) {
  const surface = useRef(null);
  const drag = useRef(null);
  const [box, setBox] = useState(null);

  useEffect(() => surface.current.focus({ preventScroll: true }), []);

  function point(event) {
    const { left, top, width, height } = surface.current.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(width, event.clientX - left)),
      y: Math.max(0, Math.min(height, event.clientY - top)),
    };
  }

  function startDrag(event) {
    if (!event.isPrimary || event.button !== 0) return;
    const start = point(event);
    drag.current = { id: event.pointerId, start };
    setBox(rectangle(start, start));
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event) {
    if (drag.current?.id === event.pointerId) setBox(rectangle(drag.current.start, point(event)));
  }

  function cancelDrag(event) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setBox(null);
  }

  function finishDrag(event) {
    if (drag.current?.id !== event.pointerId) return;
    const selected = rectangle(drag.current.start, point(event));
    cancelDrag(event);
    if (selected.width >= 20 && selected.height >= 20) onSelect(selected);
  }

  function handleKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const { clientWidth, clientHeight } = surface.current;
      const width = Math.min(clientWidth * 0.6, 480);
      const height = Math.min(clientHeight * 0.5, 300);
      onSelect({ left: (clientWidth - width) / 2, top: (clientHeight - height) / 2, width, height });
    }
  }

  return (
    <div
      ref={surface}
      className="compare-area-selection"
      tabIndex={0}
      aria-label="Satellite area selection. Drag a rectangle, or press Enter to compare the center of the map. Press Escape to cancel."
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={finishDrag}
      onPointerCancel={cancelDrag}
      onLostPointerCapture={cancelDrag}
      onKeyDown={handleKey}
    >
      {box && <div className="compare-area-box" style={box} />}
    </div>
  );
}
