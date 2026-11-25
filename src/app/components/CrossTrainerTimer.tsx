import React, { useState, useEffect, useRef } from 'react';
import { X, Check } from 'lucide-react';

// Conversion ratio: 1 KM = 12 minutes
const MINUTES_PER_KM = 12;
// Warm-up duration that doesn't register any distance
const WARM_UP_MS = 30000;

// Fixed-distance presets: tapping one starts a countdown from km × 12 min.
const PRESETS = [2, 3];

// Open-ended chart bounds: max 5 KM and max 60 minutes (5 km × 12 min/km = 60 min)
const OPEN_MAX_KM = 5;
const OPEN_MAX_MINUTES = 60;
const OPEN_MAX_MS = OPEN_MAX_MINUTES * 60 * 1000;

// SVG geometry for the full-screen preset progress circle
const CIRCLE_SIZE = 232;
const CIRCLE_CENTER = CIRCLE_SIZE / 2;
const RING_RADIUS = 92;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

// SVG geometry for the full-screen open-ended Distance vs Time chart
const CHART_W = 340;
const CHART_H = 210;
const PLOT_LEFT = 32;
const PLOT_RIGHT = 12;
const PLOT_TOP = 16;
const PLOT_BOTTOM = 26;
const PLOT_W = CHART_W - PLOT_LEFT - PLOT_RIGHT;
const PLOT_H = CHART_H - PLOT_TOP - PLOT_BOTTOM;

// Smooth, strictly increasing curve y(u) in [0, 1] for u in [0, 1]
function curveProgressY(u: number): number {
  const clamped = Math.min(1, Math.max(0, u));
  return (
    clamped +
    0.04 * Math.sin(clamped * Math.PI * 2) -
    0.02 * Math.sin(clamped * Math.PI * 4)
  );
}

function chartPoint(u: number): { x: number; y: number } {
  const clamped = Math.min(1, Math.max(0, u));
  const x = PLOT_LEFT + clamped * PLOT_W;
  const y = PLOT_TOP + (1 - curveProgressY(clamped)) * PLOT_H;
  return { x, y };
}

