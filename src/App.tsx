import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createRppgSession,
  type Metrics,
  type RppgSession,
  type RppgSessionDiagnostics,
} from '@elata-biosciences/rppg-web';
import rppgWasmJsUrl from '@elata-biosciences/rppg-web/pkg/rppg_wasm.js?url';
import rppgWasmBinaryUrl from '@elata-biosciences/rppg-web/pkg/rppg_wasm_bg.wasm?url';
import { TrackCanvas } from './TrackCanvas';

const EMPTY_METRICS: Metrics = {
  bpm: null,
  confidence: 0,
  signal_quality: 0,
};

type GamePhase = 'warmup' | 'grid' | 'bumpy' | 'straight';

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const sessionRef = useRef<RppgSession | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState('Requesting camera…');
  const [metrics, setMetrics] = useState<Metrics>(EMPTY_METRICS);
  const [diagnostics, setDiagnostics] = useState<RppgSessionDiagnostics | null>(null);

  // Game State
  const [score, setScore] = useState(0);
  const [phase, setPhase] = useState<GamePhase>('warmup');
  const [timeLeft, setTimeLeft] = useState(10); // 10s grid, 30s phases
  const [baselineBpm, setBaselineBpm] = useState<number>(75);
  const [smoothedBpm, setSmoothedBpm] = useState<number | null>(null);
  const [isSignalGood, setIsSignalGood] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);

  // Refs for tracking data across renders without triggering effects
  const bpmHistoryRef = useRef<number[]>([]);
  const calibrationDataRef = useRef<number[]>([]);
  const consecutiveBadSignalsRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  
  // Ref to hold game state for the timer to avoid clearing the interval
  const gameStateRef = useRef({
    phase,
    isSignalGood,
    smoothedBpm,
    baselineBpm,
  });

  // Keep the ref in sync with state
  useEffect(() => {
    gameStateRef.current = { phase, isSignalGood, smoothedBpm, baselineBpm };
  }, [phase, isSignalGood, smoothedBpm, baselineBpm]);

  const syncFromSession = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    const nextDiagnostics = session.getDiagnostics();
    const nextMetrics = session.getMetrics();
    
    setMetrics(nextMetrics);
    setDiagnostics(nextDiagnostics);
    
    if (nextDiagnostics.lastError) {
      setStatus(nextDiagnostics.lastError.message);
    } else if (
      nextDiagnostics.issues.includes('no_samples_yet') ||
      nextDiagnostics.issues.includes('insufficient_window') ||
      !nextDiagnostics.estimationAvailable
    ) {
      setStatus('Starting Engine — hold still.');
    } else {
      setStatus('Live');
    }

    // Advanced Logic: Smoothing and Signal Guard with Hysteresis
    const hasEstimation = nextDiagnostics.estimationAvailable && nextMetrics.bpm != null;
    const isQualityOkay = nextMetrics.confidence > 0.1 && nextMetrics.signal_quality > 0.1;
    
    if (hasEstimation && isQualityOkay) {
      consecutiveBadSignalsRef.current = 0;
      setIsSignalGood(true);

      // Keep a rolling window of 5 readings (about 2 seconds at 400ms interval)
      bpmHistoryRef.current.push(nextMetrics.bpm as number);
      if (bpmHistoryRef.current.length > 5) {
        bpmHistoryRef.current.shift();
      }
      const sum = bpmHistoryRef.current.reduce((a, b) => a + b, 0);
      setSmoothedBpm(sum / bpmHistoryRef.current.length);
    } else {
      consecutiveBadSignalsRef.current += 1;
      // Only switch to "Poor Signal" if it's been bad for 3 consecutive updates (~1.2 seconds)
      if (consecutiveBadSignalsRef.current >= 3) {
        setIsSignalGood(false);
      }
      
      // If we lose signal for a long time (4 seconds), reset the smoothed BPM
      if (consecutiveBadSignalsRef.current > 10) {
        bpmHistoryRef.current = [];
        setSmoothedBpm(null);
      }
    }

  }, []);

  // Initialize camera and rPPG
  useEffect(() => {
    let cancelled = false;
    let rppgIntervalId: ReturnType<typeof setInterval> | null = null;

    async function init() {
      const video = videoRef.current;
      if (!video) return;

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        setStatus('Camera unavailable — allow access and reload.');
        return;
      }

      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      video.srcObject = stream;
      await video.play().catch(() => undefined);

      const sampleRate = stream.getVideoTracks()[0]?.getSettings().frameRate ?? 30;
      setStatus('Starting rPPG…');

      try {
        const session = await createRppgSession({
          video,
          sampleRate,
          backend: 'auto',
          faceMesh: 'auto',
          wasmJsUrl: rppgWasmJsUrl,
          wasmBinaryUrl: rppgWasmBinaryUrl,
          enableTracker: { minBpm: 55, maxBpm: 150, numParticles: 200 },
          roiSmoothingAlpha: 0.25,
          useSkinMask: true,
          onDiagnostics: () => syncFromSession(),
          onError: (error) => setStatus(error.message),
        });

        if (cancelled) {
          await session.dispose();
          return;
        }

        sessionRef.current = session;
        syncFromSession();
        rppgIntervalId = setInterval(syncFromSession, 400);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : 'Could not start the rPPG session.');
      }
    }

    void init();

    return () => {
      cancelled = true;
      if (rppgIntervalId) clearInterval(rppgIntervalId);
      if (sessionRef.current) {
        void sessionRef.current.dispose();
        sessionRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [syncFromSession]);

  // Phase transition from Warmup -> Grid
  useEffect(() => {
    if (phase === 'warmup' && diagnostics?.estimationAvailable && smoothedBpm != null) {
      setPhase('grid');
      setTimeLeft(10);
    }
  }, [phase, diagnostics?.estimationAvailable, smoothedBpm]);

  // Game Loop
  useEffect(() => {
    if (phase === 'warmup') return; // Do not start the loop until we exit warmup

    const gameInterval = setInterval(() => {
      const state = gameStateRef.current;
      
      // If signal is bad and we are NOT on a straightaway, we pause the game timer
      const shouldPause = !state.isSignalGood && state.phase !== 'straight' && state.phase !== 'grid';
      
      if (!shouldPause) {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            // Phase Switch Logic
            if (state.phase === 'grid') {
              // Calculate Baseline speed
              const calData = calibrationDataRef.current;
              if (calData.length > 0) {
                const avg = calData.reduce((a, b) => a + b, 0) / calData.length;
                setBaselineBpm(Math.round(avg));
              }
              setPhase('bumpy');
              return 30;
            } else {
              setPhase((p) => (p === 'bumpy' ? 'straight' : 'bumpy'));
              return 30; // Reset timer
            }
          }
          return prev - 1;
        });
      }

      // Action logic during the tick
      if (state.phase === 'grid') {
         if (state.isSignalGood && state.smoothedBpm != null) {
            calibrationDataRef.current.push(state.smoothedBpm);
         }
      } else if (state.phase === 'bumpy' || state.phase === 'straight') {
        if (state.smoothedBpm != null) {
          if (state.phase === 'bumpy' && state.smoothedBpm <= (state.baselineBpm + 2)) {
            setScore((s) => s + 10);
          } else if (state.phase === 'straight' && state.smoothedBpm >= (state.baselineBpm + 15)) {
            setScore((s) => s + 10);
          }
        }
      }
    }, 1000);

    return () => clearInterval(gameInterval);
  }, [phase === 'warmup']); // Only reset the interval if we enter/exit warmup

  // Audio Engine Rev Loop
  useEffect(() => {
    if (!audioEnabled) return;
    
    let timeoutId: number;
    let isActive = true;

    const scheduleNextBeep = () => {
      if (!isActive) return;

      const state = gameStateRef.current;
      if (state.isSignalGood && state.smoothedBpm != null && state.smoothedBpm > 0 && state.phase !== 'warmup' && state.phase !== 'grid') {
        const ctx = audioCtxRef.current;
        if (ctx && ctx.state === 'running') {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          
          // Cartoonish Accelerating / Decelerating sounds
          const isAccelerating = state.phase === 'straight';
          osc.type = isAccelerating ? 'sawtooth' : 'triangle';
          
          // Base frequencies for cartoon vroom (up) and putt/decelerate (down)
          const startPitch = isAccelerating ? 100 : 250;
          const endPitch = isAccelerating ? 350 : 80;
          
          // Modulate based on heart rate difference
          const bpmMod = (state.smoothedBpm - state.baselineBpm) * 3;
          
          osc.frequency.setValueAtTime(Math.max(30, startPitch + bpmMod), ctx.currentTime);
          // Sweep up for acceleration, sweep down for deceleration
          osc.frequency.exponentialRampToValueAtTime(Math.max(30, endPitch + bpmMod), ctx.currentTime + 0.15);
          
          // Cartoony bouncy envelope
          gain.gain.setValueAtTime(0.0, ctx.currentTime);
          gain.gain.linearRampToValueAtTime(0.15, ctx.currentTime + 0.02); // quick attack
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15); // fade out
          
          osc.connect(gain);
          gain.connect(ctx.destination);
          
          osc.start();
          osc.stop(ctx.currentTime + 0.15);
        }
        
        // Faster revving if BPM is high
        const intervalMs = (60 / state.smoothedBpm) * 1000;
        timeoutId = window.setTimeout(scheduleNextBeep, intervalMs);
      } else {
        timeoutId = window.setTimeout(scheduleNextBeep, 500);
      }
    };

    scheduleNextBeep();

    return () => {
      isActive = false;
      clearTimeout(timeoutId);
    };
  }, [audioEnabled]);

  const toggleAudio = () => {
    if (!audioEnabled) {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
      setAudioEnabled(true);
    } else {
      setAudioEnabled(false);
    }
  };

  // Derived UI State
  let message = 'SYSTEM INITIALIZING...';
  let showOffTrackWarning = false;
  let carAnimation = 'idle';
  
  if (phase === 'grid') {
    message = 'PRE-RACE DIAGNOSTICS';
    if (!isSignalGood) showOffTrackWarning = true;
  } else if (phase === 'bumpy' || phase === 'straight') {
    if (!isSignalGood) {
      message = 'CAREFUL! YOU ARE GOING OFF TRACK!';
      showOffTrackWarning = true;
      carAnimation = 'spin';
    } else if (smoothedBpm != null) {
      if (phase === 'bumpy') {
        if (smoothedBpm <= (baselineBpm + 2)) {
          message = 'OPTIMAL RACING LINE';
          carAnimation = 'bump';
        } else {
          message = 'SLOW DOWN!';
          carAnimation = 'shake-violent';
        }
      } else {
        if (smoothedBpm >= (baselineBpm + 15)) {
          message = 'TOP SPEED REACHED';
          carAnimation = 'zoom';
        } else {
          message = 'ACCELERATE! PUSH HARDER!';
          carAnimation = 'idle';
        }
      }
    }
  }

  // Animation duration for the road speed (faster BPM = lower duration = faster scroll)
  const roadSpeed = smoothedBpm != null && smoothedBpm > 0 ? `${60 / smoothedBpm}s` : '0s';

  const bumpyTarget = baselineBpm + 2;
  const straightTarget = baselineBpm + 15;
  const gear = phase === 'warmup' ? '-' : phase === 'grid' ? 'N' : phase === 'bumpy' ? '1' : '6';

  // RPM Gauge logic: Min is baseline - 10, Max is baseline + 30
  const minBpm = baselineBpm - 10;
  const maxBpm = baselineBpm + 30;
  let rpmPercent = 0;
  if (smoothedBpm != null) {
     rpmPercent = Math.min(100, Math.max(0, ((smoothedBpm - minBpm) / (maxBpm - minBpm)) * 100));
  }

  const isCountdown = phase === 'grid' && timeLeft <= 5 && timeLeft > 0;
  const isGo = phase === 'bumpy' && timeLeft >= 28 && score === 0; // First 2s of the race

  return (
    <div 
      className={`app theme-${phase} ${showOffTrackWarning ? 'warning-active' : ''}`} 
      style={{ '--speed': roadSpeed } as React.CSSProperties}
    >
      {/* 3D Track Environment (Canvas Physics Engine) */}
      <TrackCanvas 
        currentBpm={smoothedBpm} 
        baselineBpm={baselineBpm} 
        phase={phase} 
        isSignalGood={isSignalGood} 
        carAnimation={carAnimation} 
      />
      
      {isCountdown && (
        <div className="gt-countdown-overlay">
          <div key={timeLeft} className="gt-countdown-number">{timeLeft}</div>
        </div>
      )}

      {isGo && (
        <div className="gt-countdown-overlay">
          <div className="gt-countdown-go">GO!</div>
        </div>
      )}

      {showOffTrackWarning && <div className="warning-overlay" />}

      <header className="game-header hud-header">
        <div className="brand">
          <span className="brand-name">HEART RATE RACER</span>
        </div>
        
        <button className={`audio-toggle ${audioEnabled ? 'on' : 'off'}`} onClick={toggleAudio}>
          {audioEnabled ? 'SOUND: ON' : 'SOUND: OFF'}
        </button>

        <div className="score-board">
          DIST: <span>{score}m</span>
        </div>
      </header>

      <main className="game-main">
        <section className="hud-center">
          
          {/* Main Telemetry Message */}
          <div className="telemetry-message">
            {message}
          </div>

          {/* RPM Gauge */}
          <div className="rpm-gauge-container">
            <div className="rpm-gauge-bg">
               <div className="rpm-bar" style={{ width: `${rpmPercent}%` }} />
               {/* Decorative tick marks */}
               {[...Array(10)].map((_, i) => (
                 <div key={i} className="rpm-tick" style={{ left: `${(i + 1) * 10}%` }} />
               ))}
               <div className="rpm-redline" />
            </div>
            <div className="rpm-labels">
               <span>x1000r/min</span>
               <span>REDLINE: {straightTarget}</span>
            </div>
          </div>

          {/* Central Dashboard */}
          <div className="dashboard">
            <div className="gear-indicator">
              <div className="gear-label">GEAR</div>
              <div className="gear-value">{gear}</div>
            </div>

            <div className="speedometer">
              <div className="speed-value">{smoothedBpm != null ? Math.round(smoothedBpm) : '000'}</div>
              <div className="speed-unit">BPM</div>
            </div>

            <div className="timing-info">
               <div className="timing-label">TIME REMAINING</div>
               <div className="timing-value">{(phase !== 'warmup') ? `00:${timeLeft.toString().padStart(2, '0')}` : '--:--'}</div>
            </div>
          </div>

          {/* Track Info */}
          <div className="track-info">
             <div className="track-section">
               SECTOR: {phase.toUpperCase()}
             </div>
             <div className="track-target">
               {phase === 'bumpy' && `TARGET: < ${bumpyTarget}`}
               {phase === 'straight' && `TARGET: > ${straightTarget}`}
               {phase === 'grid' && `CALIBRATING BASELINE...`}
             </div>
          </div>
        </section>

        {/* Picture-in-Picture Camera */}
        <div className="pip-camera hud-pip">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="stage-video"
          />
          <div className="pip-status">
            <span className={`status-dot ${isSignalGood ? 'live' : 'warn'}`} />
            {isSignalGood ? 'TRACKING ACTIVE' : 'NO SIGNAL'}
          </div>
        </div>
      </main>
    </div>
  );
}

