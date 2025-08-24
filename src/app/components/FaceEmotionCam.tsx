'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as faceapi from 'face-api.js';
import * as tf from '@tensorflow/tfjs';
import type { Mood } from '@/app/lib/mood';

type FaceExpression =
  | 'neutral'
  | 'happy'
  | 'sad'
  | 'angry'
  | 'fearful'
  | 'disgusted'
  | 'surprised';

type EmotionScore = { emotion: FaceExpression; probability: number };

type Props = {
  onStableMood?: (mood: Mood | null) => void;
};

function sortExpressionsMap(
  map?: Record<FaceExpression, number> | null
): EmotionScore[] {
  if (!map) return [];
  return (Object.keys(map) as FaceExpression[])
    .map((k) => ({ emotion: k, probability: map[k] }))
    .sort((a, b) => b.probability - a.probability);
}

function smoothEMA(
  previous: Record<FaceExpression, number> | null,
  current: faceapi.FaceExpressions | undefined,
  alpha = 0.5
): Record<FaceExpression, number> | null {
  if (!current) return previous;
  const next: Record<FaceExpression, number> = {
    neutral: current.neutral ?? 0,
    happy: current.happy ?? 0,
    sad: current.sad ?? 0,
    angry: current.angry ?? 0,
    fearful: current.fearful ?? 0,
    disgusted: current.disgusted ?? 0,
    surprised: current.surprised ?? 0,
  };
  if (!previous) return next;
  (Object.keys(next) as FaceExpression[]).forEach((k) => {
    next[k] = alpha * next[k] + (1 - alpha) * previous[k];
  });
  return next;
}

function drawLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string
) {
  if (!text) return;
  ctx.save();
  ctx.font = '14px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  const paddingX = 6;
  const metrics = ctx.measureText(text);
  const textWidth = metrics.width;
  const labelW = Math.ceil(textWidth + paddingX * 2);
  const labelH = 22;

  const lx = Math.max(0, Math.min(x, ctx.canvas.width - labelW));
  let ly = y + h + 6;
  if (ly + labelH > ctx.canvas.height) {
    ly = Math.max(0, y - 6 - labelH);
  }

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

  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, lx + paddingX, ly + labelH / 2);
  ctx.restore();
}

/** Map detection box (video px space) → displayed canvas space (cover + mirror). */
function mapBoxToDisplay(
  box: { x: number; y: number; width: number; height: number },
  videoW: number,
  videoH: number,
  canvasW: number,
  canvasH: number,
  mirror = true
) {
  const scale = Math.max(canvasW / videoW, canvasH / videoH);
  const dispVideoW = videoW * scale;
  const dispVideoH = videoH * scale;
  const offsetX = (canvasW - dispVideoW) / 2;
  const offsetY = (canvasH - dispVideoH) / 2;

  const w = box.width * scale;
  const h = box.height * scale;
  const xUnmirrored = offsetX + box.x * scale;
  const y = offsetY + box.y * scale;

  const x = mirror
    ? offsetX + (dispVideoW - (box.x + box.width) * scale)
    : xUnmirrored;

  return { x, y, width: w, height: h };
}

