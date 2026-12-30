import type * as cocoSsdTypes from '@tensorflow-models/coco-ssd';
import type { DetectorSettings, ObjectClass } from '../types/aviation';
import {
  applyNMS,
  DEFAULT_DETECTOR_SETTINGS,
  detectMotionBlobsFromFrames,
  type RawDetection,
} from '../utils/cvTracker';

export type DetectorEngineStatus =
  | 'initializing'
  | 'coco_ssd_ready'
  | 'motion_fallback'
  | 'backend_onnx'
  | 'error';

const RELEVANT_CLASSES: Record<string, ObjectClass> = {
  airplane: 'aircraft',
  truck: 'vehicle',
  car: 'vehicle',
  bus: 'vehicle',
  person: 'person',
  bird: 'wildlife',
};

export interface DetectionFrameResult {
  detections: RawDetection[];
  inferenceMs: number;
  engine: DetectorEngineStatus;
}

/**
 * Browser CV detector service.
 * TensorFlow.js and COCO-SSD are dynamically imported ONLY when init() is called
 * (i.e. when a user actually loads a local video), keeping initial page load lean.
 */
export class VideoDetectorService {
  private model: cocoSsdTypes.ObjectDetection | null = null;
  private loadedModelBase: DetectorSettings['modelBase'] | null = null;
  private status: DetectorEngineStatus = 'initializing';
  private initPromise: Promise<DetectorEngineStatus> | null = null;
  private lastInitFailureMs = 0;
  private initRetries = 0;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private motionWidth = 240;
  private motionHeight = 135;
  private bgGray: Float32Array | null = null;
  private motionCanvas: HTMLCanvasElement;
  private motionCtx: CanvasRenderingContext2D | null;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.motionCanvas = document.createElement('canvas');
    this.motionCanvas.width = this.motionWidth;
    this.motionCanvas.height = this.motionHeight;
    this.motionCtx = this.motionCanvas.getContext('2d', { willReadFrequently: true });
  }

  public getStatus(): DetectorEngineStatus {
    return this.status;
  }

  public resetMotionModel(): void {
    this.bgGray = null;
  }

  public dispose(): void {
    if (this.model) {
      try {
        this.model.dispose();
      } catch {
        // Ignore backend disposal errors during teardown
      }
      this.model = null;
    }
    this.loadedModelBase = null;
    this.initPromise = null;
    this.bgGray = null;
  }

  public async init(
    modelBase: DetectorSettings['modelBase'] = 'lite_mobilenet_v2'
  ): Promise<DetectorEngineStatus> {
    if (this.model && this.loadedModelBase === modelBase) {
      return 'coco_ssd_ready';
    }
    if (this.initPromise && this.loadedModelBase === modelBase && this.status === 'initializing') {
      return this.initPromise;
    }

    // Dispose previous model weights before switching backbones to prevent WebGL VRAM leaks
    if (this.model && this.loadedModelBase !== modelBase) {
      try {
        this.model.dispose();
      } catch {
        // Ignore disposal errors
      }
      this.model = null;
    }

    this.loadedModelBase = modelBase;
    this.status = 'initializing';

    this.initPromise = (async () => {
      let timeoutId: number | undefined;
      try {
        const [tf, cocoSsd] = await Promise.all([
          import('@tensorflow/tfjs'),
          import('@tensorflow-models/coco-ssd'),
        ]);
        try {
          await tf.setBackend('webgl');
        } catch {
          await tf.setBackend('cpu');
        }
        await tf.ready();

        const loadModel = cocoSsd.load({ base: modelBase });
        const timeout = new Promise<never>((_, reject) => {
          timeoutId = window.setTimeout(() => reject(new Error('Model load timeout')), 60000);
        });
        this.model = await Promise.race([loadModel, timeout]);
        this.status = 'coco_ssd_ready';
        this.initRetries = 0;
        return this.status;
      } catch (err) {
        console.warn('[RunwayPulse CV] COCO-SSD init fallback to motion detector:', err);
        this.initPromise = null;
        this.lastInitFailureMs = Date.now();
        this.initRetries += 1;
        this.status = 'motion_fallback';
        return this.status;
      } finally {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      }
    })();

    return this.initPromise;
  }

  public async detect(
    video: HTMLVideoElement,
    settings: DetectorSettings = DEFAULT_DETECTOR_SETTINGS
  ): Promise<DetectionFrameResult> {
    const start = performance.now();

    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return { detections: [], inferenceMs: 0, engine: this.status };
    }

    // Retry neural net load once after transient cold-network timeout instead of locking fallback permanently
    if (
      !this.model &&
      this.status === 'motion_fallback' &&
      this.initRetries < 3 &&
      Date.now() - this.lastInitFailureMs > 8000
    ) {
      void this.init(settings.modelBase);
    }

    // 1. Primary path: real neural network object detection via COCO-SSD
    if (this.model && this.ctx) {
      const targetW = settings.modelBase === 'mobilenet_v2' ? 640 : 512;
      const aspect = video.videoHeight / video.videoWidth;
      const targetH = Math.round(targetW * aspect);
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
      this.ctx.drawImage(video, 0, 0, targetW, targetH);

      try {
        const predictions = await this.model.detect(
          this.canvas,
          14,
          Math.max(0.15, Math.min(0.85, settings.confidenceThreshold))
        );
        const raw: RawDetection[] = [];

        for (const p of predictions) {
          const objectClass = RELEVANT_CLASSES[p.class];
          if (!objectClass) continue;
          const [px, py, pw, ph] = p.bbox;
          const x = Math.max(0, (px / targetW) * 100);
          const y = Math.max(0, (py / targetH) * 100);
          const w = Math.min(100 - x, (pw / targetW) * 100);
          const h = Math.min(100 - y, (ph / targetH) * 100);

          // Keep smaller distant aircraft/birds instead of discarding <1.8% boxes
          if (w < 0.9 || h < 0.8) continue;
          raw.push({
            label: p.class,
            objectClass,
            confidence: p.score,
            box: { x, y, w, h },
          });
        }

        const detections = applyNMS(raw, settings.nmsIouThreshold);
        const inferenceMs = Number((performance.now() - start).toFixed(1));
        return { detections, inferenceMs, engine: 'coco_ssd_ready' };
      } catch (err) {
        console.warn('[RunwayPulse CV] COCO-SSD inference error:', err);
      }
    }

    // 2. Fallback path: calibrated pixel-differencing motion blob detector
    if (this.motionCtx) {
      this.motionCtx.drawImage(video, 0, 0, this.motionWidth, this.motionHeight);
      const imageData = this.motionCtx.getImageData(
        0,
        0,
        this.motionWidth,
        this.motionHeight
      );
      const data = imageData.data;
      const total = this.motionWidth * this.motionHeight;
      const gray = new Uint8Array(total);
      for (let i = 0; i < total; i++) {
        const o = i * 4;
        gray[i] = Math.round(data[o] * 0.299 + data[o + 1] * 0.587 + data[o + 2] * 0.114);
      }

      if (!this.bgGray) {
        this.bgGray = new Float32Array(gray);
        return {
          detections: [],
          inferenceMs: Number((performance.now() - start).toFixed(1)),
          engine: this.status,
        };
      }

      const detections = detectMotionBlobsFromFrames(
        gray,
        this.bgGray,
        this.motionWidth,
        this.motionHeight,
        settings.motionDiffThreshold,
        6
      );

      return {
        detections,
        inferenceMs: Number((performance.now() - start).toFixed(1)),
        engine: this.status === 'initializing' ? 'initializing' : 'motion_fallback',
      };
    }

    return { detections: [], inferenceMs: 0, engine: this.status };
  }
}
