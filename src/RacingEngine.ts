// Pseudo-3D Racing Engine (Outrun Style)
// Renders a fast-paced 3D track using HTML5 Canvas primitives.

export interface EngineState {
  speed: number;        // Current speed of the car
  maxSpeed: number;
  playerX: number;      // Player's horizontal position (-1 to 1 is on road)
  curve: number;        // Current curve of the track
  trackPosition: number;// How far along the track we are
}

interface Point {
  world: { x: number; y: number; z: number };
  camera: { x: number; y: number; z: number };
  screen: { x: number; y: number; scale: number; w: number };
}

interface Segment {
  index: number;
  p1: Point;
  p2: Point;
  curve: number;
  color: { road: string; grass: string; rumble: string; lane: string };
}

const ROAD_WIDTH = 2000;
const SEGMENT_LENGTH = 200;
const RUMBLE_WIDTH = 120;
const DRAW_DISTANCE = 300;
const CAMERA_HEIGHT = 1000;
const CAMERA_DEPTH = 1 / Math.tan((100 * Math.PI) / 180 / 2); // FOV

const COLORS = {
  LIGHT: { road: '#222', grass: '#050505', rumble: '#ffffff', lane: '#00f0ff' },
  DARK:  { road: '#1a1a1a', grass: '#080808', rumble: '#cc0000', lane: 'transparent' }
};

