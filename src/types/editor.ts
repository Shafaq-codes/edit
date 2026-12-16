export type EditorMode = 'home' | 'video' | 'photo';

export type AspectRatioId =
  | '16:9'
  | '9:16'
  | '1:1'
  | '4:5'
  | '4:3'
  | 'custom';

export interface AspectRatioConfig {
  id: AspectRatioId;
  label: string;
  width: number;
  height: number;
}

export const ASPECT_RATIO_PRESETS: AspectRatioConfig[] = [
  { id: '16:9', label: 'YouTube (16:9)', width: 1920, height: 1080 },
  { id: '9:16', label: 'TikTok / Reels (9:16)', width: 1080, height: 1920 },
  { id: '1:1', label: 'Square (1:1)', width: 1080, height: 1080 },
  { id: '4:5', label: 'Instagram Post (4:5)', width: 1080, height: 1350 },
  { id: '4:3', label: 'Classic (4:3)', width: 1440, height: 1080 },
];

export type MediaType = 'video' | 'audio' | 'image';

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaType;
  mimeType: string;
  size: number;
  duration: number; // seconds (0 for images)
  width?: number;
  height?: number;
  waveform?: number[]; // normalized 0..1 peaks for audio/video
  thumbnailUrl?: string;
}

export interface ColorGrading {
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  exposure: number; // -100 to 100
  temperature: number; // -100 (cool) to 100 (warm)
  vignette: number; // 0 to 100
  blur: number; // 0 to 20
  preset: string; // 'none' | 'cinematic' | 'warm' | 'cool' | 'vintage' | 'bw' | 'vivid'
}

export const DEFAULT_COLOR_GRADING: ColorGrading = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  temperature: 0,
  vignette: 0,
  blur: 0,
  preset: 'none',
};

export interface ChromaKeyConfig {
  enabled: boolean;
  color: string; // hex e.g. '#00ff00'
  similarity: number; // 0 to 100
  smoothness: number; // 0 to 100
  spillReduction: number; // 0 to 100
}

export interface BackgroundRemovalConfig {
  enabled: boolean;
  mode: 'transparent' | 'color' | 'blur';
  bgColor: string;
  blurAmount: number;
}

export interface FaceLightConfig {
  enabled: boolean;
  intensity: number; // 0 to 100
  softness: number; // 0 to 100
  detectedBox?: { x: number; y: number; w: number; h: number } | null;
}

export interface SpeedCurvePoint {
  t: number; // normalized 0..1 along clip duration
  speed: number; // 0.25 to 4.0
}

export interface StabilizationFrame {
  t: number; // source time
  dx: number; // normalized offset
  dy: number;
}

export interface StabilizationConfig {
  enabled: boolean;
  strength: number; // 0 to 100
  frames: StabilizationFrame[];
}

export type TransitionType =
  | 'none'
  | 'fade'
  | 'dissolve'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'zoom-in'
  | 'zoom-out'
  | 'wipe-left'
  | 'blur'
  | 'glitch'
  | 'spin';

export interface TransitionConfig {
  type: TransitionType;
  duration: number; // seconds (0.2 to 2.0)
}

export type BlendMode = 'source-over' | 'multiply' | 'screen' | 'overlay' | 'lighten' | 'darken';

export interface ClipKeyframe {
  id: string;
  time: number; // local seconds relative to clip start (0 .. clip.duration)
  opacity: number; // 0 to 100
  scale: number; // 0.2 to 3
  posX: number; // -100 to 100
  posY: number; // -100 to 100
  rotation: number; // -180 to 180
}