function buildCurvePath(maxU: number, steps = 100): string {
  const clampedMax = Math.min(1, Math.max(0, maxU));
  const count = Math.max(2, Math.round(steps * clampedMax));
  const pts: string[] = [];
  for (let i = 0; i <= count; i++) {
    const u = (i / count) * clampedMax;
    const { x, y } = chartPoint(u);
    pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(' ');
}

const FULL_GUIDE_PATH = buildCurvePath(1, 120);

interface Props {
  onClose: () => void;
  onLog: (km: number) => Promise<void>;
}

type Phase = 'idle' | 'warmingUp' | 'running' | 'paused' | 'logging' | 'done' | 'error';

const pad = (n: number) => String(n).padStart(2, '0');

const primaryBtn: React.CSSProperties = {
  flex: 1,
  width: '100%',
  minHeight: 48,
  padding: '15px',
  backgroundColor: '#000000',
  color: '#ffffff',
  borderRadius: 999,
  border: 'none',
  fontSize: '12px',
  fontWeight: 900,
  letterSpacing: '0.25em',
  textTransform: 'uppercase',
  textAlign: 'center',
  cursor: 'pointer',
};

const secondaryBtn: React.CSSProperties = {
  flex: 1,
  width: '100%',
  minHeight: 48,
  padding: '15px',
  backgroundColor: 'transparent',
  color: '#000000',
  borderRadius: 999,
  border: '1.5px solid rgba(0,0,0,0.2)',
  fontSize: '12px',
  fontWeight: 900,
  letterSpacing: '0.25em',
  textTransform: 'uppercase',
  textAlign: 'center',
  cursor: 'pointer',
};

// Compact black pill used for the three equal idle buttons (Start / 2 KM / 3 KM).
const presetBtn: React.CSSProperties = {
  ...primaryBtn,
  flex: 1,
  width: '100%',
  minWidth: 0,
  padding: '15px 6px',
  fontSize: '11px',
  letterSpacing: '0.12em',
  whiteSpace: 'nowrap',
};

const CrossTrainerTimer: React.FC<Props> = ({ onClose, onLog }) => {
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  // Chosen fixed distance (km) once a preset is tapped; null while idle or open-ended
  const [targetKm, setTargetKm] = useState<number | null>(null);
  // The distance actually logged (full preset on completion, partial on early stop)
  const [resultKm, setResultKm] = useState(0);
  // Elapsed time already banked from previously finished run segments
  const baseRef = useRef(0);
  // Timestamp when the currently running segment began
  const segStartRef = useRef(0);
  // Guards against firing the auto-finish twice
  const finishedRef = useRef(false);
  // Shared AudioContext unlocked on user gesture so completion ring works on iOS/Android
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Preset mode (2/3 KM) counts DOWN to a target; open-ended Start counts UP.
  const isPreset = targetKm != null;
  // Total countdown duration for the chosen preset (ms); 0 in open-ended mode
  const targetMs = targetKm != null ? targetKm * MINUTES_PER_KM * 60 * 1000 : 0;
  // Both Start and 2 KM / 3 KM expand to full screen once active
  const isFullscreen = phase !== 'idle';

  const liveMs = () =>
    baseRef.current + (phase === 'running' || phase === 'warmingUp' ? Date.now() - segStartRef.current : 0);

  const unlockAudio = () => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      // Silent 1-sample buffer inside the tap gesture unlocks playback on iOS Safari
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // Ignore if Web Audio is unavailable
    }
  };

  const playCompletionRing = async () => {
    try {
      if ('vibrate' in navigator) {
        navigator.vibrate([250, 120, 250, 120, 400]);
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const now = ctx.currentTime + 0.02;
      // 3 crisp bell chimes + sustained final ring (A5 -> C#6 -> E6 -> A6)
      const strikes = [
        { offset: 0, freqs: [880, 1760], dur: 0.45, gain: 0.28 },
        { offset: 0.42, freqs: [1108.73, 2217.46], dur: 0.45, gain: 0.28 },
        { offset: 0.84, freqs: [1318.51, 2637.02], dur: 0.55, gain: 0.3 },
        { offset: 1.32, freqs: [880, 1318.51, 1760], dur: 1.15, gain: 0.32 },
      ];

      strikes.forEach(({ offset, freqs, dur, gain }) => {
        const start = now + offset;
        const master = ctx.createGain();
        master.gain.setValueAtTime(0.0001, start);
        master.gain.exponentialRampToValueAtTime(gain, start + 0.015);
        master.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        master.connect(ctx.destination);

        freqs.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const oscGain = ctx.createGain();
          osc.type = idx === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(freq, start);
          oscGain.gain.setValueAtTime(idx === 0 ? 1 : 0.35, start);
          osc.connect(oscGain);
          oscGain.connect(master);
          osc.start(start);
          osc.stop(start + dur + 0.02);
        });
      });
    } catch {
      // Ignore audio errors if blocked by browser
    }
  };

  // Close AudioContext on unmount
  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close();
      }
    };
  }, []);

  // Lock background scroll while full-screen timer is active
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Tick while running or warming up
  useEffect(() => {
    if (phase !== 'running' && phase !== 'warmingUp') return;
    const id = setInterval(() => {
      const ms = liveMs();
      setElapsedMs(ms);
      // Auto-finish warm-up and hand over to the proper timer
      if (phase === 'warmingUp' && ms >= WARM_UP_MS) {
        finishedRef.current = false;
        segStartRef.current = Date.now();
        baseRef.current = 0;
        setElapsedMs(0);
        setPhase('running');
        return;
      }
      // Auto-finish the moment the countdown hits zero (preset mode only)
      if (isPreset && phase === 'running' && ms >= targetMs && !finishedRef.current) {
        finishedRef.current = true;
        handleComplete();
      }
    }, 200);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, targetMs, isPreset]);

  // Keep AudioContext awake and catch completion immediately if the screen wakes up
  useEffect(() => {
    if (!isPreset || phase !== 'running') return;
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
      const ms = liveMs();
      if (ms >= targetMs && !finishedRef.current) {
        finishedRef.current = true;
        handleComplete();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreset, phase, targetMs]);

  // Display time: remaining for presets, elapsed for open-ended, countdown during warm-up
  const currentLiveMs = liveMs();
  const displayMs = phase === 'warmingUp'
    ? Math.max(0, WARM_UP_MS - currentLiveMs)
    : isPreset ? Math.max(0, targetMs - currentLiveMs) : currentLiveMs;
  const displayTotalSeconds = Math.floor(displayMs / 1000);
  const hours = Math.floor(displayTotalSeconds / 3600);
  const mins = Math.floor((displayTotalSeconds % 3600) / 60);
  const secs = displayTotalSeconds % 60;
  const timeStr =
    hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;

  // Distance shown: 0 during warm-up, remaining for presets, accumulated for open-ended (1 KM = 12 MIN)
  const km = phase === 'warmingUp' ? 0 : displayTotalSeconds / 60 / MINUTES_PER_KM;
  const coveredKm = phase === 'warmingUp' || !isPreset
    ? 0
    : Math.min(targetKm ?? 0, Math.max(0, (targetKm ?? 0) - km));

  // Completion ratio (0..1) for preset circle mode
  const progress = !isPreset || targetMs <= 0
    ? 0
    : phase === 'warmingUp'
      ? 0
      : (phase === 'logging' || phase === 'done') && resultKm >= (targetKm ?? 0)
        ? 1
        : Math.min(1, Math.max(0, currentLiveMs / targetMs));
  const progressPct = progress >= 1 ? 100 : Math.floor(progress * 100);
  const progressDeg = +(progress * 360).toFixed(2);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);

  // Open-ended progress ratio (0..1) against 60 MIN / 5 KM ceiling
  const openProgress = isPreset
    ? 0
    : phase === 'warmingUp'
      ? 0
      : Math.min(1, Math.max(0, currentLiveMs / OPEN_MAX_MS));

  // Elapsed seconds — used to gate the Log Complete button until the run has actually started
  const elapsedSeconds = Math.floor(elapsedMs / 1000);

  const handleStartWith = (presetKm: number) => {
    unlockAudio();
    setTargetKm(presetKm);
    baseRef.current = 0;
    segStartRef.current = Date.now();
    finishedRef.current = false;
    setElapsedMs(0);
    setPhase('warmingUp');
  };

  // Open-ended start — no target, elapsed time dictates the distance
  const handleStart = () => {
    setTargetKm(null);
    baseRef.current = 0;
    segStartRef.current = Date.now();
    finishedRef.current = false;
    setElapsedMs(0);
    setPhase('warmingUp');
  };

  // Skip warm-up immediately into the main timer
  const handleSkipWarmUp = () => {
    if (isPreset) unlockAudio();
    finishedRef.current = false;
    baseRef.current = 0;
    segStartRef.current = Date.now();
    setElapsedMs(0);
    setPhase('running');
  };

  // Pause — bank the current segment, keep the timer open
  const handlePause = () => {
    baseRef.current = baseRef.current + (Date.now() - segStartRef.current);
    setElapsedMs(baseRef.current);
    setPhase('paused');
  };

  // Resume — start a new segment from the banked time
  const handleResume = () => {
    if (isPreset) unlockAudio();
    segStartRef.current = Date.now();
    setPhase('running');
  };

  // Log complete — freeze, write the distance to Supabase, then confirm.
  // Full preset if the countdown ran to zero; partial distance if stopped early.
  const handleComplete = async () => {
    const ms = liveMs();
    // Bank the elapsed time so a retry (or the readout) stays stable
    baseRef.current = ms;
    setElapsedMs(ms);

    // Preset that ran to zero → log the full distance.
    // Preset stopped early, or any open-ended run → log the distance covered (1 km = 12 min).
    const reachedTarget = isPreset && ms >= targetMs;
    if (reachedTarget) {
      void playCompletionRing();
    }
    const kmToLog = reachedTarget
      ? (targetKm ?? 0)
      : (ms / 1000) / 60 / MINUTES_PER_KM;
    setResultKm(kmToLog);

    setPhase('logging');
    try {
      await onLog(kmToLog);
      setPhase('done');
    } catch (e) {
      console.error('Cross trainer timer log failed:', e);
      setPhase('error');
    }
  };

  const renderControls = () => (
    <>
      {phase === 'idle' && (
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={handleStart} style={presetBtn}>
            Start
          </button>
          {PRESETS.map(presetKm => (
            <button
              key={presetKm}
              onClick={() => handleStartWith(presetKm)}
              style={presetBtn}
            >
              {presetKm} KM
            </button>
          ))}
        </div>
      )}

      {phase === 'warmingUp' && isFullscreen && (
        <button onClick={handleSkipWarmUp} style={secondaryBtn}>
          Skip Warm Up
        </button>
      )}

      {(phase === 'running' || phase === 'paused') && (
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={phase === 'running' ? handlePause : handleResume}
            style={secondaryBtn}
          >
            {phase === 'running' ? 'Pause' : 'Resume'}
          </button>
          <button
            onClick={handleComplete}
            disabled={elapsedSeconds < 1}
            style={{
              ...primaryBtn,
              opacity: elapsedSeconds < 1 ? 0.35 : 1,
              cursor: elapsedSeconds < 1 ? 'default' : 'pointer',
            }}
          >
            Log Complete
          </button>
        </div>
      )}

      {phase === 'logging' && (
        <button disabled style={{ ...primaryBtn, opacity: 0.5, cursor: 'default' }}>
          Logging…
        </button>
      )}

      {phase === 'done' && (
        <button onClick={onClose} style={primaryBtn}>
          Done
        </button>
      )}

      {phase === 'error' && (
        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={onClose} style={secondaryBtn}>
            Close
          </button>
          <button onClick={handleComplete} style={primaryBtn}>
            Retry
          </button>
        </div>
      )}
    </>
  );

  // Full-screen experience for both preset (2 KM / 3 KM) and open-ended (Start) sessions
  if (isFullscreen) {
    const showArc = progress > 0.001;
    const baselineY = PLOT_TOP + PLOT_H;
    const marker = chartPoint(openProgress);
    const hasOpenCurve = openProgress > 0.001;
    const activeOpenPath = hasOpenCurve ? buildCurvePath(openProgress, 100) : '';
    const activeOpenArea = hasOpenCurve
      ? `${activeOpenPath} L${marker.x.toFixed(2)},${baselineY} L${PLOT_LEFT},${baselineY} Z`
      : '';
    const xTicks = [0, 1, 2, 3, 4, 5];
    const yTicks = [0, 15, 30, 45, 60].map(m => ({
      label: m === 0 ? '0' : `${m}M`,
      y: PLOT_TOP + (1 - m / OPEN_MAX_MINUTES) * PLOT_H,
    }));

    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 120,
          backgroundColor: '#F2F2ED',
          overflowY: 'auto',
        }}
      >
        <style>{`
          @keyframes ct-tick-pulse {
            0%, 100% { opacity: 0.25; }
            50% { opacity: 0.85; }
          }
          .ct-warmup-tick {
            animation: ct-tick-pulse 1.6s ease-in-out infinite;
          }
          @media (prefers-reduced-motion: reduce) {
            .ct-warmup-tick {
              animation: none;
              opacity: 0.65;
            }
          }
        `}</style>

        <div
          style={{
            maxWidth: 440,
            width: '100%',
            minHeight: '100%',
            margin: '0 auto',
            padding: 'calc(20px + env(safe-area-inset-top)) 24px calc(32px + env(safe-area-inset-bottom))',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          {/* Top header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <p
              style={{
                fontSize: '13px',
                fontWeight: 900,
                color: '#000000',
                letterSpacing: '0.2em',
                textTransform: 'uppercase',
                margin: 0,
              }}
            >
              {isPreset ? `Cross Trainer · ${targetKm} KM` : 'Cross Trainer'}
            </p>
            <button
              onClick={onClose}
              style={{
                background: 'none',
                border: 'none',
                minWidth: 44,
                minHeight: 44,
                marginRight: -10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: '#000000',
              }}
              aria-label="Close"
            >
              <X size={22} strokeWidth={2} />
            </button>
          </div>

          {/* Center stage: hero visual + timer + distance */}
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px 0 28px',
            }}
          >
            {isPreset ? (
              /* Preset Mode: Monochrome Progress Circle */
              <div
                style={{
                  position: 'relative',
                  width: CIRCLE_SIZE,
                  height: CIRCLE_SIZE,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 28,
                }}
              >
                {/* GPU-composited diffused monochrome charcoal/black outer halo */}
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    width: 204,
                    height: 204,
                    borderRadius: '50%',
                    background: `conic-gradient(from 0deg, rgba(0,0,0,0.45) 0deg, rgba(0,0,0,0.62) ${progressDeg}deg, transparent ${progressDeg}deg)`,
                    filter: 'blur(12px)',
                    WebkitFilter: 'blur(12px)',
                    opacity: showArc ? 1 : 0,
                    transition: 'opacity 0.25s ease',
                    pointerEvents: 'none',
                    willChange: 'opacity',
                  }}
                />

                <svg
                  width={CIRCLE_SIZE}
                  height={CIRCLE_SIZE}
                  viewBox={`0 0 ${CIRCLE_SIZE} ${CIRCLE_SIZE}`}
                  style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
                  aria-hidden="true"
                >
                  {/* Subtle base ring track */}
                  <circle
                    cx={CIRCLE_CENTER}
                    cy={CIRCLE_CENTER}
                    r={RING_RADIUS}
                    fill="none"
                    stroke="rgba(0,0,0,0.06)"
                    strokeWidth={2}
                  />

                  {/* Crisp dark charcoal perimeter arc */}
                  <circle
                    cx={CIRCLE_CENTER}
                    cy={CIRCLE_CENTER}
                    r={RING_RADIUS}
                    fill="none"
                    stroke="rgba(0,0,0,0.78)"
                    strokeWidth={3.5}
                    strokeLinecap="round"
                    transform={`rotate(-90 ${CIRCLE_CENTER} ${CIRCLE_CENTER})`}
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={strokeDashoffset}
                    style={{
                      opacity: showArc ? 1 : 0,
                      transition: 'stroke-dashoffset 0.2s linear, opacity 0.25s ease',
                    }}
                  />

                  {/* Minimal 12 o'clock tick mark during 0% / warm-up */}
                  {!showArc && (
                    <line
                      x1={CIRCLE_CENTER}
                      y1={10}
                      x2={CIRCLE_CENTER}
                      y2={22}
                      stroke="#000000"
                      strokeWidth={1.75}
                      strokeLinecap="round"
                      className={phase === 'warmingUp' ? 'ct-warmup-tick' : undefined}
                    />
                  )}
                </svg>

                {/* Crisp floating white center disk */}
                <div
                  style={{
                    position: 'relative',
                    width: 176,
                    height: 176,
                    borderRadius: '50%',
                    backgroundColor: '#FFFFFF',
                    boxShadow: '0 10px 30px rgba(0,0,0,0.06)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span
                    style={{
                      fontSize: '2.35rem',
                      fontWeight: 700,
                      letterSpacing: '-0.03em',
                      color: '#000000',
                      lineHeight: 1,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {progressPct}%
                  </span>
                </div>
              </div>
            ) : (
              /* Open-Ended Start Mode: Smoothed Distance vs Time Chart (max 5 KM / 60 MIN) */
              <div style={{ width: '100%', marginBottom: 24 }}>
                <svg
                  width="100%"
                  viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                  style={{ display: 'block', overflow: 'visible' }}
                  aria-label="Distance versus time progress chart"
                >
                  <defs>
                    <linearGradient id="ct-area-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#000000" stopOpacity="0.14" />
                      <stop offset="100%" stopColor="#000000" stopOpacity="0.0" />
                    </linearGradient>
                    <linearGradient id="ct-beam-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#000000" stopOpacity="0.14" />
                      <stop offset="100%" stopColor="#000000" stopOpacity="0.01" />
                    </linearGradient>
                    <linearGradient id="ct-dropline-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#000000" stopOpacity="0.55" />
                      <stop offset="100%" stopColor="#000000" stopOpacity="0.12" />
                    </linearGradient>
                  </defs>

                  {/* Vertical dotted grid lines at 1, 2, 3, 4, 5 KM */}
                  {xTicks.slice(1).map(kmVal => {
                    const gx = PLOT_LEFT + (kmVal / OPEN_MAX_KM) * PLOT_W;
                    return (
                      <line
                        key={kmVal}
                        x1={gx}
                        y1={PLOT_TOP}
                        x2={gx}
                        y2={baselineY}
                        stroke="rgba(0,0,0,0.08)"
                        strokeWidth={1}
                        strokeDasharray="2 5"
                      />
                    );
                  })}

                  {/* Y-axis 15-min time markers (no horizontal grid lines) */}
                  {yTicks.map(t => (
                    <text
                      key={t.label}
                      x={PLOT_LEFT - 6}
                      y={t.y + 3}
                      textAnchor="end"
                      fill="rgba(0,0,0,0.34)"
                      fontSize="8.5"
                      fontWeight="700"
                      letterSpacing="0.08em"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {t.label}
                    </text>
                  ))}

                  {/* Bottom baseline */}
                  <line
                    x1={PLOT_LEFT}
                    y1={baselineY}
                    x2={PLOT_LEFT + PLOT_W}
                    y2={baselineY}
                    stroke="rgba(0,0,0,0.14)"
                    strokeWidth={1}
                  />

                  {/* X-axis 1 KM distance labels */}
                  {xTicks.map(kmVal => {
                    const tx = PLOT_LEFT + (kmVal / OPEN_MAX_KM) * PLOT_W;
                    return (
                      <text
                        key={kmVal}
                        x={tx}
                        y={CHART_H - 6}
                        textAnchor={kmVal === 0 ? 'start' : kmVal === OPEN_MAX_KM ? 'end' : 'middle'}
                        fill="rgba(0,0,0,0.34)"
                        fontSize="8.5"
                        fontWeight="700"
                        letterSpacing="0.08em"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {kmVal === 0 ? '0' : `${kmVal}KM`}
                      </text>
                    );
                  })}

                  {/* Faint full 0–60m / 0–5km target trajectory curve */}
                  <path
                    d={FULL_GUIDE_PATH}
                    fill="none"
                    stroke="rgba(0,0,0,0.09)"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                  />

                  {/* Subtle gradient fill under elapsed progress curve */}
                  {hasOpenCurve && (
                    <path d={activeOpenArea} fill="url(#ct-area-grad)" />
                  )}

                  {/* Horizontal dashed reference line at current progress level */}
                  {hasOpenCurve && (
                    <line
                      x1={PLOT_LEFT}
                      y1={marker.y}
                      x2={PLOT_LEFT + PLOT_W}
                      y2={marker.y}
                      stroke="rgba(0,0,0,0.18)"
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />
                  )}

                  {/* Vertical dropdown beam + drop line from active marker to X-axis */}
                  {hasOpenCurve && (
                    <g>
                      <rect
                        x={marker.x - 9}
                        y={marker.y}
                        width={18}
                        height={Math.max(0, baselineY - marker.y)}
                        fill="url(#ct-beam-grad)"
                      />
                      <line
                        x1={marker.x}
                        y1={marker.y}
                        x2={marker.x}
                        y2={baselineY}
                        stroke="url(#ct-dropline-grad)"
                        strokeWidth={1.5}
                      />
                    </g>
                  )}

                  {/* Active elapsed curved line */}
                  {hasOpenCurve && (
                    <path
                      d={activeOpenPath}
                      fill="none"
                      stroke="#000000"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Active marker dot with outer halo */}
                  <g>
                    <circle
                      cx={marker.x}
                      cy={marker.y}
                      r={10}
                      fill="rgba(0,0,0,0.10)"
                      className={!hasOpenCurve && phase === 'warmingUp' ? 'ct-warmup-tick' : undefined}
                    />
                    <circle
                      cx={marker.x}
                      cy={marker.y}
                      r={4.5}
                      fill="#FFFFFF"
                      stroke="#000000"
                      strokeWidth={2.5}
                    />
                  </g>
                </svg>
              </div>
            )}

            {/* Timer & Distance readout below the hero visual */}
            {(phase === 'logging' || phase === 'done' || phase === 'error') ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                {phase === 'error' ? (
                  <>
                    <X size={36} strokeWidth={2.5} color="#b02828" />
                    <div
                      style={{
                        marginTop: 10,
                        fontSize: '1.25rem',
                        fontWeight: 900,
                        letterSpacing: '0.08em',
                        color: '#b02828',
                        textTransform: 'uppercase',
                      }}
                    >
                      Log failed
                    </div>
                    <div
                      style={{
                        marginTop: 6,
                        fontSize: '10px',
                        fontWeight: 700,
                        letterSpacing: '0.15em',
                        color: 'rgba(0,0,0,0.4)',
                        textTransform: 'uppercase',
                        textAlign: 'center',
                      }}
                    >
                      Nothing was saved to Supabase
                      <br />
                      Check your connection and retry
                    </div>
                  </>
                ) : (
                  <>
                    <Check
                      size={36}
                      strokeWidth={2.5}
                      color={phase === 'logging' ? 'rgba(0,0,0,0.25)' : '#000000'}
                    />
                    <div
                      style={{
                        marginTop: 10,
                        fontSize: '2.75rem',
                        fontWeight: 900,
                        letterSpacing: '-0.02em',
                        color: '#000000',
                        lineHeight: 1,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {resultKm.toFixed(2)} KM
                    </div>
                    <div
                      style={{
                        marginTop: 10,
                        fontSize: '10px',
                        fontWeight: 900,
                        letterSpacing: '0.2em',
                        color: '#000000',
                        textTransform: 'uppercase',
                      }}
                    >
                      {phase === 'logging' ? 'Logging…' : 'Cross Trainer logged'}
                    </div>
                    {phase === 'done' && (
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: '10px',
                          fontWeight: 700,
                          letterSpacing: '0.15em',
                          color: 'rgba(0,0,0,0.4)',
                          textTransform: 'uppercase',
                          textAlign: 'center',
                        }}
                      >
                        Saved to Supabase
                        <br />
                        {isPreset ? `${timeStr} left` : `${timeStr} elapsed`} · 1 km = {MINUTES_PER_KM} min
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <div
                  style={{
                    fontSize: '3.25rem',
                    fontWeight: 900,
                    letterSpacing: '-0.02em',
                    color: '#000000',
                    lineHeight: 1,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {timeStr}
                </div>
                <div
                  style={{
                    marginTop: 12,
                    fontSize: '1.25rem',
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    color: '#000000',
                    textTransform: 'uppercase',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {isPreset
                    ? (phase === 'warmingUp' ? `${targetKm?.toFixed(2)} KM` : `${km.toFixed(2)} KM`)
                    : `${km.toFixed(2)} KM`}
                </div>
                <div
                  style={{
                    marginTop: 6,
                    fontSize: '10px',
                    fontWeight: 700,
                    letterSpacing: '0.2em',
                    color: 'rgba(0,0,0,0.38)',
                    textTransform: 'uppercase',
                    textAlign: 'center',
                  }}
                >
                  {isPreset
                    ? (phase === 'warmingUp'
                        ? `WARM UP · TARGET ${targetKm} KM`
                        : `${phase === 'paused' ? 'Paused · ' : ''}remaining · ${coveredKm.toFixed(2)} / ${targetKm?.toFixed(2)} km`)
                    : `${phase === 'paused' ? 'Paused · ' : ''}${phase === 'warmingUp' ? 'WARM UP' : 'elapsed'} · 1 km = ${MINUTES_PER_KM} min`}
                </div>
              </div>
            )}
          </div>

          {/* Bottom thumb-zone controls */}
          <div style={{ width: '100%' }}>
            {renderControls()}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 100,
        backgroundColor: 'rgba(0,0,0,0.55)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
      }}
      onClick={onClose}
    >
      <div
        style={{
          position: 'absolute', bottom: '0px', left: '10px', right: '10px',
          backgroundColor: '#F2F2ED',
          borderRadius: '20px 20px 0 0',
          padding: '24px 24px 32px',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <p style={{
            fontSize: '14px', fontWeight: 900,
            color: '#000000',
            letterSpacing: '0.2em', textTransform: 'uppercase',
            margin: 0,
          }}>
            Cross Trainer Timer
          </p>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', padding: 4, cursor: 'pointer', color: '#000000', lineHeight: 0 }}
            aria-label="Close"
          >
            <X size={20} strokeWidth={2} />
          </button>
        </div>

        {/* ---------- Idle readout ---------- */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 28 }}>
          <div style={{
            fontSize: '3.5rem', fontWeight: 900, letterSpacing: '-0.02em',
            color: '#000000', lineHeight: 1,
            fontVariantNumeric: 'tabular-nums',
          }}>
            {timeStr}
          </div>
          <div style={{
            marginTop: 14,
            fontSize: '1.25rem', fontWeight: 800, letterSpacing: '0.08em',
            color: '#000000', textTransform: 'uppercase',
          }}>
            {km.toFixed(2)} KM
          </div>
          <div style={{
            marginTop: 6,
            fontSize: '10px', fontWeight: 700, letterSpacing: '0.2em',
            color: 'rgba(0,0,0,0.35)', textTransform: 'uppercase',
          }}>
            elapsed · 1 km = {MINUTES_PER_KM} min
          </div>
        </div>

        {/* ---------- Controls ---------- */}
        {renderControls()}
      </div>
    </div>
  );
};

export default CrossTrainerTimer;
