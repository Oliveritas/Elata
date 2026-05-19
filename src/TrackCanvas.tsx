import React, { useEffect, useRef, useState } from 'react';
import { RacingEngine, type EngineState } from './RacingEngine';
import { Canvas } from '@react-three/fiber';
import { Environment } from '@react-three/drei';
import { Car3D } from './Car3D';

interface TrackCanvasProps {
  currentBpm: number | null;
  baselineBpm: number;
  phase: string;
  isSignalGood: boolean;
  carAnimation: string;
}

export function TrackCanvas({ currentBpm, baselineBpm, phase, isSignalGood, carAnimation }: TrackCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [engineState, setEngineState] = useState<Partial<EngineState>>({ playerX: 0 });

  useEffect(() => {
    if (!canvasRef.current) return;

    const engine = new RacingEngine(canvasRef.current);
    engineRef.current = engine;

    const handleResize = () => {
      if (containerRef.current && canvasRef.current) {
        canvasRef.current.width = containerRef.current.clientWidth;
        canvasRef.current.height = containerRef.current.clientHeight;
      }
    };

    window.addEventListener('resize', handleResize);
    handleResize(); // Initial size

    engine.start();

    const handleTick = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      setEngineState(detail);
    };

    canvasRef.current.addEventListener('engineTick', handleTick);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (canvasRef.current) canvasRef.current.removeEventListener('engineTick', handleTick);
      engine.stop();
    };
  }, []);

  // Sync React state to engine physics
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (!isSignalGood) {
      // Rapid deceleration if signal lost
      engine.updateThrottle(0);
      return;
    }

    if (phase === 'warmup' || phase === 'grid') {
      engine.updateThrottle(0);
      return;
    }

    // Map BPM to a target speed.
    // Let's say baselineBpm = 0.4 max speed, baseline+15 = 1.0 max speed.
    if (currentBpm != null) {
      const minBpm = baselineBpm - 20;
      const maxBpm = baselineBpm + 20;
      let percent = (currentBpm - minBpm) / (maxBpm - minBpm);
      percent = Math.max(0.1, Math.min(1.0, percent)); // always move a little bit
      
      const targetSpeed = percent * engine.maxSpeed;
      engine.updateThrottle(targetSpeed);
    }
  }, [currentBpm, baselineBpm, phase, isSignalGood]);

  // Visual effects based on physics
  const playerXPercent = ((engineState.playerX || 0) / 1.5) * 50; // Map -1.5..1.5 to -50%..50%
  const leanAngle = (engineState.playerX || 0) * 10; // lean the car slightly when sliding

  return (
    <div className="track-environment" ref={containerRef}>
      <canvas ref={canvasRef} className="track-canvas" />
      
      {/* 3D Car Overlay */}
      <div style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
        <Canvas shadows camera={{ position: [0, 3.5, 12], fov: 45 }}>
          <ambientLight intensity={0.5} />
          <spotLight position={[0, 10, 10]} angle={0.3} penumbra={1} intensity={2} castShadow />
          <directionalLight position={[-10, 10, -10]} intensity={1.5} color="#ffffff" />
          <Environment preset="city" />
          <Car3D playerX={engineState.playerX || 0} curve={engineState.curve || 0} carAnimation={carAnimation} />
        </Canvas>
      </div>
    </div>
  );
}
