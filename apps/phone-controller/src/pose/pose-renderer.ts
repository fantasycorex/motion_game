import { DrawingUtils, PoseLandmarker, type PoseLandmarkerResult } from '@mediapipe/tasks-vision';

export class PoseRenderer {
  private readonly context: CanvasRenderingContext2D;
  private readonly drawing: DrawingUtils;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D is unavailable');
    this.context = context;
    this.drawing = new DrawingUtils(context);
  }

  resize(width: number, height: number): void {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  draw(result: PoseLandmarkerResult, selectedIndex: number): void {
    const { width, height } = this.canvas;
    this.context.clearRect(0, 0, width, height);
    const landmarks = result.landmarks[selectedIndex];
    if (!landmarks) return;
    this.context.save();
    this.context.translate(width, 0);
    this.context.scale(-1, 1);
    this.drawing.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS, {
      color: '#4de7c8',
      lineWidth: 3,
    });
    this.drawing.drawLandmarks(landmarks, {
      color: '#ffffff',
      fillColor: '#172b49',
      lineWidth: 1,
      radius: 3,
    });
    this.context.restore();
  }

  clear(): void {
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}
