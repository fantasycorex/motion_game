export class CameraPreview {
  private container: HTMLElement | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private isPaired = false;
  private isCameraActive = false;

  init(): void {
    this.createDom();
  }

  setPhoneConnected(connected: boolean): void {
    this.isPaired = connected;
    if (connected) {
      void this.startCamera();
    } else {
      this.stopCamera();
    }
  }

  async startCamera(): Promise<void> {
    if (this.isCameraActive) return;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' },
        audio: false,
      });
      if (this.video) {
        this.video.srcObject = this.stream;
        await this.video.play();
      }
      this.isCameraActive = true;
      this.updateVisibility();
    } catch (error) {
      console.warn('Could not access webcam stream for bottom-left preview.', error);
      this.isCameraActive = false;
      this.updateVisibility();
    }
  }

  stopCamera(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
    }
    this.isCameraActive = false;
    this.updateVisibility();
  }

  private createDom(): void {
    const existing = document.getElementById('camera-preview-box');
    if (existing) existing.remove();

    const box = document.createElement('div');
    box.id = 'camera-preview-box';
    box.className = 'camera-preview-box';
    box.style.display = 'none';

    box.innerHTML = `
      <div class="camera-preview-header">
        <span class="camera-live-dot"></span>
        <span id="camera-status-text">LIVE CAMERA</span>
      </div>
      <div class="camera-video-wrapper">
        <video id="camera-preview-video" autoplay playsinline muted></video>
      </div>
    `;

    document.getElementById('game-root')?.appendChild(box);

    this.container = box;
    this.video = box.querySelector('#camera-preview-video');
  }

  private updateVisibility(): void {
    if (!this.container) return;
    // Show only if camera is paired & active
    const show = this.isPaired && this.isCameraActive;
    this.container.style.display = show ? 'flex' : 'none';
  }
}
