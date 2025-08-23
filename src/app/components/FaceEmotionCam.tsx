'use client';

import { useEffect, useRef, useState } from 'react';
import * as faceapi from 'face-api.js';
import * as tf from '@tensorflow/tfjs';
import type { Mood } from '@/app/lib/mood';

type FaceExpression =
  | 'neutral' | 'happy' | 'sad' | 'angry' | 'fearful' | 'disgusted' | 'surprised';

type EmotionScore = { emotion: FaceExpression; probability: number };

type Props = {
  onStableMood?: (mood: Mood) => void;
  minConfidence?: number; 
  stableMs?: number;      
};

const sortMap = (map?: Record<FaceExpression, number> | null): EmotionScore[] =>
  !map
    ? []
    : (Object.keys(map) as FaceExpression[])
        .map((k) => ({ emotion: k, probability: map[k] }))
        .sort((a, b) => b.probability - a.probability);

const smoothEMA = (
  prev: Record<FaceExpression, number> | null,
  current: faceapi.FaceExpressions | undefined,
  alpha = 0.5
): Record<FaceExpression, number> | null => {
  if (!current) return prev;
  const next: Record<FaceExpression, number> = {
    neutral: current.neutral ?? 0,
    happy: current.happy ?? 0,
    sad: current.sad ?? 0,
    angry: current.angry ?? 0,
    fearful: current.fearful ?? 0,
    disgusted: current.disgusted ?? 0,
    surprised: current.surprised ?? 0,
  };
  if (!prev) return next;
  (Object.keys(next) as FaceExpression[]).forEach((k) => {
    next[k] = alpha * next[k] + (1 - alpha) * prev[k];
  });
  return next;
};

const drawLabel = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string
) => {
  if (!text) return;
  ctx.save();
  ctx.font = '14px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  const padX = 6;
  const textW = ctx.measureText(text).width;
  const labelW = Math.ceil(textW + padX * 2);
  const labelH = 22;

  const lx = Math.max(0, Math.min(x, ctx.canvas.width - labelW));
  let ly = y + h + 6;
  if (ly + labelH > ctx.canvas.height) ly = Math.max(0, y - 6 - labelH);

  const r = 10;
  ctx.beginPath();
  ctx.moveTo(lx + r, ly);
  ctx.arcTo(lx + labelW, ly, lx + labelW, ly + labelH, r);
  ctx.arcTo(lx + labelW, ly + labelH, lx, ly + labelH, r);
  ctx.arcTo(lx, ly + labelH, lx, ly, r);
  ctx.arcTo(lx, ly, lx + labelW, ly, r);
  ctx.closePath();
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fill();

  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, lx + padX, ly + labelH / 2);
  ctx.restore();
};

