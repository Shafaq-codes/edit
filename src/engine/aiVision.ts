import { FaceDetector, FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

let faceDetectorPromise: Promise<FaceDetector | null> | null = null;
let segmenterPromise: Promise<ImageSegmenter | null> | null = null;

async function getVisionWasm() {
  return FilesetResolver.forVisionTasks(
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
  );
}

export async function getFaceDetector(): Promise<FaceDetector | null> {
  if (!faceDetectorPromise) {
    faceDetectorPromise = (async () => {
      try {
        const vision = await getVisionWasm();
        return await FaceDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
            delegate: 'GPU',
          },
          runningMode: 'IMAGE',
        });
      } catch (err) {
        console.warn('MediaPipe FaceDetector fallback:', err);
        return null;
      }
    })();
  }
  return faceDetectorPromise;
}

export async function getSelfieSegmenter(): Promise<ImageSegmenter | null> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      try {
        const vision = await getVisionWasm();
        return await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
            delegate: 'GPU',
          },
          runningMode: 'IMAGE',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      } catch (err) {
        console.warn('MediaPipe ImageSegmenter fallback:', err);
        return null;
      }
    })();
  }
  return segmenterPromise;
}

export async function detectPrimaryFaceBox(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
): Promise<{ x: number; y: number; w: number; h: number } | null> {
  const detector = await getFaceDetector();
  if (!detector) return null;
  try {
    const res = detector.detect(source);
    const det = res.detections?.[0];
    if (!det?.boundingBox) return null;
    const sw =
      source instanceof HTMLVideoElement
        ? source.videoWidth
        : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
    const sh =
      source instanceof HTMLVideoElement
        ? source.videoHeight
        : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;
    if (!sw || !sh) return null;

    return {
      x: det.boundingBox.originX / sw,
      y: det.boundingBox.originY / sh,
      w: det.boundingBox.width / sw,
      h: det.boundingBox.height / sh,
    };
  } catch {
    return null;
  }
}

export function segmentPersonMask(
  segmenter: ImageSegmenter,
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
): Float32Array | null {
  try {
    const result = segmenter.segment(source);
    const mask = result.confidenceMasks?.[0];
    if (!mask) return null;
    return mask.getAsFloat32Array();
  } catch {
    return null;
  }
}
