// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

export type AnimalType = 'test-pattern' | 'photo';

// Id di una forma display definita in config/displays.json
export type DisplayId = string;

export type ColorMode = 'rgb' | 'bgr' | 'rgb565' | 'inverted' | 'grayscale';

export interface TestAnimationMeta {
  id: string;
  title: string;
  subtitle: string;
  subject: AnimalType;
  durationSec: number; // 1 to 10 seconds
  defaultFps: number;
  description: string;
  testPurpose: string;
  tags: string[];
  recommendedBg: string;
  isPhotoBased?: boolean;
  hasBanner?: boolean;
  imageUrl?: string; // foto di esempio: generata come una foto caricata dall'utente
  bannerText?: string; // testo di default del banner
}

export type ImageMotionEffect =
  | 'none'
  | 'zoom'
  | 'swirl'
  | 'pixelate'
  | 'hue-cycle'
  | 'glitch-rgb'
  | 'pan-float'
  | 'snow'
  | 'hearts'
  | 'sparkle'
  | 'border-lights'
  | 'shine'
  | 'reveal-pixel'
  | 'wipe-reveal';

export type BannerPosition = 'top' | 'bottom';
export type BannerDirection = 'rtl' | 'ltr'; // rtl: da destra verso sinistra

export interface BannerStyle {
  position: BannerPosition;
  backgroundColor: string;
  textColor: string;
  borderColor: string;
  borderWidth: number; // px, 0 = nessun bordo
  direction: BannerDirection;
  fontSize: number; // px
  fontWeight: 400 | 700;
  fontFamily: string; // famiglia CSS (di sistema o caricata con FontFace)
}

export type ColorFilter =
  | 'none'
  | 'bw'
  | 'sepia'
  | 'vivid'
  | 'warm'
  | 'cool'
  | 'vintage'
  // Look ispirati ai filtri di Instagram (approssimazioni, non le ricette originali)
  | 'clarendon'
  | 'gingham'
  | 'juno'
  | 'lark'
  | 'valencia'
  | 'xpro2'
  | 'lofi'
  | 'nashville'
  | 'retro1977'
  | 'hudson';

export interface RenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number; // 0 to 1
  timeSec: number;
  loopDurationSec: number;
  frameIndex: number;
  totalFrames: number;
  bgColor: string;
  showPixelGrid?: boolean;
  customBannerText?: string;
  showBanner: boolean;
  bannerStyle?: BannerStyle;
  imageEffect?: ImageMotionEffect;
}

export interface GifExportOptions {
  // Sorgente GIF animata (frame decodificati): se presente sostituisce customImage frame per frame
  animatedSource?: import('./lib/animatedGif').AnimatedSource | null;
  fps: number;
  durationSec: number;
  colorCount: 16 | 32 | 64 | 128 | 256;
  bgColor: string;
  displayShape?: DisplayId;
  customBannerText?: string;
  customImage?: HTMLImageElement | null;
  enableBanner?: boolean;
  imageEffect?: ImageMotionEffect;
  colorFilter?: ColorFilter;
  bannerStyle?: BannerStyle;
}
