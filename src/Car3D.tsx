import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Group } from 'three';
import { useGLTF } from '@react-three/drei';

interface Car3DProps {
  playerX: number;
  curve: number;
  carAnimation: string;
}

export function Car3D({ playerX, curve, carAnimation }: Car3DProps) {
  const groupRef = useRef<Group>(null);
  const { scene } = useGLTF('/ferrari.glb');

  useFrame((state, delta) => {
    if (!groupRef.current) return;

    // Smoothly animate the car's X position based on physics
    const targetX = playerX * 3; 
    groupRef.current.position.x += (targetX - groupRef.current.position.x) * 10 * delta;

    // Lean into turns (roll)
    const targetZRot = -playerX * 0.15;
    groupRef.current.rotation.z += (targetZRot - groupRef.current.rotation.z) * 10 * delta;

    // Steer (yaw)
    const targetYRot = (playerX * -0.2) + (curve * -0.1);
    groupRef.current.rotation.y += (targetYRot - groupRef.current.rotation.y) * 10 * delta;
    
    // Animations (Bumping and Shaking)
    if (carAnimation === 'bump') {
      groupRef.current.position.y = -1.5 + Math.sin(state.clock.elapsedTime * 25) * 0.05;
    } else if (carAnimation === 'shake-violent') {
      groupRef.current.position.y = -1.5 + (Math.random() * 0.15);
      groupRef.current.position.x += (Math.random() - 0.5) * 0.2;
    } else if (carAnimation === 'spin') {
      // Fishtail
      groupRef.current.rotation.y = Math.sin(state.clock.elapsedTime * 10) * 0.5;
      groupRef.current.position.x += Math.sin(state.clock.elapsedTime * 10) * 0.1;
    } else {
      groupRef.current.position.y += (-1.5 - groupRef.current.position.y) * 10 * delta; // return to idle
    }
  });

  // The Ferrari model is facing +Z usually, so we rotate it by Math.PI to face away from camera
  return (
    <group ref={groupRef} position={[0, -1.5, 0]}>
      <primitive object={scene} scale={[1, 1, 1]} rotation={[0, 0, 0]} />
    </group>
  );
}

// Preload the model so it loads instantly
useGLTF.preload('/ferrari.glb');
