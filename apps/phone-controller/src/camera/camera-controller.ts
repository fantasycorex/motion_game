export interface CameraStats {
  fps: number;
  width: number;
  height: number;
}

export class CameraController {
  private stream?: MediaStream;
  private frameCount = 0;
  private frameWindowStarted = performance.now();
  private fps = 0;

  constructor(private readonly video: HTMLVideoElement) {}

  async start(): Promise<void> {
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 640, max: 960 },
        height: { ideal: 480, max: 720 },
        frameRate: { ideal: 30, max: 30 },
      },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  markFrame(now = performance.now()): CameraStats {
    this.frameCount += 1;
    const elapsed = now - this.frameWindowStarted;
    if (elapsed >= 1000) {
      this.fps = (this.frameCount * 1000) / elapsed;
      this.frameCount = 0;
      this.frameWindowStarted = now;
    }
    return { fps: this.fps, width: this.video.videoWidth, height: this.video.videoHeight };
  }

  stop(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = undefined;
    this.video.srcObject = null;
  }
}
