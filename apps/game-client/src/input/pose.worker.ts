import { FilesetResolver, PoseLandmarker, type PoseLandmarkerResult } from '@mediapipe/tasks-vision';

let landmarker: PoseLandmarker | null = null;

self.onmessage = async (event: MessageEvent) => {
  const { type, data } = event.data;

  if (type === 'init') {
    const { wasmRoot, modelUrl } = data;
    try {
      let vision;
      try {
        vision = await FilesetResolver.forVisionTasks(wasmRoot);
      } catch (localErr) {
        console.warn('Local wasm load in worker failed, falling back to CDN:', localErr);
        vision = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm');
      }

      const baseOptions = { modelAssetPath: modelUrl };
      try {
        landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { ...baseOptions, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.3,
          minPosePresenceConfidence: 0.3,
          minTrackingConfidence: 0.3,
          outputSegmentationMasks: false,
        });
      } catch {
        landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { ...baseOptions, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.3,
          minPosePresenceConfidence: 0.3,
          minTrackingConfidence: 0.3,
          outputSegmentationMasks: false,
        });
      }

      self.postMessage({ type: 'init_done' });
    } catch (err) {
      self.postMessage({ type: 'init_error', error: String(err) });
    }
  } else if (type === 'detect') {
    const { bitmap, timestamp } = data;
    if (!landmarker) {
      if (bitmap && typeof bitmap.close === 'function') bitmap.close();
      self.postMessage({ type: 'detect_skipped' });
      return;
    }

    try {
      const result: PoseLandmarkerResult = landmarker.detectForVideo(bitmap, timestamp);
      bitmap.close();
      self.postMessage({
        type: 'detect_result',
        landmarks: result.landmarks,
        timestamp,
      });
    } catch (err) {
      if (bitmap && typeof bitmap.close === 'function') bitmap.close();
      self.postMessage({ type: 'detect_error', error: String(err) });
    }
  }
};
