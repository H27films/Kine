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
    // 0 - 240:     Single crisp black ring
    // 240 - 1140:  Diagonal split from high-left to down-right (+38 deg)
    // 1140 - 2280: Two clean black rings orbit +284 deg to the down-left / high-right axis (-38 deg)
    // 2280 - 3200: Merge back into 1 circle from down-left to high-right
    // 3160 - 3680: Single ring dissolves while KINÉ text fades in
    // 3680 - 4180: KINÉ text holds cleanly
    // 4180+:       Fade out splash screen to reveal dashboard
    const totalBeforeExit = 4180;

    const tick = (now: number) => {
      const t = now - start;

      const pSplit = easeInOutCubic((t - 240) / 900);
      const pMerge = easeInOutCubic((t - 2280) / 920);
      const twinFactor = clamp01(pSplit - pMerge);

      // Fibrous wave bloom only during active neck split / active neck merge
      const splitCorona = Math.sin(clamp01((t - 240) / 800) * Math.PI);
      const mergeCorona = Math.sin(clamp01((t - 2320) / 860) * Math.PI);
      const pCorona = Math.max(splitCorona, mergeCorona);

      const pSpin = easeInOutCubic((t - 1140) / 1140);
      const pDissolve = easeInOutCubic((t - 3160) / 520);
      const pReveal = easeInOutCubic((t - 3260) / 480);

      setBgMix(pReveal);
      setTextOpacity(pReveal);
      setTextScale(lerp(0.95, 1, easeOutCubic((t - 3260) / 540)));

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const ringAlpha = 1 - pDissolve;
      if (ringAlpha > 0.01) {
        const cx = size / 2;
        const cy = size / 2;

        // Split out high-left <-> down-right (+38 deg), spin +284 deg -> merge down-left <-> high-right (-38 deg)
        const baseR = lerp(86, 62, twinFactor) * (1 + pDissolve * 0.12);
        const sep = twinFactor * baseR * 1.03;
        const blendK = 2 + 40 * Math.sin(twinFactor * Math.PI);
        const startTilt = (38 * Math.PI) / 180;
        const spinSweep = (284 * Math.PI) / 180;
        const tilt = startTilt + pSpin * spinSweep;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.globalCompositeOperation = 'source-over';

        // Cross-fade cleanly from connected union contour -> two independent circles before pinch artifacts occur
        const unionAlpha = (1 - clamp01((twinFactor - 0.62) / 0.24)) * ringAlpha;
        const twinAlpha = clamp01((twinFactor - 0.56) / 0.26) * ringAlpha;

        if (unionAlpha > 0.01) {
          const steps = 140;
          const safeSep = Math.min(sep, baseR * 0.90);
          const baseContour = sampleUnionContour(safeSep, baseR, blendK, steps);

          // Layered black & subtle ink-dispersion filament loops around the fused contour
          const strandCount = 34;
          for (let s = 0; s < strandCount; s++) {
            const norm = s / (strandCount - 1); // 0 -> 1
            const radialOffset = (norm - 0.5) * (5 + 30 * pCorona);
            const phase = t * 0.0022 + s * 0.73;

            let strokeColor: string;
            const distFromCore = Math.abs(norm - 0.5) * 2;
            if (distFromCore < 0.25) {
              const a = (0.24 + 0.32 * (1 - distFromCore * 4)) * unionAlpha;
              strokeColor = `rgba(18, 18, 22, ${a.toFixed(3)})`;
            } else if (s % 3 === 0) {
              const a = (0.05 + 0.15 * pCorona) * unionAlpha;
              strokeColor = `rgba(130, 74, 42, ${a.toFixed(3)})`;
            } else {
              const a = (0.06 + 0.17 * pCorona) * unionAlpha;
              strokeColor = `rgba(42, 74, 118, ${a.toFixed(3)})`;
            }

            ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
              const idx = i % steps;
              const p = baseContour[idx];
              const theta = (idx / steps) * Math.PI * 2;
              const len = Math.hypot(p.x, p.y) || 1;
              const nx = p.x / len;
              const ny = p.y / len;

              // Dampen & clamp inward offset near pinched neck so strands never cross the center
              const waistScale = clamp01((len - baseR * 0.22) / (baseR * 0.55));
              const ripple =
                (Math.sin(theta * 5 + phase) * (0.9 + 5.0 * pCorona) +
                  Math.cos(theta * 11 - phase * 1.3) * (0.45 + 2.5 * pCorona)) *
                (0.25 + 0.75 * waistScale);

              const rawShift = (radialOffset + ripple * (0.4 + distFromCore)) * (0.3 + 0.7 * waistScale);
              const clampedShift = rawShift < 0 ? Math.max(rawShift, -len * 0.22) : rawShift;

              const px = p.x + nx * clampedShift;
              const py = p.y + ny * clampedShift;

              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = distFromCore < 0.22 ? 1.15 : 0.85;
            ctx.stroke();
          }

          // Crisp black core contour
          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const p = baseContour[i % steps];
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.closePath();
          ctx.strokeStyle = `rgba(18, 18, 20, ${(0.92 * unionAlpha).toFixed(3)})`;
          ctx.lineWidth = 1.45;
          ctx.stroke();
        }

        // Two clean spinning circles with delicate per-ring shimmer (zero lines in the middle)
        if (twinAlpha > 0.01) {
          const ringSteps = 96;
          const haloCount = 8;
          for (const side of [-1, 1]) {
            const rcx = side * sep;

            for (let s = 0; s < haloCount; s++) {
              const norm = s / (haloCount - 1);
              const offset = (norm - 0.5) * 6;
              const phase = t * 0.0024 + s * 0.9 + (side > 0 ? 1.7 : 0);
              const isWarm = s % 3 === 0;
              const a = (0.08 + 0.10 * (1 - Math.abs(norm - 0.5) * 2)) * twinAlpha;
              ctx.strokeStyle = isWarm
                ? `rgba(130, 74, 42, ${a.toFixed(3)})`
                : `rgba(34, 52, 78, ${a.toFixed(3)})`;
              ctx.lineWidth = 0.8;

              ctx.beginPath();
              for (let i = 0; i <= ringSteps; i++) {
                const th = (i / ringSteps) * Math.PI * 2;
                const r =
                  baseR +
                  offset +
                  Math.sin(th * 5 + phase) * 1.2 +
                  Math.cos(th * 9 - phase * 1.2) * 0.6;
                const px = rcx + Math.cos(th) * r;
                const py = Math.sin(th) * r;
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
              ctx.stroke();
            }

            ctx.strokeStyle = `rgba(18, 18, 20, ${(0.92 * twinAlpha).toFixed(3)})`;
            ctx.lineWidth = 1.45;
            ctx.beginPath();
            ctx.arc(rcx, 0, baseR, 0, Math.PI * 2);
            ctx.stroke();
          }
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
      {/* Black ink fibrous 1 -> 2 -> 1 circles canvas */}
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
