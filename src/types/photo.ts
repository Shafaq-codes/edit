import type { BlendMode, BlurShape } from './editor';

export interface PhotoAdjustments {
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  exposure: number; // -100 to 100
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  temperature: number; // -100 to 100
  sharpness: number; // 0 to 100
  vignette: number; // 0 to 100
  blur: number; // 0 to 20
  grain: number; // 0 to 100
  preset: string; // 'none' | 'cinematic' | 'warm' | 'cool' | 'vintage' | 'bw' | 'vivid' | 'moody' | 'matte'
}

export const DEFAULT_PHOTO_ADJUSTMENTS: PhotoAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  sharpness: 0,
  vignette: 0,
  blur: 0,
  grain: 0,
  preset: 'none',
};

export interface PhotoCrop {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0.05..1
  h: number; // 0.05..1
}

export interface PhotoBlurLayer {
  id: string;
  shape: Extract<BlurShape, 'square' | 'circle' | 'rounded' | 'heart' | 'star'>;
  x: number; // 0..100 (%)
  y: number; // 0..100 (%)
  width: number; // 5..100 (%)
  height: number; // 5..100 (%)
  blurAmount: number; // 2..50
  rotation: number;
}

export interface PhotoImageLayer {
  id: string;
  mediaId: string;
  name: string;
  x: number; // 0..100 (%)
  y: number; // 0..100 (%)
  width: number; // 5..100 (%)
  opacity: number; // 0..100
  rotation: number;
  blendMode: BlendMode;
}

export interface PhotoTextLayer {
  id: string;
  text: string;
  x: number; // 0..100 (%)
  y: number; // 0..100 (%)
  fontFamily: string;
  fontSize: number; // px relative to 1080 height
  fontWeight: number;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  bgColor: string;
  bgOpacity: number; // 0..100
  bgPadding: number;
  bgRadius: number;
  shadow: boolean;
  opacity: number;
  rotation: number;
}

export interface PhotoDrawStroke {
  id: string;
  tool: 'pen' | 'highlighter' | 'eraser';
  color: string;
  size: number; // px relative to 1080 height
  points: { x: number; y: number }[]; // normalized 0..1
}

export interface PhotoProjectState {
  baseMediaId: string | null;
  baseWidth: number;
  baseHeight: number;
  frameWidth: number;
  frameHeight: number;
  fitMode: 'contain' | 'cover' | 'blur-bg' | 'color-bg';
  frameBgColor: string;
  crop: PhotoCrop;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  adjustments: PhotoAdjustments;
  faceLight: {
    enabled: boolean;
    intensity: number;
    softness: number;
    detectedBox?: { x: number; y: number; w: number; h: number } | null;
  };
  bgRemoval: {
    enabled: boolean;
    mode: 'transparent' | 'color' | 'gradient' | 'image';
    bgColor: string;
    gradientStart: string;
    gradientEnd: string;
    bgMediaId: string | null;
  };
  blurLayers: PhotoBlurLayer[];
  imageLayers: PhotoImageLayer[];
  textLayers: PhotoTextLayer[];
  drawStrokes: PhotoDrawStroke[];
}

export type PhotoSelection =
  | { kind: 'blur'; id: string }
  | { kind: 'image'; id: string }
  | { kind: 'text'; id: string }
  | null;