const FaceEmotionCam = ({
  onStableMood,
  minConfidence = 0.8,
  stableMs = 1200,
}: Props) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [ready, setReady] = useState(false);
  const [dominant, setDominant] = useState<EmotionScore | null>(null);
  const [allEmotions, setAllEmotions] = useState<EmotionScore[]>([]);
  const [error, setError] = useState<string | null>(null);

  const runningRef = useRef(true);
  const rafRef = useRef<number | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const lastUIUpdateRef = useRef<number>(0);
  const emaRef = useRef<Record<FaceExpression, number> | null>(null);
  const inputSizeRef = useRef<number>(256);

  const stableMoodRef = useRef<FaceExpression | null>(null);
  const stableSinceRef = useRef<number>(0);

  useEffect(() => {
    runningRef.current = true;

    const loadModels = async () => {
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri('/models/tiny_face_detector'),
        faceapi.nets.faceExpressionNet.loadFromUri('/models/face_expression_model'),
      ]);
    };

    const init = async () => {
      try {
        await loadModels();

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const canvas = canvasRef.current;
        if (canvas && video) {
          const dpr = window.devicePixelRatio || 1;
          const w = video.videoWidth;
          const h = video.videoHeight;
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
          canvas.style.width = `${w}px`;
          canvas.style.height = `${h}px`;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctxRef.current = ctx;
          }
        }

        setReady(true);

        // warm up
        tf.engine().startScope();
        await faceapi
          .detectSingleFace(
            video,
            new faceapi.TinyFaceDetectorOptions({ inputSize: inputSizeRef.current, scoreThreshold: 0.5 })
          )
          .withFaceExpressions();
        tf.engine().endScope();

        let lastTs = performance.now();
        const uiIntervalMs = 100;

        const loop = async () => {
          if (!runningRef.current || !videoRef.current) return;

          const now = performance.now();

          tf.engine().startScope();
          const det = await faceapi
            .detectSingleFace(
              videoRef.current as HTMLVideoElement,
              new faceapi.TinyFaceDetectorOptions({ inputSize: inputSizeRef.current, scoreThreshold: 0.5 })
            )
            .withFaceExpressions();
          tf.engine().endScope();

          const ctx = ctxRef.current;
          const v = videoRef.current;
          if (ctx && v) {
            ctx.clearRect(0, 0, v.videoWidth, v.videoHeight);
            if (det?.detection) {
              const { x, y, width, height } = det.detection.box;
              const mx = v.videoWidth - (x + width); // mirror to match video
              ctx.lineWidth = 2;
              ctx.strokeStyle = '#00FF88';
              ctx.strokeRect(mx, y, width, height);

              emaRef.current = smoothEMA(emaRef.current, det.expressions, 0.5);
              const currentSorted = sortMap(emaRef.current);
              const currentTop = currentSorted[0];
              if (currentTop) {
                const label = `${currentTop.emotion} ${Math.round(currentTop.probability * 100)}%`;
                drawLabel(ctx, mx, y, width, height, label);
              }
            } else {
              emaRef.current = smoothEMA(emaRef.current, undefined, 0.5);
            }
          }

          const sortedForUI = sortMap(emaRef.current);
          if (now - lastUIUpdateRef.current >= uiIntervalMs) {
            lastUIUpdateRef.current = now;
            setAllEmotions(sortedForUI);
            setDominant(sortedForUI[0] ?? null);
          }

          // ---- stability detection (no API calls here) ----
          const top = sortedForUI[0];
          if (top && top.probability >= minConfidence) {
            if (top.emotion !== stableMoodRef.current) {
              stableMoodRef.current = top.emotion;
              stableSinceRef.current = Date.now();
            } else {
              const heldMs = Date.now() - stableSinceRef.current;
              if (heldMs >= stableMs && onStableMood) {
                onStableMood(top.emotion as Mood);
                // reset to avoid repeated firing for the same continuous hold
                stableMoodRef.current = null;
                stableSinceRef.current = 0;
              }
            }
          } else {
            stableMoodRef.current = null;
            stableSinceRef.current = 0;
          }

          // simple FPS-based resize
          const dt = now - lastTs;
          lastTs = now;
          const fps = 1000 / Math.max(1, dt);
          if (fps < 12 && inputSizeRef.current > 160) inputSizeRef.current -= 32;
          else if (fps > 24 && inputSizeRef.current < 320) inputSizeRef.current += 32;

          rafRef.current = requestAnimationFrame(loop);
        };

        const onVis = () => {
          if (document.hidden) {
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          } else if (!rafRef.current) {
            lastUIUpdateRef.current = 0;
            lastTs = performance.now();
            rafRef.current = requestAnimationFrame(loop);
          }
        };
        document.addEventListener('visibilitychange', onVis);
        rafRef.current = requestAnimationFrame(loop);

        return () => document.removeEventListener('visibilitychange', onVis);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unknown error');
      }
    };

    const cleanupPromise = init();

    return () => {
      runningRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      const tracks = (videoRef.current?.srcObject as MediaStream | null)?.getTracks();
      tracks?.forEach((t) => t.stop());
      void cleanupPromise;
    };
  }, [minConfidence, stableMs, onStableMood]);

  return (
    <div className="w-full max-w-[720px] mx-auto">
      <div className="relative">
        <video
          ref={videoRef}
          playsInline
          muted
          className="w-full rounded-xl bg-black"
          style={{ transform: 'scaleX(-1)' }}
        />
        <canvas
          ref={canvasRef}
          className="absolute left-0 top-0 w-full h-full pointer-events-none"
        />
      </div>

      <div className="mt-4 p-4 rounded-xl border bg-white/5 text-white">
        {error && <p className="text-red-300 text-sm">Error: {error}</p>}
        <p className="text-sm text-white/80">{ready ? 'Models ready' : 'Loading models…'}</p>
        <p className="mt-2 text-lg">
          Dominant emotion:{' '}
          <span className="font-semibold">
            {dominant ? `${dominant.emotion} (${(dominant.probability * 100).toFixed(0)}%)` : '—'}
          </span>
        </p>

        {allEmotions.length > 0 && (
          <ul className="mt-4 grid grid-cols-2 gap-1 text-sm">
            {allEmotions.map((e) => (
              <li key={e.emotion} className="flex justify-between">
                <span>{e.emotion}</span>
                <span>{(e.probability * 100).toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default FaceEmotionCam;
