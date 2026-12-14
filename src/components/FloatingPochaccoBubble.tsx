import React, { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';

interface FloatingPochaccoBubbleProps {
  agentName: string;
  pendingReminderCount: number;
  isOpen: boolean;
  isReminding: boolean;
  onToggle: () => void;
}

export const FloatingPochaccoBubble: React.FC<FloatingPochaccoBubbleProps> = ({
  agentName,
  pendingReminderCount,
  isOpen,
  isReminding,
  onToggle,
}) => {
  const [pos, setPos] = useState({ x: 16, y: 180, side: 'right' as 'left' | 'right' });
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  useEffect(() => {
    const syncInitial = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setPos((prev) => ({
        x: prev.side === 'right' ? Math.max(12, w - 76) : 12,
        y: Math.min(Math.max(88, prev.y), Math.max(140, h - 170)),
        side: prev.side,
      }));
    };
    syncInitial();
    window.addEventListener('resize', syncInitial);
    return () => window.removeEventListener('resize', syncInitial);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 6) {
      dragRef.current.moved = true;
    }
    const maxX = Math.max(12, window.innerWidth - 76);
    const maxY = Math.max(120, window.innerHeight - 130);
    setPos((prev) => ({
      ...prev,
      x: Math.min(Math.max(8, dragRef.current.originX + dx), maxX),
      y: Math.min(Math.max(72, dragRef.current.originY + dy), maxY),
    }));
  };

  const handlePointerUp = () => {
    if (!dragRef.current.active) return;
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;

    if (!wasMoved) {
      onToggle();
      return;
    }

    // Magnetic snap to nearest left or right screen edge like Messenger Chat Heads
    const w = window.innerWidth;
    setPos((prev) => {
      const snapRight = prev.x + 32 >= w / 2;
      return {
        ...prev,
        side: snapRight ? 'right' : 'left',
        x: snapRight ? Math.max(12, w - 76) : 12,
      };
    });
  };

  return (
    <button
      type="button"
      className={`floating-bubble-head ${isOpen ? 'is-open' : ''} ${isReminding ? 'is-reminding' : ''}`}
      style={{
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      aria-label={`呼叫 ${agentName} 懸浮視窗`}
      title={`拖曳移動，點擊展開 ${agentName}`}
    >
      <span className="floating-bubble-ring" />
      <img
        src="./assets/pochacco-avatar.jpg"
        alt={agentName}
        className="floating-bubble-avatar"
        draggable={false}
      />
      <span className="floating-bubble-status" />
      {pendingReminderCount > 0 ? (
        <span className="floating-bubble-badge">{pendingReminderCount}</span>
      ) : (
        <span className="floating-bubble-spark">
          <Sparkles size={11} />
        </span>
      )}
    </button>
  );
};