const FaceEmotionCam: React.FC<Props> = ({ onStableMood }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runningRef = useRef(true);
  const rafRef = useRef<number | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const emaRef = useRef<Record<FaceExpression, number> | null>(null);
  const inputSizeRef = useRef<number>(256);

  const lastTopRef = useRef<FaceExpression | null>(null);
  const lastTopSinceRef = useRef<number>(0);

  // keep a stable reference to the callback; avoids adding it to deps
  const onStableMoodRef = useRef<((m: Mood | null) => void) | undefined>(undefined);
  useEffect(() => {
    onStableMoodRef.current = onStableMood;
  }, [onStableMood]);

  const resizeCanvasToContainer = () => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, container.clientWidth);
    const ch = Math.max(1, container.clientHeight);

    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctxRef.current = ctx;
    }
  };

  useEffect(() => {
    runningRef.current = true;

    // snapshot the current nodes so cleanup doesn't read changed refs
    const containerEl = containerRef.current;
    const videoEl = videoRef.current;
    const canvasEl = canvasRef.current;

    // If nodes are missing, nothing to do
    if (!containerEl || !videoEl || !canvasEl) return;

    const resizeObserver = new ResizeObserver(() => resizeCanvasToContainer());
    resizeObserver.observe(containerEl);

    let localStream: MediaStream | null = null;
    let cancelled = false;

    async function loadModels() {
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri('/models/tiny_face_detector'),
        faceapi.nets.faceExpressionNet.loadFromUri('/models/face_expression_model'),
      ]);
    }

    async function init() {
      try {
        await loadModels();

        // NARROW the possibly-null refs for the entire function
        if (!videoEl || !canvasEl) {
          setError('Camera elements not mounted');
          return;
        }
        const videoElement: HTMLVideoElement = videoEl;
        const canvasElement: HTMLCanvasElement = canvasEl;

        // Camera
        localStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });

        videoElement.srcObject = localStream;

        await new Promise<void>((resolve) => {
          const onLoaded = () => resolve();
          videoElement.addEventListener('loadedmetadata', onLoaded, { once: true });
        });

        if (cancelled) return;

        resizeCanvasToContainer();
        await videoElement.play();
        setReady(true);

        // Warm up one pass
        tf.engine().startScope();
        await faceapi
          .detectSingleFace(
            videoElement,
            new faceapi.TinyFaceDetectorOptions({
              inputSize: inputSizeRef.current,
              scoreThreshold: 0.5,
            })
          )
          .withFaceExpressions();
        tf.engine().endScope();

        let lastTimestamp = performance.now();

        const loop = async () => {
          if (!runningRef.current) return;

          const videoW = videoElement.videoWidth || 0;
          const videoH = videoElement.videoHeight || 0;
          const canvasW = canvasElement.clientWidth;
          const canvasH = canvasElement.clientHeight;
          const ctx = ctxRef.current;

          if (!videoW || !videoH || !ctx) {
            rafRef.current = requestAnimationFrame(loop);
            return;
          }

          tf.engine().startScope();
          const detection = await faceapi
            .detectSingleFace(
              videoElement,
              new faceapi.TinyFaceDetectorOptions({
                inputSize: inputSizeRef.current,
                scoreThreshold: 0.5,
              })
            )
            .withFaceExpressions();
          tf.engine().endScope();

          ctx.clearRect(0, 0, canvasW, canvasH);

          if (detection?.detection) {
            const { x, y, width, height } = detection.detection.box;

            const mapped = mapBoxToDisplay(
              { x, y, width, height },
              videoW,
              videoH,
              canvasW,
              canvasH,
              true
            );

            ctx.lineWidth = 2;
            ctx.strokeStyle = '#00FF88';
            ctx.strokeRect(mapped.x, mapped.y, mapped.width, mapped.height);

            emaRef.current = smoothEMA(emaRef.current, detection.expressions, 0.5);
            const currentSorted = sortExpressionsMap(emaRef.current);
            const top = currentSorted[0];
            if (top) {
              const label = `${top.emotion} ${Math.round(top.probability * 100)}%`;
              drawLabel(ctx, mapped.x, mapped.y, mapped.width, mapped.height, label);

              const now = performance.now();
              if (lastTopRef.current === top.emotion) {
                if (now - lastTopSinceRef.current > 800 && top.probability >= 0.6) {
                  onStableMoodRef.current?.(top.emotion as Mood);
                }
              } else {
                lastTopRef.current = top.emotion;
                lastTopSinceRef.current = now;
              }
            }
          } else {
            emaRef.current = smoothEMA(emaRef.current, undefined, 0.5);
          }

          // Adaptive input size
          const now = performance.now();
          const dt = now - lastTimestamp;
          lastTimestamp = now;
          const fps = 1000 / Math.max(1, dt);
          if (fps < 12 && inputSizeRef.current > 160) inputSizeRef.current -= 32;
          else if (fps > 24 && inputSizeRef.current < 320) inputSizeRef.current += 32;

          rafRef.current = requestAnimationFrame(loop);
        };

        rafRef.current = requestAnimationFrame(loop);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Unknown error');
        }
      }
    }

    void init();

    return () => {
      cancelled = true;
      runningRef.current = false;

      if (rafRef.current) cancelAnimationFrame(rafRef.current);

      // Stop the exact stream we started
      localStream?.getTracks().forEach((t) => t.stop());

      // Disconnect the observer from the specific element we observed
      try {
        resizeObserver.unobserve(containerEl);
      } catch {
        // no-op
      }
      resizeObserver.disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={containerRef} className="w-full h-full relative overflow-hidden rounded-xl">
      <video
        ref={videoRef}
        playsInline
        muted
        className="absolute inset-0 w-full h-full rounded-xl bg-black"
        style={{ objectFit: 'cover', transform: 'scaleX(-1)' }}
      />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
      />
      {error && (
        <p className="absolute bottom-2 left-2 right-2 text-red-200 text-xs md:text-sm">
          Error: {error}
        </p>
      )}
      {!error && !ready && (
        <p className="absolute bottom-2 left-2 right-2 text-white/80 text-xs md:text-sm">
          Loading models…
        </p>
      )}
    </div>
  );
};

export default FaceEmotionCam;