export interface VideoClip {
  id: string;
  mediaId: string;
  name: string;
  mediaType: 'video' | 'image';
  startTime: number; // position on timeline (seconds)
  duration: number; // timeline duration (seconds)
  sourceStart: number; // trim in-point in source media (seconds)
  sourceDuration: number; // total source media duration
  volume: number; // 0 to 200 (%)
  muted: boolean;
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  noiseReduction: boolean;
  speed: number; // base speed 0.25 to 4
  speedCurve: SpeedCurvePoint[]; // optional speed ramp points
  reverse: boolean;
  freezeFrame: boolean;
  fitMode: 'contain' | 'cover' | 'blur-bg';
  scale: number; // 0.2 to 3
  posX: number; // -100 to 100 (%)
  posY: number; // -100 to 100 (%)
  rotation: number; // degrees
  flipH: boolean;
  flipV: boolean;
  opacity: number; // 0 to 100
  blendMode: BlendMode;
  colorGrading: ColorGrading;
  chromaKey: ChromaKeyConfig;
  bgRemoval: BackgroundRemovalConfig;
  faceLight: FaceLightConfig;
  stabilization: StabilizationConfig;
  transitionIn: TransitionConfig;
  beatPulse: boolean; // auto zoom pulse on beat markers
  keyframes?: ClipKeyframe[];
  linkedMainClipId?: string;
  linkedOffset?: number;
  smoothSlowMo?: boolean;
}

export interface AudioClip {
  id: string;
  mediaId: string;
  name: string;
  startTime: number;
  duration: number;
  sourceStart: number;
  sourceDuration: number;
  volume: number; // 0 to 200
  muted: boolean;
  fadeIn: number;
  fadeOut: number;
  noiseReduction: boolean;
  speed: number;
}

export type TextAnimationType =
  | 'none'
  | 'fade'
  | 'pop'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'typewriter'
  | 'bounce';

export interface TextOverlay {
  id: string;
  text: string;
  startTime: number;
  duration: number;
  x: number; // 0 to 100 (%)
  y: number; // 0 to 100 (%)
  fontFamily: string;
  fontSize: number; // px relative to 1080p height
  fontWeight: number;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  bgColor: string;
  bgOpacity: number; // 0 to 100
  bgPadding: number;
  bgRadius: number;
  shadow: boolean;
  align: 'left' | 'center' | 'right';
  opacity: number;
  rotation: number;
  animation: TextAnimationType;
  animationDuration: number;
}

export interface ImageOverlay {
  id: string;
  mediaId: string;
  name: string;
  startTime: number;
  duration: number;
  x: number; // 0 to 100 (%)
  y: number; // 0 to 100 (%)
  width: number; // % of canvas width
  opacity: number; // 0 to 100
  rotation: number;
  blendMode: BlendMode;
}

export type BlurShape =
  | 'rectangle'
  | 'square'
  | 'circle'
  | 'oval'
  | 'rounded'
  | 'diamond'
  | 'star'
  | 'heart';

export interface BlurOverlay {
  id: string;
  shape: BlurShape;
  startTime: number;
  duration: number;
  x: number; // 0 to 100 (%)
  y: number; // 0 to 100 (%)
  width: number; // 5 to 100 (% of canvas width)
  height: number; // 5 to 100 (% of canvas height)
  blurAmount: number; // 2 to 50 px
  rotation: number; // degrees
  opacity: number; // 0 to 100
}

export interface BeatMarker {
  id: string;
  time: number; // seconds
  strength: number; // 0..1
}

import type { PhotoProjectState } from './photo';

export interface ProjectData {
  id: string;
  name: string;
  type: 'video' | 'photo';
  createdAt: number;
  updatedAt: number;
  thumbnail?: string;
  aspectRatio: AspectRatioConfig;
  fps: number;
  masterMuted: boolean;
  mediaAssets: MediaAsset[];
  videoClips: VideoClip[];
  overlayClips?: VideoClip[];
  audioClips: AudioClip[];
  textOverlays: TextOverlay[];
  imageOverlays: ImageOverlay[];
  blurOverlays?: BlurOverlay[];
  beatMarkers: BeatMarker[];
  photoState?: PhotoProjectState;
}

export type SelectionTarget =
  | { kind: 'video'; id: string }
  | { kind: 'overlay'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'text'; id: string }
  | { kind: 'image'; id: string }
  | { kind: 'blur'; id: string }
  | null;
