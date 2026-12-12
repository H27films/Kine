import React, { useState, useEffect, useRef } from 'react';
import { X, Check, Pause, Play } from 'lucide-react';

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

// SVG geometry for the full-screen open-ended 5 KM Circuit with bends
const LOOP_W = 340;
const LOOP_H = 304;
const LOOP_CY = 148;

const CIRCUIT_CONTROL_POINTS: [number, number][] = [
  [170, 42],
  [240, 42],
  [292, 74],
  [266, 140],
  [296, 206],
  [254, 260],
  [186, 234],
  [114, 266],
  [50, 224],
  [76, 156],
  [48, 86],
  [102, 42],
];

function evalCatmullRom(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  t: number
): [number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  const x =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const y =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

const CIRCUIT_SAMPLES: [number, number][] = (() => {
  const pts = CIRCUIT_CONTROL_POINTS;
  const n = pts.length;
  const stepsPerSeg = 48;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < stepsPerSeg; s++) {
      out.push(evalCatmullRom(p0, p1, p2, p3, s / stepsPerSeg));
    }
  }
  return out;
})();

const CIRCUIT_CUM_LEN: number[] = (() => {
  const cum = [0];
  const n = CIRCUIT_SAMPLES.length;
  for (let i = 1; i <= n; i++) {
    const a = CIRCUIT_SAMPLES[i - 1];
    const b = CIRCUIT_SAMPLES[i % n];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return cum;
})();

const LOOP_PERIMETER = CIRCUIT_CUM_LEN[CIRCUIT_SAMPLES.length];

const LOOP_PATH =
  CIRCUIT_SAMPLES.map(
    ([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`
  ).join(' ') + ' Z';

function loopPoint(u: number): { x: number; y: number; nx: number; ny: number } {
  const wrapped = ((u % 1) + 1) % 1;
  const targetDist = wrapped * LOOP_PERIMETER;
  const n = CIRCUIT_SAMPLES.length;

  let lo = 1;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (CIRCUIT_CUM_LEN[mid] < targetDist) lo = mid + 1;
    else hi = mid;
  }

  const idx = lo;
  const a = CIRCUIT_SAMPLES[idx - 1];
  const b = CIRCUIT_SAMPLES[idx % n];
  const segLen = CIRCUIT_CUM_LEN[idx] - CIRCUIT_CUM_LEN[idx - 1] || 1;
  const f = (targetDist - CIRCUIT_CUM_LEN[idx - 1]) / segLen;
  const x = a[0] + (b[0] - a[0]) * f;
  const y = a[1] + (b[1] - a[1]) * f;
  const tx = (b[0] - a[0]) / segLen;
  const ty = (b[1] - a[1]) / segLen;
  return { x, y, nx: ty, ny: -tx };
}

const LOOP_KM_TICKS = [0, 1, 2, 3, 4].map(kmVal => {
  const pt = loopPoint(kmVal / OPEN_MAX_KM);
  return {
    kmVal,
    label: kmVal === 0 ? 'START' : `${kmVal}KM`,
    ...pt,
  };
});

const CROSS_TRAINER_BG_URL = '/assets/aistudio/Gemini_Generated_Image_n9v8qmn9v8qmn9v8_ea8d05c3.jpeg';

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

const glassPrimaryBtn: React.CSSProperties = {
  ...primaryBtn,
  minHeight: 52,
  backgroundColor: 'rgba(0, 0, 0, 0.9)',
  backgroundImage:
    'linear-gradient(180deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.03) 42%, rgba(0, 0, 0, 0) 65%)',
  backdropFilter: 'blur(20px) saturate(180%)',
  WebkitBackdropFilter: 'blur(20px) saturate(180%)',
  border: '1px solid rgba(255, 255, 255, 0.24)',
  boxShadow:
    '0 12px 28px rgba(0, 0, 0, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.28), inset 0 -1px 0 rgba(255, 255, 255, 0.06)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const glassSecondaryBtn: React.CSSProperties = {
  ...secondaryBtn,
  minHeight: 52,
  backgroundColor: 'rgba(255, 255, 255, 0.44)',
  backdropFilter: 'blur(18px) saturate(160%)',
  WebkitBackdropFilter: 'blur(18px) saturate(160%)',
  border: '1px solid rgba(255, 255, 255, 0.75)',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.8)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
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

  const renderControls = (glass = false) => {
    const activePrimary = glass ? glassPrimaryBtn : primaryBtn;
    const activeSecondary = glass ? glassSecondaryBtn : secondaryBtn;

    return (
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
          <button onClick={handleSkipWarmUp} style={activeSecondary}>
            {glass ? 'Skip' : 'Skip Warm Up'}
          </button>
        )}

        {(phase === 'running' || phase === 'paused') && (
          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              onClick={phase === 'running' ? handlePause : handleResume}
              style={activeSecondary}
              aria-label={phase === 'running' ? 'Pause' : 'Resume'}
            >
              {glass ? (
                phase === 'running' ? (
                  <Pause size={18} strokeWidth={2.4} fill="currentColor" />
                ) : (
                  <Play size={18} strokeWidth={2.4} fill="currentColor" />
                )
              ) : (
                phase === 'running' ? 'Pause' : 'Resume'
              )}
            </button>
            <button
              onClick={handleComplete}
              disabled={elapsedSeconds < 1}
              style={{
                ...activePrimary,
                opacity: elapsedSeconds < 1 ? 0.35 : 1,
                cursor: elapsedSeconds < 1 ? 'default' : 'pointer',
              }}
            >
              {glass ? 'LOG' : 'Log Complete'}
            </button>
          </div>
        )}

        {phase === 'logging' && (
          <button disabled style={{ ...activePrimary, opacity: 0.5, cursor: 'default' }}>
            Logging…
          </button>
        )}

        {phase === 'done' && (
          <button onClick={onClose} style={activePrimary}>
            Done
          </button>
        )}

        {phase === 'error' && (
          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={onClose} style={activeSecondary}>
              Close
            </button>
            <button onClick={handleComplete} style={activePrimary}>
              Retry
            </button>
          </div>
        )}
      </>
    );
  };

  // Full-screen experience for both preset (2 KM / 3 KM) and open-ended (Start) sessions
  if (isFullscreen) {
    const showArc = progress > 0.001;
    const rawLoopProgress = phase === 'warmingUp' ? 0 : currentLiveMs / OPEN_MAX_MS;
    const lapNumber = Math.floor(rawLoopProgress) + 1;
    const loopProgress =
      rawLoopProgress > 0 && rawLoopProgress % 1 === 0 ? 1 : rawLoopProgress % 1;
    const hasLoopProgress = rawLoopProgress > 0.001;
    const loopDashOffset = LOOP_PERIMETER * (1 - loopProgress);
    const loopMarker = loopPoint(loopProgress);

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

        {isPreset ? (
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
                {`Cross Trainer · ${targetKm} KM`}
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

            {/* Center stage: hero circle + timer + distance */}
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
              {/* Preset Mode: Monochrome Progress Circle */}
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
                          {`${timeStr} left`} · 1 km = {MINUTES_PER_KM} min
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
                    {phase === 'warmingUp' ? `${targetKm?.toFixed(2)} KM` : `${km.toFixed(2)} KM`}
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
                    {phase === 'warmingUp'
                      ? `WARM UP · TARGET ${targetKm} KM`
                      : `${phase === 'paused' ? 'Paused · ' : ''}remaining · ${coveredKm.toFixed(2)} / ${targetKm?.toFixed(2)} km`}
                  </div>
                </div>
              )}
            </div>

            {/* Bottom thumb-zone controls */}
            <div style={{ width: '100%' }}>
              {renderControls()}
            </div>
          </div>
        ) : (
          /* Open-Ended Start Mode: Full-height Cross Trainer Background + 5 KM Loop Circuit + Bottom Timer & Glass Pills */
          <div
            style={{
              position: 'relative',
              width: '100%',
              minHeight: '100%',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              overflow: 'hidden',
            }}
          >
            {/* Concrete Cross Trainer photo background extending almost full page */}
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: '95%',
                pointerEvents: 'none',
                overflow: 'hidden',
              }}
            >
              <img
                src={CROSS_TRAINER_BG_URL}
                alt=""
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  objectPosition: 'center center',
                  pointerEvents: 'none',
                  userSelect: 'none',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background:
                    'linear-gradient(to bottom, rgba(242,242,237,0.82) 0%, rgba(242,242,237,0.52) 13%, rgba(242,242,237,0.14) 28%, rgba(242,242,237,0.04) 70%, rgba(242,242,237,0.58) 89%, #F2F2ED 100%)',
                  pointerEvents: 'none',
                }}
              />
            </div>

            {/* Foreground Layout */}
            <div
              style={{
                position: 'relative',
                zIndex: 1,
                maxWidth: 440,
                width: '100%',
                flex: 1,
                margin: '0 auto',
                padding: 'calc(20px + env(safe-area-inset-top)) 24px calc(32px + env(safe-area-inset-bottom))',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              {/* Top: Header + 5 KM Loop Circuit */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 18,
                  }}
                >
                  <p
                    style={{
                      fontFamily: "'Inter Variable', 'Inter', system-ui, sans-serif",
                      fontSize: '26px',
                      fontWeight: 400,
                      color: '#1a1a1a',
                      letterSpacing: '0.04em',
                      lineHeight: 1.05,
                      textTransform: 'uppercase',
                      margin: 0,
                    }}
                  >
                    Cross Trainer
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
                      color: '#1a1a1a',
                    }}
                    aria-label="Close"
                  >
                    <X size={24} strokeWidth={1.8} />
                  </button>
                </div>

                {/* 5 KM Loop Circuit with 1 KM tick lines & live center distance */}
                <div
                  style={{
                    position: 'relative',
                    width: '100%',
                    maxWidth: 392,
                    margin: '12px auto 0',
                  }}
                >
                  <svg
                    width="100%"
                    viewBox={`0 0 ${LOOP_W} ${LOOP_H}`}
                    style={{ display: 'block', overflow: 'visible' }}
                    aria-label="5 kilometre loop circuit progress"
                  >
                    <defs>
                      <linearGradient id="ct-blue-glass" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#0052FF" stopOpacity="0.65" />
                        <stop offset="50%" stopColor="#2B95FF" stopOpacity="0.72" />
                        <stop offset="100%" stopColor="#0044E5" stopOpacity="0.68" />
                      </linearGradient>
                      <linearGradient id="ct-blue-core" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#3B9EFF" />
                        <stop offset="50%" stopColor="#8FD4FF" />
                        <stop offset="100%" stopColor="#2B88FF" />
                      </linearGradient>
                      <filter id="ct-blue-glow-outer" x="-30%" y="-30%" width="160%" height="160%">
                        <feGaussianBlur stdDeviation="6" />
                      </filter>
                      <filter id="ct-blue-glow-core" x="-25%" y="-25%" width="150%" height="150%">
                        <feGaussianBlur stdDeviation="2" result="blur" />
                        <feMerge>
                          <feMergeNode in="blur" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                    </defs>

                    {/* Base thin black circuit track */}
                    <path
                      d={LOOP_PATH}
                      fill="none"
                      stroke="rgba(0,0,0,0.88)"
                      strokeWidth={1.5}
                      strokeLinejoin="round"
                    />

                    {/* Active clockwise blue glassmorphism glow progress */}
                    {hasLoopProgress && (
                      <g>
                        {/* Outer deep-blue atmospheric bloom */}
                        <path
                          d={LOOP_PATH}
                          fill="none"
                          stroke="#0055FF"
                          strokeOpacity={0.45}
                          strokeWidth={14}
                          strokeLinecap="round"
                          strokeDasharray={LOOP_PERIMETER}
                          strokeDashoffset={loopDashOffset}
                          filter="url(#ct-blue-glow-outer)"
                          style={{ transition: 'stroke-dashoffset 0.2s linear' }}
                        />
                        {/* Frosted translucent blue glass body */}
                        <path
                          d={LOOP_PATH}
                          fill="none"
                          stroke="url(#ct-blue-glass)"
                          strokeWidth={7.5}
                          strokeLinecap="round"
                          strokeDasharray={LOOP_PERIMETER}
                          strokeDashoffset={loopDashOffset}
                          style={{ transition: 'stroke-dashoffset 0.2s linear' }}
                        />
                        {/* Luminous cyan-blue inner glow core */}
                        <path
                          d={LOOP_PATH}
                          fill="none"
                          stroke="url(#ct-blue-core)"
                          strokeWidth={3.2}
                          strokeLinecap="round"
                          strokeDasharray={LOOP_PERIMETER}
                          strokeDashoffset={loopDashOffset}
                          filter="url(#ct-blue-glow-core)"
                          style={{ transition: 'stroke-dashoffset 0.2s linear' }}
                        />
                        {/* Crisp ice-blue glass specular highlight */}
                        <path
                          d={LOOP_PATH}
                          fill="none"
                          stroke="rgba(220, 245, 255, 0.9)"
                          strokeWidth={1.1}
                          strokeLinecap="round"
                          strokeDasharray={LOOP_PERIMETER}
                          strokeDashoffset={loopDashOffset}
                          style={{ transition: 'stroke-dashoffset 0.2s linear' }}
                        />
                      </g>
                    )}

                    {/* 1 KM marker lines & labels around the 5 KM loop */}
                    {LOOP_KM_TICKS.map(tick => {
                      const isStart = tick.kmVal === 0;
                      const reached =
                        lapNumber > 1 ||
                        (isStart ? rawLoopProgress >= 1 : km >= tick.kmVal);
                      const innerLen = isStart ? 7 : 5.5;
                      const outerLen = isStart ? 8 : 6.5;
                      const x1 = tick.x - tick.nx * innerLen;
                      const y1 = tick.y - tick.ny * innerLen;
                      const x2 = tick.x + tick.nx * outerLen;
                      const y2 = tick.y + tick.ny * outerLen;
                      const lx = tick.x + tick.nx * 20;
                      const ly = tick.y + tick.ny * 19;
                      const anchor =
                        Math.abs(tick.nx) < 0.25
                          ? 'middle'
                          : tick.nx > 0
                            ? 'start'
                            : 'end';

                      return (
                        <g key={tick.kmVal}>
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke={reached ? '#004CE6' : '#000000'}
                            strokeWidth={isStart ? 1.8 : 1.3}
                            strokeLinecap="round"
                          />
                          <text
                            x={lx}
                            y={ly}
                            textAnchor={anchor}
                            dominantBaseline="central"
                            fill={reached ? '#003EC7' : 'rgba(0,0,0,0.72)'}
                            fontSize="9"
                            fontWeight={reached ? '900' : '700'}
                            letterSpacing="0.08em"
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                          >
                            {tick.label}
                          </text>
                        </g>
                      );
                    })}

                    {/* Live position marker on the loop */}
                    <g>
                      <circle
                        cx={loopMarker.x}
                        cy={loopMarker.y}
                        r={hasLoopProgress ? 12 : 9.5}
                        fill={hasLoopProgress ? 'rgba(15, 110, 255, 0.34)' : 'rgba(0,0,0,0.12)'}
                        filter={hasLoopProgress ? 'url(#ct-blue-glow-core)' : undefined}
                        className={!hasLoopProgress && phase === 'warmingUp' ? 'ct-warmup-tick' : undefined}
                      />
                      <circle
                        cx={loopMarker.x}
                        cy={loopMarker.y}
                        r={4.5}
                        fill="#FFFFFF"
                        stroke={hasLoopProgress ? '#0A66FF' : '#000000'}
                        strokeWidth={2.25}
                      />
                    </g>
                  </svg>

                  {/* Center of the loop: live distance ticking along */}
                  <div
                    style={{
                      position: 'absolute',
                      left: '50%',
                      top: `${(LOOP_CY / LOOP_H) * 100}%`,
                      transform: 'translate(-50%, -50%)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      pointerEvents: 'none',
                      textAlign: 'center',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '9px',
                        fontWeight: 800,
                        letterSpacing: '0.2em',
                        color: 'rgba(0,0,0,0.55)',
                        textTransform: 'uppercase',
                        marginBottom: 4,
                      }}
                    >
                      {lapNumber > 1 ? `LAP ${lapNumber} · 5 KM` : 'DISTANCE'}
                    </span>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        gap: 5,
                      }}
                    >
                      <span
                        style={{
                          fontSize: '2.35rem',
                          fontWeight: 900,
                          letterSpacing: '-0.03em',
                          color: '#000000',
                          lineHeight: 1,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {km.toFixed(2)}
                      </span>
                      <span
                        style={{
                          fontSize: '0.85rem',
                          fontWeight: 800,
                          letterSpacing: '0.1em',
                          color: 'rgba(0,0,0,0.72)',
                          textTransform: 'uppercase',
                        }}
                      >
                        KM
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom: Timer sitting just above Glassmorphic Pause & LOG pills */}
              <div style={{ width: '100%' }}>
                {(phase === 'logging' || phase === 'done' || phase === 'error') ? (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      marginBottom: 24,
                    }}
                  >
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
                            color: 'rgba(0,0,0,0.45)',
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
                              color: 'rgba(0,0,0,0.45)',
                              textTransform: 'uppercase',
                              textAlign: 'center',
                            }}
                          >
                            Saved to Supabase
                            <br />
                            {`${timeStr} elapsed`} · 1 km = {MINUTES_PER_KM} min
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'center',
                      marginBottom: 20,
                    }}
                  >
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
                  </div>
                )}

                {/* Bottom glassmorphic thumb-zone controls */}
                <div style={{ width: '100%' }}>
                  {renderControls(true)}
                </div>
              </div>
            </div>
          </div>
        )}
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