export class RacingEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private segments: Segment[] = [];
  private trackLength: number = 0;
  
  // Game State
  private position: number = 0; // Z position in the world
  public playerX: number = 0;
  public speed: number = 0;
  
  // Physics config
  public maxSpeed: number = SEGMENT_LENGTH * 60; // top speed
  private centrifugalForce: number = 0.3;
  private offRoadFriction: number = 0.95;

  private animationFrameId: number | null = null;
  private lastTime: number = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.resetTrack();
  }

  private resetTrack() {
    this.segments = [];
    
    // Build a dynamic track with random curves
    const numSegments = 2000;
    
    let currentCurve = 0;
    for (let i = 0; i < numSegments; i++) {
      // Change curve every 100 segments
      if (i % 100 === 0) {
        // High speed sections have gentle curves, "bumpy/zen" sections have sharp curves
        // We just build a random track here, but we could make it infinite
        currentCurve = (Math.random() - 0.5) * 8; 
        if (i < 200) currentCurve = 0; // Start straight
      }

      // Smooth the curve transition
      const actualCurve = currentCurve * Math.sin((i % 100) / 100 * Math.PI);

      this.segments.push({
        index: i,
        p1: { world: { x: 0, y: 0, z: i * SEGMENT_LENGTH }, camera: { x: 0, y: 0, z: 0 }, screen: { x: 0, y: 0, scale: 0, w: 0 } },
        p2: { world: { x: 0, y: 0, z: (i + 1) * SEGMENT_LENGTH }, camera: { x: 0, y: 0, z: 0 }, screen: { x: 0, y: 0, scale: 0, w: 0 } },
        curve: actualCurve,
        color: Math.floor(i / 3) % 2 ? COLORS.DARK : COLORS.LIGHT
      });
    }
    
    this.trackLength = this.segments.length * SEGMENT_LENGTH;
  }

  private findSegment(z: number): Segment {
    return this.segments[Math.floor(z / SEGMENT_LENGTH) % this.segments.length];
  }

  private project(p: Point, cameraX: number, cameraY: number, cameraZ: number, width: number, height: number) {
    p.camera.x = (p.world.x || 0) - cameraX;
    p.camera.y = (p.world.y || 0) - cameraY;
    p.camera.z = (p.world.z || 0) - cameraZ;
    
    p.screen.scale = CAMERA_DEPTH / p.camera.z;
    p.screen.x = Math.round((width / 2) + (p.screen.scale * p.camera.x * width / 2));
    p.screen.y = Math.round((height / 2) - (p.screen.scale * p.camera.y * height / 2));
    p.screen.w = Math.round(p.screen.scale * ROAD_WIDTH * width / 2);
  }

  private drawPolygon(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);
    this.ctx.lineTo(x3, y3);
    this.ctx.lineTo(x4, y4);
    this.ctx.closePath();
    this.ctx.fill();
  }

  private render(dt: number) {
    const width = this.canvas.width;
    const height = this.canvas.height;
    
    // Clear screen
    this.ctx.fillStyle = '#050505'; // sky color
    this.ctx.fillRect(0, 0, width, height);

    const baseSegment = this.findSegment(this.position);
    const basePercent = (this.position % SEGMENT_LENGTH) / SEGMENT_LENGTH;
    
    // Physics: Centrifugal force pushes the car out on curves based on speed
    const speedPercent = this.speed / this.maxSpeed;
    const dx = dt * 2 * speedPercent; 
    
    // Centrifugal force pushes outside the curve
    const curveForce = dx * speedPercent * baseSegment.curve * this.centrifugalForce;
    
    // Auto-steering (the "driver" trying to stay in the center)
    // The driver steers towards 0. 
    // If curveForce is stronger than the max steering capability, the car slides out!
    const autoSteerForce = this.playerX * dt * 2.0; // strength of auto-steer

    this.playerX = this.playerX - curveForce - autoSteerForce;
    
    // Off-road friction
    if (Math.abs(this.playerX) > 1.2) {
      this.speed *= this.offRoadFriction;
    }
    // Limit player X so they don't fly off to infinity
    this.playerX = Math.max(-1.5, Math.min(1.5, this.playerX));

    let dxWorld = -(baseSegment.curve * basePercent);
    let x = 0;
    let maxY = height; // For clipping hidden segments (hills)

    for (let n = 0; n < DRAW_DISTANCE; n++) {
      const segment = this.segments[(baseSegment.index + n) % this.segments.length];
      segment.p1.world.z = (baseSegment.index + n) * SEGMENT_LENGTH; // Handle loop wrap-around
      segment.p2.world.z = (baseSegment.index + n + 1) * SEGMENT_LENGTH;
      
      this.project(segment.p1, (this.playerX * ROAD_WIDTH) - x, CAMERA_HEIGHT, this.position - (segment.p1.world.z >= this.position ? 0 : this.trackLength), width, height);
      this.project(segment.p2, (this.playerX * ROAD_WIDTH) - x - dxWorld, CAMERA_HEIGHT, this.position - (segment.p2.world.z >= this.position ? 0 : this.trackLength), width, height);
      
      x = x + dxWorld;
      dxWorld = dxWorld + segment.curve;

      // Behind us or clipped by a hill
      if (segment.p1.camera.z <= CAMERA_DEPTH || segment.p2.screen.y >= maxY) continue;

      maxY = segment.p2.screen.y;

      const p1 = segment.p1.screen;
      const p2 = segment.p2.screen;

      // Draw Grass
      this.ctx.fillStyle = segment.color.grass;
      this.ctx.fillRect(0, p2.y, width, p1.y - p2.y);

      // Draw Rumble Strips
      const r1 = p1.w / 5; // rumble width
      const r2 = p2.w / 5;
      this.drawPolygon(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, segment.color.rumble);
      this.drawPolygon(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, segment.color.rumble);

      // Draw Road
      this.drawPolygon(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, segment.color.road);

      // Draw Center Lane
      if (segment.color.lane) {
        const l1 = p1.w / 40;
        const l2 = p2.w / 40;
        this.drawPolygon(p1.x - l1, p1.y, p1.x + l1, p1.y, p2.x + l2, p2.y, p2.x - l2, p2.y, segment.color.lane);
      }
    }
  }

  // Called from React to update throttle based on heart rate
  public updateThrottle(targetSpeed: number) {
    // Smoothly interpolate current speed to target speed
    this.speed += (targetSpeed - this.speed) * 0.05;
    this.speed = Math.max(0, Math.min(this.maxSpeed, this.speed));
  }

  private loop = (timestamp: number) => {
    if (!this.lastTime) this.lastTime = timestamp;
    const dt = Math.min(1, (timestamp - this.lastTime) / 1000); // capped at 1 second to prevent huge jumps
    this.lastTime = timestamp;

    this.position += this.speed * dt;
    if (this.position >= this.trackLength) {
      this.position -= this.trackLength;
    }

    this.render(dt);
    
    // Dispatch an event so React can read the engine state (like playerX to move the car sprite)
    this.canvas.dispatchEvent(new CustomEvent('engineTick', {
      detail: { playerX: this.playerX, speed: this.speed, maxSpeed: this.maxSpeed, curve: this.findSegment(this.position).curve }
    }));

    this.animationFrameId = requestAnimationFrame(this.loop);
  };

  public start() {
    this.lastTime = 0;
    this.animationFrameId = requestAnimationFrame(this.loop);
  }

  public stop() {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
  }
}
