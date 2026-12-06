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

/** Polynomial smooth-minimum for organic circle-to-circle fusion */
function smin(a: number, b: number, k: number): number {
  if (k <= 0.001) return Math.min(a, b);
  const h = clamp01(0.5 + (0.5 * (b - a)) / k);
  return lerp(b, a, h) - k * h * (1 - h);
}

/**
 * Ray-march the radius r(theta) of the smooth-unioned twin circles centered at (-sep, 0) and (+sep, 0)
 * from the origin (0, 0). Gives an exact closed contour for any separation & blend factor.
 */
function sampleUnionContour(
  sep: number,
  baseR: number,
  blendK: number,
  steps: number
): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const ux = Math.cos(theta);
    const uy = Math.sin(theta);

    // Binary search along ray for SDF == 0
    let lo = 0;
    let hi = sep + baseR + blendK + 10;
    for (let it = 0; it < 14; it++) {
      const mid = (lo + hi) * 0.5;
      const px = ux * mid;
      const py = uy * mid;
      const d1 = Math.hypot(px - sep, py) - baseR;
      const d2 = Math.hypot(px + sep, py) - baseR;
      const d = smin(d1, d2, blendK);
      if (d < 0) lo = mid;
      else hi = mid;
    }
    const r = (lo + hi) * 0.5;
    pts.push({ x: ux * r, y: uy * r });
  }
  return pts;
}

const SplashScreen: React.FC<Props> = ({ onComplete }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [textOpacity, setTextOpacity] = useState(0);
  const [textScale, setTextScale] = useState(0.95);
  const [bgMix, setBgMix] = useState(0); // 0 = obsidian #08080a, 1 = light #f2f2f2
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
    // 0 - 380:     Two tangential luminous rings
    // 380 - 1550:  Iridescent fibrous merge (twin rings -> peanut fusion -> single eclipse ring)
    // 1550 - 2050: Single glowing ring pulses & dissolves
    // 1950 - 2550: Background cross-fades to #f2f2f2 while KINÉ text fades in
    // 2550 - 3200: KINÉ text holds cleanly
    // 3200+:       Fade out splash screen to reveal dashboard
    const totalBeforeExit = 3200;

    const tick = (now: number) => {
      const t = now - start;

      const pMerge = easeInOutCubic((t - 350) / 1200);
      const pCorona = Math.sin(clamp01((t - 280) / 1700) * Math.PI);
      const pDissolve = easeInOutCubic((t - 1820) / 620);
      const pReveal = easeInOutCubic((t - 1960) / 560);

      setBgMix(pReveal);
      setTextOpacity(pReveal);
      setTextScale(lerp(0.95, 1, easeOutCubic((t - 1960) / 620)));

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const ringAlpha = 1 - pDissolve;
      if (ringAlpha > 0.01) {
        const cx = size / 2;
        const cy = size / 2;

        // Separation goes from tangential (sep = baseR) -> fused (sep = 0)
        const baseR = lerp(66, 94, pMerge) * (1 + pDissolve * 0.14);
        const sep = lerp(baseR * 0.99, 0, pMerge);
        const blendK = lerp(2, 42, Math.sin(pMerge * Math.PI)) * (1 - pMerge * 0.4);
        const tilt = lerp(-0.22, 0.08, pMerge);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.globalCompositeOperation = 'lighter';

        const steps = 140;
        const baseContour = sampleUnionContour(sep, baseR, blendK, steps);

        // Draw layered chromatic iridescent filament loops around the fused contour
        const strandCount = 34;
        for (let s = 0; s < strandCount; s++) {
          const norm = s / (strandCount - 1); // 0 -> 1
          const radialOffset = (norm - 0.5) * (6 + 34 * pCorona);
          const phase = t * 0.0022 + s * 0.73;

          // Color dispersion: amber-copper outer, ice-blue mid, crisp pearl-white core
          let strokeColor: string;
          const distFromCore = Math.abs(norm - 0.5) * 2;
          if (distFromCore < 0.25) {
            const a = (0.28 + 0.35 * (1 - distFromCore * 4)) * ringAlpha;
            strokeColor = `rgba(242, 246, 255, ${a.toFixed(3)})`;
          } else if (s % 3 === 0) {
            const a = (0.06 + 0.18 * pCorona) * ringAlpha;
            strokeColor = `rgba(236, 138, 76, ${a.toFixed(3)})`; // warm copper/amber
          } else {
            const a = (0.07 + 0.2 * pCorona) * ringAlpha;
            strokeColor = `rgba(110, 175, 255, ${a.toFixed(3)})`; // cool cyan/cobalt
          }

          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const idx = i % steps;
            const p = baseContour[idx];
            const theta = (idx / steps) * Math.PI * 2;
            const len = Math.hypot(p.x, p.y) || 1;
            const nx = p.x / len;
            const ny = p.y / len;

            // Fine silky wave ripples along the membrane
            const ripple =
              Math.sin(theta * 5 + phase) * (1.2 + 5.5 * pCorona) +
              Math.cos(theta * 11 - phase * 1.3) * (0.6 + 2.8 * pCorona);

            const px = p.x + nx * (radialOffset + ripple * (0.4 + distFromCore));
            const py = p.y + ny * (radialOffset + ripple * (0.4 + distFromCore));

            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = distFromCore < 0.22 ? 1.15 : 0.85;
          ctx.stroke();
        }

        // Draw internal fibrous bridge arcs during the twin-circle fusion phase
        if (pCorona > 0.08 && sep > 4) {
          const arcCount = 14;
          for (let a = 0; a < arcCount; a++) {
            const k = (a / (arcCount - 1)) * 2 - 1; // -1 to 1
            const bend = k * sep * 0.9;
            const spanY = baseR * 0.92;
            const isWarm = a % 2 === 0;
            ctx.beginPath();
            ctx.moveTo(-sep * 0.12, -spanY);
            ctx.quadraticCurveTo(bend, 0, sep * 0.12, spanY);
            ctx.strokeStyle = isWarm
              ? `rgba(230, 145, 90, ${(0.12 * pCorona * ringAlpha).toFixed(3)})`
              : `rgba(130, 185, 255, ${(0.14 * pCorona * ringAlpha).toFixed(3)})`;
            ctx.lineWidth = 0.9;
            ctx.stroke();
          }
        }

        // Crisp luminous core contour (matches frames 00:01 and 00:03)
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const p = baseContour[i % steps];
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.88 * ringAlpha).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Twin tangential circle inner rims at start (dissolve as the circles fuse)
        const twinSeamAlpha = (1 - clamp01(pMerge / 0.38)) * ringAlpha;
        if (twinSeamAlpha > 0.02) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${(0.78 * twinSeamAlpha).toFixed(3)})`;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(-sep, 0, baseR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(sep, 0, baseR, 0, Math.PI * 2);
          ctx.stroke();
        }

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

  // Interpolate background smoothly from deep obsidian (#08080a) to home screen #f2f2f2
  const bgR = Math.round(lerp(8, 242, bgMix));
  const bgG = Math.round(lerp(8, 242, bgMix));
  const bgB = Math.round(lerp(10, 242, bgMix));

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
      {/* Luminous iridescent merging circles canvas */}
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
