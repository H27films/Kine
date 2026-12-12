import React, { useEffect, useRef, useState } from 'react';

interface Props {
  onComplete: () => void;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOutCubic = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

const SplashScreen: React.FC<Props> = ({ onComplete }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [textOpacity, setTextOpacity] = useState(0);
  const [textScale, setTextScale] = useState(0.95);
  const [bgMix, setBgMix] = useState(0); // 0 = #fafafa, 1 = light #f2f2f2
  const [fadeOut, setFadeOut] = useState(false);
  const [reducedMotion] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  const completedRef = useRef(false);
  const skippingRef = useRef(false);

  const triggerExit = () => {
    if (completedRef.current || skippingRef.current) return;
    skippingRef.current = true;
    setFadeOut(true);
    window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete();
      }
    }, 520);
  };

  useEffect(() => {
    if (reducedMotion) {
      setBgMix(1);
      setTextOpacity(1);
      setTextScale(1);
      const t = window.setTimeout(() => triggerExit(), 950);
      return () => window.clearTimeout(t);
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const size = 360;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const start = performance.now();
    let rafId = 0;

    // Timeline (ms):
    // 0 - 200:     Single crisp black ring settles in
    // 200 - 2450:  Single ring rotates smoothly while fibrous abstract edges bloom and shimmer
    // 2350 - 2870: Single ring dissolves while KINÉ text fades in
    // 2870 - 3400: KINÉ text holds cleanly
    // 3400+:       Fade out splash screen to reveal dashboard
    const totalBeforeExit = 3400;

    const tick = (now: number) => {
      const t = now - start;

      const pSpin = easeInOutCubic((t - 160) / 2300);
      const pCorona = Math.sin(clamp01((t - 120) / 2350) * Math.PI);
      const pDissolve = easeInOutCubic((t - 2350) / 520);
      const pReveal = easeInOutCubic((t - 2450) / 480);

      setBgMix(pReveal);
      setTextOpacity(pReveal);
      setTextScale(lerp(0.95, 1, easeOutCubic((t - 2450) / 540)));

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const ringAlpha = 1 - pDissolve;
      if (ringAlpha > 0.01) {
        const cx = size / 2;
        const cy = size / 2;
        const baseR = 86 * (1 + pDissolve * 0.12);
        const startTilt = (38 * Math.PI) / 180;
        const spinSweep = (284 * Math.PI) / 180;
        const tilt = startTilt + pSpin * spinSweep;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.globalCompositeOperation = 'source-over';

        const steps = 140;
        const strandCount = 34;

        // Layered black & subtle ink-dispersion filament loops around the rotating circle
        for (let s = 0; s < strandCount; s++) {
          const norm = s / (strandCount - 1); // 0 -> 1
          const radialOffset = (norm - 0.5) * (7 + 30 * pCorona);
          const phase = t * 0.0024 + s * 0.73;

          let strokeColor: string;
          const distFromCore = Math.abs(norm - 0.5) * 2;
          if (distFromCore < 0.25) {
            const a = (0.24 + 0.32 * (1 - distFromCore * 4)) * ringAlpha;
            strokeColor = `rgba(18, 18, 22, ${a.toFixed(3)})`;
          } else if (s % 3 === 0) {
            const a = (0.06 + 0.16 * pCorona) * ringAlpha;
            strokeColor = `rgba(130, 74, 42, ${a.toFixed(3)})`;
          } else {
            const a = (0.07 + 0.18 * pCorona) * ringAlpha;
            strokeColor = `rgba(42, 74, 118, ${a.toFixed(3)})`;
          }

          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const idx = i % steps;
            const theta = (idx / steps) * Math.PI * 2;
            const ripple =
              Math.sin(theta * 5 + phase) * (1.1 + 5.2 * pCorona) +
              Math.cos(theta * 11 - phase * 1.3) * (0.55 + 2.6 * pCorona);

            const r = baseR + radialOffset + ripple * (0.4 + distFromCore);
            const px = Math.cos(theta) * r;
            const py = Math.sin(theta) * r;

            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = distFromCore < 0.22 ? 1.15 : 0.85;
          ctx.stroke();
        }

        // Crisp black core ring
        ctx.beginPath();
        ctx.arc(0, 0, baseR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(18, 18, 20, ${(0.92 * ringAlpha).toFixed(3)})`;
        ctx.lineWidth = 1.45;
        ctx.stroke();

        ctx.restore();
      }

      if (t < totalBeforeExit && !skippingRef.current) {
        rafId = requestAnimationFrame(tick);
      } else if (!skippingRef.current) {
        triggerExit();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  // Interpolate background smoothly from crisp whiter canvas (#fafafa) to home screen #f2f2f2
  const bgR = Math.round(lerp(250, 242, bgMix));
  const bgG = Math.round(lerp(250, 242, bgMix));
  const bgB = Math.round(lerp(250, 242, bgMix));

  return (
    <div
      onClick={triggerExit}
      role="presentation"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: `rgb(${bgR}, ${bgG}, ${bgB})`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: fadeOut ? 0 : 1,
        transition: 'opacity 0.52s cubic-bezier(0.16, 1, 0.3, 1)',
        pointerEvents: fadeOut ? 'none' : 'auto',
        overflow: 'hidden',
        cursor: 'pointer',
      }}
    >
      {/* Black ink fibrous rotating ring canvas */}
      {!reducedMotion && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            width: 360,
            height: 360,
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Home-screen KINÉ text wordmark */}
      <div
        style={{
          position: 'relative',
          opacity: textOpacity,
          transform: `scale(${textScale})`,
          willChange: 'opacity, transform',
        }}
      >
        <span
          style={{
            fontFamily: "'Archivo', sans-serif",
            fontSize: '20px',
            fontWeight: 530,
            fontStretch: '200%',
            letterSpacing: '0.8em',
            paddingLeft: '0.8em',
            lineHeight: '1',
            color: '#1a1a1a',
            textTransform: 'uppercase',
            display: 'inline-block',
          }}
        >
          KINÉ
        </span>
      </div>
    </div>
  );
};

export default SplashScreen;
