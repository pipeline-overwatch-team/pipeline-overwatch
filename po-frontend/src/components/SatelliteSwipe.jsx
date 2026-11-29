import React, { useRef } from 'react';
import { ChevronsLeftRight } from 'lucide-react';

const KEY_STEPS = {
  ArrowLeft: -5,
  ArrowDown: -5,
  ArrowRight: 5,
  ArrowUp: 5,
  PageDown: -20,
  PageUp: 20,
};

export default function SatelliteSwipe({ leftLabel, rightLabel, label = 'Satellite comparison divider', position, onPositionChange }) {
  const canvas = useRef(null);
  const drag = useRef(null);

  const startDrag = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    const { left, width } = canvas.current.getBoundingClientRect();
    if (!width) return;
    drag.current = {
      id: event.pointerId,
      offset: event.clientX - left - width * position / 100,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });
    event.preventDefault();
  };

  const moveDivider = (event) => {
    if (drag.current?.id !== event.pointerId) return;
    const { left, right, width } = canvas.current.getBoundingClientRect();
    if (!width) return;
    const next = event.clientX <= left ? 0 : event.clientX >= right ? 100 :
      (event.clientX - left - drag.current.offset) / width * 100;
    onPositionChange(next);
  };

  const stopDrag = (event) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };

  const moveWithKeyboard = (event) => {
    if (event.key === 'Home') onPositionChange(0);
    else if (event.key === 'End') onPositionChange(100);
    else if (Object.hasOwn(KEY_STEPS, event.key)) onPositionChange(position + KEY_STEPS[event.key]);
    else return;
    event.preventDefault();
  };

  return (
    <div ref={canvas} className="satellite-swipe" style={{ '--swipe-position': `${position}%` }}>
      <div className="satellite-swipe-line" />
      {position >= 10 && <span className="satellite-swipe-year satellite-swipe-year-left">{leftLabel}</span>}
      {position <= 90 && <span className="satellite-swipe-year satellite-swipe-year-right">{rightLabel}</span>}
      <div
        className="satellite-swipe-handle"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(position)}
        aria-valuetext={`${Math.round(position)}% left imagery · ${leftLabel}`}
        onPointerDown={startDrag}
        onPointerMove={moveDivider}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        onLostPointerCapture={stopDrag}
        onKeyDown={moveWithKeyboard}
      >
        <ChevronsLeftRight size={20} aria-hidden="true" />
      </div>
    </div>
  );
}
