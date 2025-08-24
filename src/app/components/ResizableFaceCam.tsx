'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import FaceEmotionCam from './FaceEmotionCam';
import type { Mood } from '@/app/lib/mood';

type Props = {
  initialVh?: number; // default 20
  minPx?: number;     // default 120
  maxVh?: number;     // default 70
  onStableMood?: (mood: Mood | null) => void;
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const ResizableFaceCam = ({
  initialVh = 20,
  minPx = 120,
  maxVh = 70,
  onStableMood,
}: Props) => {
  const [sizePx, setSizePx] = useState<number>(200);
  const baseRef = useRef<{ startSize: number; startX: number; startY: number } | null>(null);

  const maxPx = useMemo(() => {
    if (typeof window === 'undefined') return 600;
    const vh = (window.innerHeight * maxVh) / 100;
    const vw = window.innerWidth * 0.9; // keep some margin
    return Math.max(minPx, Math.min(vh, vw));
  }, [maxVh, minPx]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initialPx = Math.round((window.innerHeight * initialVh) / 100);
    setSizePx(clamp(initialPx, minPx, maxPx));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resize handlers (bottom-right corner)
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    baseRef.current = { startSize: sizePx, startX: e.clientX, startY: e.clientY };
    // disable selection while resizing
    document.body.style.userSelect = 'none';
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!baseRef.current) return;
    const dx = e.clientX - baseRef.current.startX;
    const dy = e.clientY - baseRef.current.startY;
    // grow by the larger of dx/dy to keep square feel
    const delta = Math.max(dx, dy);
    const next = clamp(baseRef.current.startSize + delta, minPx, maxPx);
    setSizePx(next);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.releasePointerCapture(e.pointerId);
    baseRef.current = null;
    document.body.style.userSelect = '';
  };

  return (
    <div
        className="relative mx-auto"
        style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
    >
        <div className="w-full h-full overflow-hidden rounded-2xl border border-white/15 bg-white/10 backdrop-blur shadow-[0_10px_40px_rgba(0,0,0,0.25)]">
        <FaceEmotionCam onStableMood={onStableMood} />
        </div>
        <button
        aria-label="Resize camera"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className="absolute -bottom-2 -right-2 h-6 w-6 rounded-md bg-white/80 text-slate-900 shadow cursor-nwse-resize grid place-items-center"
        title="Drag to resize"
        >
        <span className="pointer-events-none select-none text-xs">↘</span>
        </button>
    </div>
    );
};

export default ResizableFaceCam;
