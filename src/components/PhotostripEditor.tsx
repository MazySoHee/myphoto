'use client';

import { exportPhotoboothVideo } from "@/utils/videoExport";
import { QRCodeSVG } from 'qrcode.react';
import { uploadAndShareStrip } from '@/utils/shareStrip';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChangeEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react';
import { playDevelopSound, unlockAudio } from '@/utils/sound';

/* ═════════════════════════ Konstanta kanvas ═════════════════════════ */

const STRIP_W = 600;
const PAD = 36;
const PHOTO_W = STRIP_W - PAD * 2; // 528
const PHOTO_H = 396; // 4:3
const GAP = 16;
const FOOTER_GAP = 24;
const FOOTER_H = 136;
const RENDER_SCALE = 2; // preview & export 1200px lebar
const STORY_W = 1080;
const STORY_H = 1920;

/** Tinggi photostrip (px logis) untuk n pose — inilah `STRIP_H`. */
function stripHeight(n: number): number {
  return PAD + n * PHOTO_H + (n - 1) * GAP + FOOTER_GAP + FOOTER_H;
}

const SERIF_STACK = '"Instrument Serif", "Playfair Display", "Cormorant Garamond", Georgia, "Times New Roman", serif';
const SANS_STACK = '"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const MONO_STACK = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2B4BFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F0E8]';
const BTN_BASE =
  'inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold transition duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100';
const BTN_DARK = `${BTN_BASE} bg-[#1E1C1A] text-[#F5F0E8] hover:bg-[#35312D] disabled:bg-[#D9D1C4] disabled:text-[#6F675D] ${FOCUS}`;
const BTN_ACCENT = `${BTN_BASE} bg-[#B5432B] text-white shadow-[0_10px_24px_-12px_rgba(181,67,43,0.8)] hover:bg-[#9C3823] disabled:bg-[#D9D1C4] disabled:text-[#6F675D] disabled:shadow-none ${FOCUS}`;
const BTN_GHOST = `${BTN_BASE} border border-[#1E1C1A]/15 bg-white/60 text-[#1E1C1A] hover:bg-white disabled:border-transparent disabled:bg-transparent disabled:text-[#8A8176] ${FOCUS}`;

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDate(d: Date): string {
  return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`;
}

function fileStamp(d: Date): string {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

/* ═════════════════════════ Helper gambar canvas ═════════════════════════ */

type Ctx = CanvasRenderingContext2D;

function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fillLinear(
  ctx: Ctx,
  w: number,
  h: number,
  stops: ReadonlyArray<readonly [number, string]>,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([offset, color]) => g.addColorStop(offset, color));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function blob(ctx: Ctx, x: number, y: number, r: number, rgb: readonly [number, number, number], alpha: number): void {
  const c = rgb.join(',');
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${c},${alpha})`);
  g.addColorStop(1, `rgba(${c},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function drawGrid(ctx: Ctx, w: number, h: number, step: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0.5; x <= w; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = 0.5; y <= h; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawSprockets(ctx: Ctx, h: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  for (let y = 24; y + 22 <= h - 20; y += 40) {
    roundRectPath(ctx, 10, y, 16, 22, 4);
    ctx.fill();
    roundRectPath(ctx, STRIP_W - 26, y, 16, 22, 4);
    ctx.fill();
  }
  ctx.restore();
}

const BARCODE_WEIGHTS = [2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 1, 3, 1, 2, 1, 2];

function drawBarcode(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  const totalUnits = BARCODE_WEIGHTS.reduce((a, b) => a + b, 0);
  const unit = w / totalUnits;
  let pen = x;
  ctx.save();
  ctx.fillStyle = color;
  BARCODE_WEIGHTS.forEach((weight, i) => {
    if (i % 2 === 0) ctx.fillRect(pen, y, weight * unit, h);
    pen += weight * unit;
  });
  ctx.restore();
}

function drawStampFrame(ctx: Ctx, x: number, y: number, w: number, h: number, fill: string): void {
  const dpr = 2;
  const r = 5.5;
  const step = 16;
  const off = document.createElement('canvas');
  off.width = Math.ceil(w * dpr);
  off.height = Math.ceil(h * dpr);
  const octx = off.getContext('2d');
  if (!octx) return;

  octx.scale(dpr, dpr);
  octx.fillStyle = fill;
  octx.fillRect(0, 0, w, h);

  // Lubang gerigi perangko transparan di keempat sisi
  octx.globalCompositeOperation = 'destination-out';
  const countX = Math.max(2, Math.round(w / step));
  const stepX = w / countX;
  for (let i = 0; i <= countX; i += 1) {
    octx.beginPath();
    octx.arc(i * stepX, 0, r, 0, Math.PI * 2);
    octx.arc(i * stepX, h, r, 0, Math.PI * 2);
    octx.fill();
  }
  const countY = Math.max(2, Math.round(h / step));
  const stepY = h / countY;
  for (let i = 1; i < countY; i += 1) {
    octx.beginPath();
    octx.arc(0, i * stepY, r, 0, Math.PI * 2);
    octx.arc(w, i * stepY, r, 0, Math.PI * 2);
    octx.fill();
  }

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  ctx.drawImage(off, x, y, w, h);
  ctx.restore();
}

function drawGingham(ctx: Ctx, w: number, h: number): void {
  const size = 44;
  const diag = Math.hypot(w, h);
  ctx.save();
  ctx.fillStyle = '#FFF7FA';
  ctx.fillRect(0, 0, w, h);

  ctx.translate(w / 2, h / 2);
  ctx.rotate(Math.PI / 4);

  ctx.fillStyle = 'rgba(255, 194, 218, 0.55)';
  for (let x = -diag; x < diag; x += size * 2) {
    ctx.fillRect(x, -diag, size, diag * 2);
  }
  ctx.fillStyle = 'rgba(182, 216, 255, 0.52)';
  for (let y = -diag; y < diag; y += size * 2) {
    ctx.fillRect(-diag, y, diag * 2, size);
  }
  ctx.restore();
}

function drawPolkaDots(ctx: Ctx, w: number, h: number, spacing: number, radius: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  let row = 0;
  for (let y = spacing / 2; y < h + spacing; y += spacing) {
    const offset = row % 2 === 0 ? 0 : spacing / 2;
    for (let x = offset; x < w + spacing; x += spacing) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    row += 1;
  }
  ctx.restore();
}

function drawLaceEdges(ctx: Ctx, w: number, h: number, color: string): void {
  const r = 13;
  const step = 22;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.5;

  // Sisi kiri & kanan strip
  for (let y = 10; y < h; y += step) {
    // Kiri
    ctx.beginPath();
    ctx.arc(6, y, r, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(10, y, 3, 0, Math.PI * 2);
    ctx.stroke();

    // Kanan
    ctx.beginPath();
    ctx.arc(w - 6, y, r, Math.PI / 2, (Math.PI * 3) / 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(w - 10, y, 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Teks dengan letter-spacing manual (kompatibel di semua browser). */
function drawSpaced(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  spacing: number,
  align: 'left' | 'right' | 'center',
): void {
  const chars = Array.from(text);
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  let pen = align === 'left' ? x : align === 'right' ? x - total : x - total / 2;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  chars.forEach((c, i) => {
    ctx.fillText(c, pen, y);
    pen += widths[i] + spacing;
  });
  ctx.textAlign = prevAlign;
}

/* ── Film grain: tile noise dibuat sekali (client-only) ── */

let grainTile: HTMLCanvasElement | null = null;

function getGrainTile(): HTMLCanvasElement {
  if (grainTile) return grainTile;
  const tile = document.createElement('canvas');
  tile.width = 256;
  tile.height = 256;
  const ctx = tile.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (Math.random() - 0.5) * 170;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  grainTile = tile;
  return tile;
}

function drawGrain(ctx: Ctx, x: number, y: number, w: number, h: number, scale: number, alpha: number): void {
  const pattern = ctx.createPattern(getGrainTile(), 'repeat');
  if (!pattern) return;
  if (typeof DOMMatrix !== 'undefined') pattern.setTransform(new DOMMatrix().scale(1 / scale));
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pattern;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

/* ═════════════════════════ Tema frame ═════════════════════════ */

interface FrameTheme {
  id: string;
  name: string;
  note: string;
  swatch: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  storyInk: string;
  radius: number;
  sprockets?: boolean;
  stampBorder?: boolean;
  paint: (ctx: Ctx, w: number, h: number) => void;
  paintOverlay?: (ctx: Ctx, w: number, h: number, n: number) => void;
  paintStory: (ctx: Ctx, w: number, h: number) => void;
}

const THEMES: FrameTheme[] = [
  {
    id: 'burgundy-stamp',
    name: 'Burgundy Stamp',
    note: 'Marun + tepi perangko',
    swatch: 'linear-gradient(135deg,#661822,#380B11)',
    ink: '#FBF4EE',
    muted: 'rgba(251,244,238,0.68)',
    line: 'rgba(251,244,238,0.22)',
    accent: '#FF9BAE',
    storyInk: '#FBF4EE',
    radius: 2,
    stampBorder: true,
    paint: (ctx, w, h) => {
      fillLinear(ctx, w, h, [[0, '#5A141D'], [1, '#3B0B12']], 0, 0, 0, h);
    },
    paintOverlay: (ctx, w) => {
      ctx.save();
      ctx.fillStyle = 'rgba(251,244,238,0.88)';
      ctx.font = `italic 400 22px ${SERIF_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Memories', w / 2, 18);
      ctx.restore();
    },
    paintStory: (ctx, w, h) => {
      fillLinear(ctx, w, h, [[0, '#4E1119'], [1, '#27070C']], 0, 0, 0, h);
      blob(ctx, w * 0.85, h * 0.15, 620, [220, 110, 130], 0.25);
      blob(ctx, w * 0.15, h * 0.85, 680, [255, 220, 190], 0.15);
    },
  },
  {
    id: 'memory-ticket',
    name: 'Memory Ticket',
    note: 'Tiket bioskop + barcode',
    swatch: 'linear-gradient(to bottom,#8E1D24 0 28%,#141312 28% 72%,#8E1D24 72% 100%)',
    ink: '#F7EFE6',
    muted: 'rgba(247,239,230,0.68)',
    line: 'rgba(247,239,230,0.3)',
    accent: '#E2504C',
    storyInk: '#F7EFE6',
    radius: 4,
    paint: (ctx, w, h) => {
      ctx.fillStyle = '#121110';
      ctx.fillRect(0, 0, w, h);
      // Pita merah marun di kepala & dasar tiket
      ctx.fillStyle = '#7E1922';
      ctx.fillRect(0, 0, w, 28);
      ctx.fillRect(0, h - 18, w, 18);
    },
    paintOverlay: (ctx, w, h, n) => {
      const footerTop = PAD + n * PHOTO_H + (n - 1) * GAP + FOOTER_GAP;
      ctx.save();
      // Header ADMIT ONE
      ctx.fillStyle = '#F7EFE6';
      ctx.font = `600 11px ${MONO_STACK}`;
      ctx.textBaseline = 'middle';
      drawSpaced(ctx, '★  ADMIT ONE  •  MEMORY TICKET  ★', w / 2, 15, 2.2, 'center');

      // Garis sobekan tiket + lekukan samping
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = 'rgba(247,239,230,0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(22, footerTop);
      ctx.lineTo(w - 22, footerTop);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#EAE3D7';
      ctx.beginPath();
      ctx.arc(0, footerTop, 14, -Math.PI / 2, Math.PI / 2);
      ctx.arc(w, footerTop, 14, Math.PI / 2, (Math.PI * 3) / 2);
      ctx.fill();

      // Barcode kecil di pojok kanan atas footer
      drawBarcode(ctx, w - PAD - 78, footerTop + 14, 78, 16, 'rgba(247,239,230,0.75)');
      ctx.restore();
    },
    paintStory: (ctx, w, h) => {
      fillLinear(ctx, w, h, [[0, '#1B1112'], [1, '#0C0A0A']], 0, 0, 0, h);
      blob(ctx, w * 0.2, h * 0.15, 650, [142, 29, 36], 0.45);
      blob(ctx, w * 0.85, h * 0.85, 680, [181, 67, 43], 0.3);
    },
  },
  {
    id: 'pastel-gingham',
    name: 'Pastel Gingham',
    note: 'Kotak pink & biru Y2K',
    swatch:
      'repeating-linear-gradient(45deg, rgba(255,194,218,.7) 0 8px, transparent 8px 16px), repeating-linear-gradient(-45deg, rgba(182,216,255,.7) 0 8px, transparent 8px 16px), #FFF7FA',
    ink: '#3C3252',
    muted: 'rgba(60,50,82,0.68)',
    line: 'rgba(60,50,82,0.22)',
    accent: '#E65C94',
    storyInk: '#3C3252',
    radius: 14,
    paint: (ctx, w, h) => {
      drawGingham(ctx, w, h);
    },
    paintOverlay: (ctx, _w, _h, n) => {
      ctx.save();
      ctx.lineWidth = 5;
      for (let i = 0; i < n; i += 1) {
        const y = PAD + i * (PHOTO_H + GAP);
        roundRectPath(ctx, PAD, y, PHOTO_W, PHOTO_H, 14);
        ctx.strokeStyle = i % 2 === 0 ? '#FFFFFF' : '#FFE3EE';
        ctx.stroke();
      }
      ctx.restore();
    },
    paintStory: (ctx, w, h) => {
      drawGingham(ctx, w, h);
      blob(ctx, w * 0.5, h * 0.5, 760, [255, 255, 255], 0.35);
    },
  },
  {
    id: 'archive-memory',
    name: 'Archive Memory',
    note: 'Hitam arsip + barcode',
    swatch: 'linear-gradient(135deg,#20201E,#0F0F0E)',
    ink: '#ECE8DF',
    muted: 'rgba(236,232,223,0.65)',
    line: 'rgba(236,232,223,0.22)',
    accent: '#D9C7A3',
    storyInk: '#ECE8DF',
    radius: 4,
    paint: (ctx, w, h) => {
      fillLinear(ctx, w, h, [[0, '#1D1D1B'], [1, '#10100F']], 0, 0, 0, h);
    },
    paintOverlay: (ctx, w, _h, n) => {
      ctx.save();
      ctx.fillStyle = 'rgba(236,232,223,0.75)';
      ctx.font = `500 10px ${MONO_STACK}`;
      ctx.textBaseline = 'middle';
      drawSpaced(ctx, 'ARCHIVE MEMORY • ID 026', PAD, 19, 1.3, 'left');
      drawBarcode(ctx, w - PAD - 84, 11, 84, 16, 'rgba(236,232,223,0.85)');

      // Kilau bintang tipis di sudut bergantian
      ctx.fillStyle = '#ECE8DF';
      for (let i = 0; i < n; i += 1) {
        const y = PAD + i * (PHOTO_H + GAP);
        const sx = i % 2 === 0 ? PAD - 12 : w - PAD + 12;
        sparklePath(ctx, sx, y + 26, 9, 0.2);
        ctx.fill();
      }
      ctx.restore();
    },
    paintStory: (ctx, w, h) => {
      fillLinear(ctx, w, h, [[0, '#1B1B19'], [1, '#0A0A09']], 0, 0, 0, h);
      blob(ctx, w * 0.8, h * 0.2, 620, [217, 199, 163], 0.16);
    },
  },
  {
    id: 'espresso-lace',
    name: 'Espresso Lace',
    note: 'Cokelat polkadot + renda',
    swatch:
      'radial-gradient(rgba(255,250,244,.8) 1.5px, transparent 1.5px) 0 0/8px 8px, #352320',
    ink: '#FBF5EE',
    muted: 'rgba(251,245,238,0.68)',
    line: 'rgba(251,245,238,0.24)',
    accent: '#F0B6C2',
    storyInk: '#FBF5EE',
    radius: 6,
    paint: (ctx, w, h) => {
      fillLinear(ctx, w, h, [[0, '#382521'], [1, '#261816']], 0, 0, 0, h);
      drawPolkaDots(ctx, w, h, 26, 2.2, 'rgba(251,245,238,0.34)');
      drawLaceEdges(ctx, w, h, 'rgba(251,245,238,0.85)');
    },
    paintOverlay: (ctx, _w, _h, n) => {
      ctx.save();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#FBF5EE';
      for (let i = 0; i < n; i += 1) {
        const y = PAD + i * (PHOTO_H + GAP);
        roundRectPath(ctx, PAD, y, PHOTO_W, PHOTO_H, 6);
        ctx.stroke();
      }
      ctx.restore();
    },
    paintStory: (ctx, w, h) => {
      fillLinear(ctx, w, h, [[0, '#35221E'], [1, '#1F1311']], 0, 0, 0, h);
      drawPolkaDots(ctx, w, h, 46, 3.5, 'rgba(251,245,238,0.2)');
      blob(ctx, w * 0.5, h * 0.5, 760, [240, 182, 194], 0.12);
    },
  },
];

/* ═════════════════════════ Stiker vector ═════════════════════════ */

type StickerKind =
  | 'chromeStar'
  | 'washiTape'
  | 'ribbonBow'
  | 'pixelHeart'
  | 'daisy'
  | 'doodleSmile'
  | 'studioBadge'
  | 'sparkles';

interface Sticker {
  id: number;
  kind: StickerKind;
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

const STICKERS: ReadonlyArray<{ kind: StickerKind; label: string; scale: number; rotation: number }> = [
  { kind: 'chromeStar', label: 'Y2K Chrome Star', scale: 1.1, rotation: 0.2 },
  { kind: 'washiTape', label: 'Washi Tape', scale: 1.5, rotation: -0.14 },
  { kind: 'ribbonBow', label: 'Ribbon Bow', scale: 1.1, rotation: -0.08 },
  { kind: 'pixelHeart', label: 'Pixel Heart', scale: 1.0, rotation: 0.1 },
  { kind: 'daisy', label: 'Daisy', scale: 1.1, rotation: 0 },
  { kind: 'doodleSmile', label: 'Doodle Smile', scale: 1.0, rotation: -0.12 },
  { kind: 'studioBadge', label: "Studio Badge '26", scale: 1.1, rotation: -0.17 },
  { kind: 'sparkles', label: 'Sparkles', scale: 1.2, rotation: 0 },
];

const STICKER_HALF: Record<StickerKind, readonly [number, number]> = {
  chromeStar: [48, 48],
  washiTape: [64, 20],
  ribbonBow: [54, 54],
  pixelHeart: [50, 46],
  daisy: [50, 50],
  doodleSmile: [44, 44],
  studioBadge: [48, 48],
  sparkles: [48, 48],
};

function sparklePath(ctx: Ctx, cx: number, cy: number, r: number, pinch: number): void {
  const k = r * pinch;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + k, cy - k, cx + r, cy);
  ctx.quadraticCurveTo(cx + k, cy + k, cx, cy + r);
  ctx.quadraticCurveTo(cx - k, cy + k, cx - r, cy);
  ctx.quadraticCurveTo(cx - k, cy - k, cx, cy - r);
  ctx.closePath();
}

function drawChromeStar(ctx: Ctx): void {
  ctx.save();
  ctx.shadowColor = 'rgba(30,40,70,0.35)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 3;
  sparklePath(ctx, 0, 0, 48, 0.16);
  const g = ctx.createLinearGradient(-36, -40, 36, 40);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.22, '#B7C2D6');
  g.addColorStop(0.45, '#F6F9FF');
  g.addColorStop(0.62, '#8593AD');
  g.addColorStop(0.82, '#DDE5F2');
  g.addColorStop(1, '#9AA8C2');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();

  sparklePath(ctx, 0, 0, 48, 0.16);
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#5B6882';
  ctx.stroke();

  ctx.save();
  ctx.globalAlpha = 0.8;
  sparklePath(ctx, -3, -3, 24, 0.2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();
}

function drawWashiTape(ctx: Ctx): void {
  const w = 62;
  const h = 19;
  const z = 4;
  const tapePath = (): void => {
    ctx.beginPath();
    ctx.moveTo(-w, -h);
    ctx.lineTo(w, -h);
    for (let y = -h; y < h; y += z * 2) {
      ctx.lineTo(w - z, y + z);
      ctx.lineTo(w, Math.min(y + z * 2, h));
    }
    ctx.lineTo(-w, h);
    for (let y = h; y > -h; y -= z * 2) {
      ctx.lineTo(-w + z, y - z);
      ctx.lineTo(-w, Math.max(y - z * 2, -h));
    }
    ctx.closePath();
  };

  ctx.save();
  tapePath();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,196,214,0.92)';
  ctx.fillRect(-w - 2, -h - 2, (w + 2) * 2, (h + 2) * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 6;
  for (let x = -w - 40; x < w + 40; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, h + 4);
    ctx.lineTo(x + 30, -h - 4);
    ctx.stroke();
  }
  ctx.restore();

  tapePath();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(200,110,140,0.55)';
  ctx.stroke();
}

function drawRibbonBow(ctx: Ctx): void {
  const main = '#F2688C';
  const mid = '#DD4F78';
  const dark = '#B02F58';
  const light = '#FFA6BE';

  const half = (mirror: 1 | -1): void => {
    ctx.save();
    ctx.scale(mirror, 1);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = dark;

    // ekor pita
    ctx.beginPath();
    ctx.moveTo(-2, 6);
    ctx.lineTo(-30, 48);
    ctx.lineTo(-17, 44);
    ctx.lineTo(-9, 54);
    ctx.lineTo(6, 8);
    ctx.closePath();
    ctx.fillStyle = mid;
    ctx.fill();
    ctx.stroke();

    // loop
    ctx.beginPath();
    ctx.moveTo(-3, 0);
    ctx.bezierCurveTo(-14, -36, -54, -34, -50, -2);
    ctx.bezierCurveTo(-47, 22, -16, 20, -3, 2);
    ctx.closePath();
    ctx.fillStyle = main;
    ctx.fill();
    ctx.stroke();

    // lipatan dalam
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-8, -2);
    ctx.bezierCurveTo(-18, -20, -38, -20, -40, -4);
    ctx.stroke();
    ctx.restore();

    // kilau
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.ellipse(-30, -14, 10, 4.5, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  };

  half(1);
  half(-1);

  // simpul tengah
  roundRectPath(ctx, -9, -11, 18, 22, 6);
  ctx.fillStyle = main;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = dark;
  ctx.stroke();
  ctx.save();
  ctx.globalAlpha = 0.8;
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.ellipse(-2.5, -5, 2.5, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

const HEART_ROWS: readonly string[] = [
  '.XX...XX.',
  'XXXX.XXXX',
  'XXXXXXXXX',
  'XXXXXXXXX',
  '.XXXXXXX.',
  '..XXXXX..',
  '...XXX...',
  '....X....',
];

function drawPixelHeart(ctx: Ctx): void {
  const c = 9;
  const cols = 9;
  const rows = HEART_ROWS.length;
  const ox = -(cols * c) / 2;
  const oy = -(rows * c) / 2;
  const filled = (r: number, col: number): boolean => HEART_ROWS[r]?.[col] === 'X';
  const neighbors: ReadonlyArray<readonly [number, number]> = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  ctx.fillStyle = '#7A1631';
  for (let r = 0; r < rows; r += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (!filled(r, col)) continue;
      neighbors.forEach(([dx, dy]) => ctx.fillRect(ox + (col + dx) * c, oy + (r + dy) * c, c, c));
    }
  }
  for (let r = 0; r < rows; r += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (!filled(r, col)) continue;
      ctx.fillStyle = r >= 4 || col >= 6 ? '#EE3D6C' : '#FF4F7B';
      ctx.fillRect(ox + col * c, oy + r * c, c, c);
    }
  }
  ctx.fillStyle = '#FF9DB8';
  ctx.fillRect(ox + c, oy + c, c, c);
  ctx.fillRect(ox + 2 * c, oy + c, c, c);
  ctx.fillRect(ox + c, oy + 2 * c, c, c);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(ox + c + 2, oy + c + 2, c - 4, c - 4);
}

function drawDaisy(ctx: Ctx): void {
  for (let i = 0; i < 10; i += 1) {
    ctx.save();
    ctx.rotate((Math.PI * 2 * i) / 10);
    ctx.beginPath();
    ctx.ellipse(0, -30, 10.5, 20, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#D8CDB8';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(0, -42);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(216,205,184,0.7)';
    ctx.stroke();
    ctx.restore();
  }
  const g = ctx.createRadialGradient(-3, -3, 1, 0, 0, 13);
  g.addColorStop(0, '#FFE27A');
  g.addColorStop(1, '#F5A623');
  ctx.beginPath();
  ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#C98412';
  ctx.stroke();
  ctx.fillStyle = '#B87510';
  const dots: ReadonlyArray<readonly [number, number]> = [
    [-4, -3],
    [3, -5],
    [5, 2],
    [-2, 5],
    [0, 0],
  ];
  dots.forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 1.2, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawDoodleSmile(ctx: Ctx): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.ellipse(0, 0, 40, 39, 0.1, 0, Math.PI * 2);
  ctx.fillStyle = '#FFD84D';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#1E1C1A';
  ctx.stroke();

  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.ellipse(1, -1, 41, 40, 0.5, 0.3, Math.PI * 1.7);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = 'rgba(255,120,140,0.5)';
  ctx.beginPath();
  ctx.arc(-25, 9, 6, 0, Math.PI * 2);
  ctx.arc(25, 9, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#1E1C1A';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-14, -10);
  ctx.lineTo(-14, -2);
  ctx.moveTo(14, -10);
  ctx.lineTo(14, -2);
  ctx.stroke();

  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-18, 8);
  ctx.quadraticCurveTo(0, 30, 18, 8);
  ctx.stroke();
}

function drawStudioBadge(ctx: Ctx): void {
  const points = 24;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const a = (Math.PI * i) / points - Math.PI / 2;
    const r = i % 2 === 0 ? 47 : 42;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = '#2B4BFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#F5F0E8';
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, 35, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(245,240,232,0.55)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([2, 3]);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#F5F0E8';
  ctx.textBaseline = 'middle';
  ctx.font = `700 12px ${SANS_STACK}`;
  drawSpaced(ctx, 'STUDIO', 0, -15, 2.4, 'center');
  ctx.font = `italic 400 30px ${SERIF_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText('’26', 0, 5);
  ctx.font = `600 8px ${MONO_STACK}`;
  drawSpaced(ctx, 'EDITION', 0, 25, 2, 'center');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawSparkles(ctx: Ctx): void {
  const one = (x: number, y: number, r: number, fill: string): void => {
    ctx.save();
    ctx.shadowColor = 'rgba(255,214,64,0.9)';
    ctx.shadowBlur = 10;
    sparklePath(ctx, x, y, r, 0.14);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
    sparklePath(ctx, x, y, r, 0.14);
    ctx.lineWidth = 1.2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(176,124,12,0.7)';
    ctx.stroke();
  };
  one(-8, 6, 38, '#FFE066');
  one(26, -28, 18, '#FFFFFF');
  one(30, 28, 13, '#FFE066');
  one(-34, -32, 9, '#FFFFFF');
}

function drawSticker(ctx: Ctx, kind: StickerKind): void {
  switch (kind) {
    case 'chromeStar':
      drawChromeStar(ctx);
      break;
    case 'washiTape':
      drawWashiTape(ctx);
      break;
    case 'ribbonBow':
      drawRibbonBow(ctx);
      break;
    case 'pixelHeart':
      drawPixelHeart(ctx);
      break;
    case 'daisy':
      drawDaisy(ctx);
      break;
    case 'doodleSmile':
      drawDoodleSmile(ctx);
      break;
    case 'studioBadge':
      drawStudioBadge(ctx);
      break;
    case 'sparkles':
      drawSparkles(ctx);
      break;
  }
}

function hitTest(stickers: readonly Sticker[], lx: number, ly: number, pad: number): Sticker | null {
  for (let i = stickers.length - 1; i >= 0; i -= 1) {
    const st = stickers[i];
    const dx = lx - st.x;
    const dy = ly - st.y;
    const cos = Math.cos(-st.rotation);
    const sin = Math.sin(-st.rotation);
    const px = (dx * cos - dy * sin) / st.scale;
    const py = (dx * sin + dy * cos) / st.scale;
    const [hw, hh] = STICKER_HALF[st.kind];
    if (Math.abs(px) <= hw + pad / st.scale && Math.abs(py) <= hh + pad / st.scale) return st;
  }
  return null;
}

/* ═════════════════════════ Caption ═════════════════════════ */

type CaptionFont = 'serif' | 'sans' | 'mono';

function captionFontCss(font: CaptionFont, size: number): string {
  if (font === 'serif') return `italic 400 ${size}px ${SERIF_STACK}`;
  if (font === 'mono') return `500 ${Math.round(size * 0.78)}px ${MONO_STACK}`;
  return `500 ${Math.round(size * 0.86)}px ${SANS_STACK}`;
}

function wrapAll(ctx: Ctx, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(test).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function layoutCaption(ctx: Ctx, text: string, font: CaptionFont, maxWidth: number): { size: number; lines: string[] } {
  for (let size = 32; size >= 14; size -= 2) {
    ctx.font = captionFontCss(font, size);
    const lines = wrapAll(ctx, text, maxWidth);
    if (lines.length <= 2 && lines.every((l) => ctx.measureText(l).width <= maxWidth)) return { size, lines };
  }
  ctx.font = captionFontCss(font, 14);
  return { size: 14, lines: wrapAll(ctx, text, maxWidth).slice(0, 2) };
}

/* ═════════════════════════ Render utama ═════════════════════════ */

interface RenderState {
  images: readonly HTMLImageElement[];
  theme: FrameTheme;
  grain: boolean;
  showPhotoMeta: boolean;
  showFooterMeta: boolean;
  caption: string;
  captionFont: CaptionFont;
  stickers: readonly Sticker[];
  selectedId: number | null;
  frameImg: HTMLImageElement | null;
  dateText: string;
}

function drawStrip(ctx: Ctx, s: RenderState, scale: number, showSelection: boolean): void {
  const n = s.images.length;
  const H = stripHeight(n);
  const { theme } = s;

  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, STRIP_W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1. Latar tema
  theme.paint(ctx, STRIP_W, H);
  if (theme.sprockets && !s.frameImg) drawSprockets(ctx, H, 'rgba(237,231,220,0.9)');

  // 2. Foto (+ film grain halus)
  const radius = s.frameImg ? 0 : theme.radius;
  const insetX = theme.stampBorder && !s.frameImg ? 12 : 0;
  const insetY = theme.stampBorder && !s.frameImg ? 9 : 0;

  s.images.forEach((img, i) => {
    const x = PAD;
    const y = PAD + i * (PHOTO_H + GAP);
    if (theme.stampBorder && !s.frameImg) {
      drawStampFrame(ctx, x - 8, y - 4, PHOTO_W + 16, PHOTO_H + 8, '#FBF8F2');
    }
    const px = x + insetX;
    const py = y + insetY;
    const pw = PHOTO_W - insetX * 2;
    const ph = PHOTO_H - insetY * 2;

    ctx.save();
    roundRectPath(ctx, px, py, pw, ph, radius);
    ctx.clip();
    ctx.drawImage(img, px, py, pw, ph);
    if (s.grain) drawGrain(ctx, px, py, pw, ph, scale, 0.3);
    ctx.restore();
  });

  // 2b. Dekorasi khusus tema (tiket, barcode, border gingham/lace)
  if (theme.paintOverlay && !s.frameImg) {
    theme.paintOverlay(ctx, STRIP_W, H, n);
  }

  // 3. Frame PNG kustom (di atas foto, area foto transparan)
  if (s.frameImg) ctx.drawImage(s.frameImg, 0, 0, STRIP_W, H);

  // 4. Nomor indeks & tanggal pada tiap foto
  if (s.showPhotoMeta) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'alphabetic';
    s.images.forEach((_, i) => {
      const x = PAD;
      const y = PAD + i * (PHOTO_H + GAP);
      ctx.font = `600 14px ${MONO_STACK}`;
      drawSpaced(ctx, pad2(i + 1), x + 16, y + 28, 1.5, 'left');
      ctx.font = `500 12px ${MONO_STACK}`;
      drawSpaced(ctx, s.dateText, x + PHOTO_W - 16, y + PHOTO_H - 16, 1.2, 'right');
    });
    ctx.restore();
  }

  // 5. Footer editorial
  const footerTop = PAD + n * PHOTO_H + (n - 1) * GAP + FOOTER_GAP;

  if (s.showFooterMeta) {
    ctx.save();
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, footerTop + 0.5);
    ctx.lineTo(STRIP_W - PAD, footerTop + 0.5);
    ctx.stroke();
    ctx.restore();
  }

  if (s.caption.trim()) {
    ctx.save();
    const { size, lines } = layoutCaption(ctx, s.caption, s.captionFont, PHOTO_W - 8);
    ctx.fillStyle = theme.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lineHeight = size * 1.2;
    const centerY = footerTop + 52;
    lines.forEach((line, i) => {
      ctx.fillText(line, STRIP_W / 2, centerY + (i - (lines.length - 1) / 2) * lineHeight);
    });
    ctx.restore();
  }

  if (s.showFooterMeta) {
    const baseline = H - 28;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = `700 22px ${SANS_STACK}`;
    ctx.fillStyle = theme.ink;
    ctx.fillText('myphoto', PAD, baseline);
    const brandWidth = ctx.measureText('myphoto').width;
    ctx.fillStyle = theme.accent;
    ctx.fillText('.', PAD + brandWidth, baseline);

    ctx.font = `500 11px ${MONO_STACK}`;
    ctx.fillStyle = theme.muted;
    drawSpaced(ctx, `${s.dateText} • STUDIO EDITION`, STRIP_W - PAD, baseline, 1.4, 'right');
    ctx.restore();
  }

  // 6. Stiker
  s.stickers.forEach((st) => {
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.rotate(st.rotation);
    ctx.scale(st.scale, st.scale);
    drawSticker(ctx, st.kind);
    ctx.restore();
  });

  // 7. Garis bantu seleksi — HANYA untuk preview, tidak pernah ikut export
  if (showSelection && s.selectedId !== null) {
    const st = s.stickers.find((item) => item.id === s.selectedId);
    if (st) {
      const [hw, hh] = STICKER_HALF[st.kind];
      const w2 = hw * st.scale + 8;
      const h2 = hh * st.scale + 8;
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.rotate(st.rotation);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 5;
      ctx.strokeRect(-w2, -h2, w2 * 2, h2 * 2);
      ctx.strokeStyle = '#2B4BFF';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(-w2, -h2, w2 * 2, h2 * 2);
      ctx.setLineDash([]);
      const corners: ReadonlyArray<readonly [number, number]> = [
        [-w2, -h2],
        [w2, -h2],
        [w2, h2],
        [-w2, h2],
      ];
      corners.forEach(([x, y]) => {
        ctx.beginPath();
        ctx.rect(x - 5, y - 5, 10, 10);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#2B4BFF';
        ctx.stroke();
      });
      ctx.restore();
    }
  }

  ctx.restore();
}

/* ── Template panduan frame PNG: 600 × STRIP_H, area foto transparan ── */

function buildTemplateCanvas(n: number): HTMLCanvasElement | null {
  const H = stripHeight(n);
  const canvas = document.createElement('canvas');
  canvas.width = STRIP_W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = 'rgba(245,240,232,0.94)';
  ctx.fillRect(0, 0, STRIP_W, H);

  ctx.fillStyle = '#B5432B';
  ctx.font = `700 11px ${MONO_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`myphoto frame template · ${STRIP_W} × ${H} px`, STRIP_W / 2, 18);

  for (let i = 0; i < n; i += 1) {
    const y = PAD + i * (PHOTO_H + GAP);
    ctx.clearRect(PAD, y, PHOTO_W, PHOTO_H); // lubang transparan sungguhan
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#B5432B';
    ctx.strokeRect(PAD - 1, y - 1, PHOTO_W + 2, PHOTO_H + 2);
    ctx.restore();

    ctx.save();
    ctx.translate(18, y + PHOTO_H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#B5432B';
    ctx.font = `700 11px ${MONO_STACK}`;
    ctx.fillText(`AREA FOTO ${i + 1} · BIARKAN TRANSPARAN`, 0, 0);
    ctx.restore();
  }

  const footerTop = PAD + n * PHOTO_H + (n - 1) * GAP + FOOTER_GAP;
  ctx.fillStyle = '#6B635A';
  ctx.font = `600 11px ${MONO_STACK}`;
  ctx.fillText('AREA FOOTER · caption & brand myphoto. tampil di sini', STRIP_W / 2, footerTop + FOOTER_H / 2);

  return canvas;
}

/* ═════════════════════════ Utilitas download ═════════════════════════ */

function downloadCanvas(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Gagal membuat file PNG.'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      resolve();
    }, 'image/png');
  });
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat foto.'));
    img.src = src;
  });
}

/* ═════════════════════════ Komponen UI kecil ═════════════════════════ */

function Svg({ children, className = 'h-5 w-5' }: { children: ReactNode; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

const IconPlus = () => (
  <Svg>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
const IconMinus = () => (
  <Svg>
    <path d="M5 12h14" />
  </Svg>
);
const IconRotateRight = () => (
  <Svg>
    <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
  </Svg>
);
const IconRotateLeft = () => (
  <Svg>
    <path d="M4 11a8 8 0 1 1 2.3 5.7M4 4v7h7" />
  </Svg>
);
const IconTrash = () => (
  <Svg>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3" />
  </Svg>
);
const IconDownload = () => (
  <Svg>
    <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
  </Svg>
);
const IconUpload = () => (
  <Svg>
    <path d="M12 16V5M7 9l5-5 5 5M5 20h14" />
  </Svg>
);
const IconArrowLeft = () => (
  <Svg>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
);
const IconExternal = () => (
  <Svg className="h-3.5 w-3.5">
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Svg>
);

function Panel({ step, title, hint, children }: { step: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-[28px] border border-[#1E1C1A]/10 bg-white/70 p-5 sm:p-6">
      <header className="flex items-start gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#1E1C1A] text-xs font-semibold text-[#F5F0E8]">
          {step}
        </span>
        <div>
          <h2 className="text-[17px] font-semibold leading-7 tracking-tight">{title}</h2>
          {hint && <p className="mt-0.5 text-[13px] leading-snug text-[#6B635A]">{hint}</p>}
        </div>
      </header>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Switch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cx(
        'flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-4 rounded-2xl px-3 py-2 text-left transition duration-200 hover:bg-[#F1EBDF]',
        FOCUS,
      )}
    >
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="block text-xs text-[#6B635A]">{description}</span>}
      </span>
      <span
        aria-hidden="true"
        className={cx('relative h-6 w-11 shrink-0 rounded-full transition duration-200', checked ? 'bg-[#B5432B]' : 'bg-[#CFC6B6]')}
      >
        <span
          className={cx(
            'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-200',
            checked ? 'left-[22px]' : 'left-0.5',
          )}
        />
      </span>
    </button>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'grid h-11 w-11 cursor-pointer place-items-center rounded-full transition duration-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent',
        FOCUS,
        danger ? 'text-[#B5432B] hover:bg-[#B5432B]/10' : 'text-[#1E1C1A] hover:bg-[#1E1C1A]/10',
      )}
    >
      {children}
    </button>
  );
}

function StickerThumb({ kind, redrawKey }: { kind: StickerKind; redrawKey: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    const [hw, hh] = STICKER_HALF[kind];
    const s = (canvas.width / 2 - 6) / Math.max(hw, hh);
    ctx.scale(s, s);
    drawSticker(ctx, kind);
    ctx.restore();
  }, [kind, redrawKey]);
  return <canvas ref={ref} width={120} height={120} aria-hidden="true" className="h-12 w-12" />;
}

/* ═════════════════════════ Editor ═════════════════════════ */

interface PhotostripEditorProps {
  photos: string[];
  onBack: () => void;
  onNewSession: () => void;
}

interface CustomFrame {
  img: HTMLImageElement;
  url: string;
  name: string;
}

interface DragState {
  id: number;
  dx: number;
  dy: number;
  pointerId: number;
}

export default function PhotostripEditor({ photos, onBack, onNewSession }: PhotostripEditorProps) {
  const stripH = stripHeight(photos.length);

  const [reduceMotion] = useState<boolean>(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [dateText] = useState<string>(() => formatDate(new Date()));

  const [images, setImages] = useState<HTMLImageElement[]>([]);
  const [themeId, setThemeId] = useState<string>('cloud-cream');
  const [showPhotoMeta, setShowPhotoMeta] = useState(true);
  const [showFooterMeta, setShowFooterMeta] = useState(true);
  const [grain, setGrain] = useState(true);
  const [caption, setCaption] = useState('Hari ini, versi terbaik kita.');
  const [captionFont, setCaptionFont] = useState<CaptionFont>('serif');
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [frame, setFrame] = useState<CustomFrame | null>(null);
  const [useFrame, setUseFrame] = useState(true);
  const [frameError, setFrameError] = useState('');
  const [developed, setDeveloped] = useState<boolean>(reduceMotion);
  const [animating, setAnimating] = useState<boolean>(!reduceMotion);
  const [fontsTick, setFontsTick] = useState(0);
  const [exporting, setExporting] = useState<null | 'strip' | 'story' | 'video' | 'share'>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameInputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const stickersRef = useRef<Sticker[]>([]);
  const nextIdRef = useRef(1);
  const aliveRef = useRef(false);
  const developSoundRef = useRef(false);

  const theme = useMemo(() => THEMES.find((t) => t.id === themeId) ?? THEMES[0], [themeId]);
  const frameImg = useFrame && frame ? frame.img : null;
  const frameUrl = frame?.url ?? null;
  const ready = images.length > 0 && images.length === photos.length;
  const selected = selectedId !== null ? stickers.find((s) => s.id === selectedId) ?? null : null;
  const selectedLabel = selected ? STICKERS.find((s) => s.kind === selected.kind)?.label ?? 'Stiker' : '';
  const frameMismatch =
    frame !== null && Math.abs(frame.img.naturalWidth / frame.img.naturalHeight - STRIP_W / stripH) > 0.015;

  /* ── Lifecycle ── */
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    stickersRef.current = stickers;
  }, [stickers]);

  // Bersihkan blob URL frame kustom saat diganti / dihapus / unmount
  useEffect(() => {
    if (!frameUrl) return undefined;
    return () => URL.revokeObjectURL(frameUrl);
  }, [frameUrl]);

  // Muat foto ke HTMLImageElement
  useEffect(() => {
    let alive = true;
    Promise.all(photos.map(loadImage))
      .then((imgs) => {
        if (alive) setImages(imgs);
      })
      .catch(() => {
        if (alive) setImages([]);
      });
    return () => {
      alive = false;
    };
  }, [photos]);

  // Gambar ulang saat font web selesai dimuat
  useEffect(() => {
    let alive = true;
    if (typeof document !== 'undefined' && document.fonts) {
      void document.fonts.ready.then(() => {
        if (alive) setFontsTick((t) => t + 1);
      });
    }
    return () => {
      alive = false;
    };
  }, []);

  // Animasi "developing": strip keluar dari celah printer, warna muncul perlahan
  useEffect(() => {
    if (reduceMotion) return undefined;
    if (!developSoundRef.current) {
      developSoundRef.current = true;
      playDevelopSound();
    }
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => setDeveloped(true));
    });
    const done = window.setTimeout(() => setAnimating(false), 2000);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(done);
    };
  }, [reduceMotion]);

  // touchstart non-passive: cegah scroll halaman hanya saat jari menyentuh stiker
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const handler = (e: TouchEvent): void => {
      const t = e.touches[0];
      if (!t) return;
      const rect = canvas.getBoundingClientRect();
      const lx = ((t.clientX - rect.left) / rect.width) * STRIP_W;
      const ly = ((t.clientY - rect.top) / rect.height) * stripH;
      if (hitTest(stickersRef.current, lx, ly, 14)) e.preventDefault();
    };
    canvas.addEventListener('touchstart', handler, { passive: false });
    return () => canvas.removeEventListener('touchstart', handler);
  }, [stripH]);

  /* ── Render preview ── */
  const renderState = useMemo<RenderState>(
    () => ({ images, theme, grain, showPhotoMeta, showFooterMeta, caption, captionFont, stickers, selectedId, frameImg, dateText }),
    [images, theme, grain, showPhotoMeta, showFooterMeta, caption, captionFont, stickers, selectedId, frameImg, dateText],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !ready) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawStrip(ctx, renderState, RENDER_SCALE, true);
  }, [renderState, ready, fontsTick, stripH]);

  /* ── Stiker ── */
  const toLogical = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * STRIP_W,
      y: ((clientY - rect.top) / rect.height) * stripH,
    };
  };

  const addSticker = (kind: StickerKind): void => {
    const def = STICKERS.find((s) => s.kind === kind) ?? STICKERS[0];
    const id = nextIdRef.current;
    nextIdRef.current += 1;
    const jitter = ((stickers.length % 5) - 2) * 26;
    setStickers((prev) => [
      ...prev,
      {
        id,
        kind,
        x: STRIP_W / 2 + jitter,
        y: PAD + PHOTO_H * 0.55 + jitter * 1.5,
        scale: def.scale,
        rotation: def.rotation,
      },
    ]);
    setSelectedId(id);
  };

  const updateSelected = (fn: (s: Sticker) => Sticker): void => {
    if (selectedId === null) return;
    setStickers((prev) => prev.map((s) => (s.id === selectedId ? fn(s) : s)));
  };

  const deleteSelected = (): void => {
    if (selectedId === null) return;
    setStickers((prev) => prev.filter((s) => s.id !== selectedId));
    setSelectedId(null);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = toLogical(e.clientX, e.clientY);
    if (!p) return;
    const hit = hitTest(stickers, p.x, p.y, e.pointerType === 'touch' ? 14 : 6);
    canvasRef.current?.focus({ preventScroll: true });
    if (!hit) {
      setSelectedId(null);
      return;
    }
    setSelectedId(hit.id);
    setStickers((prev) => {
      const target = prev.find((s) => s.id === hit.id);
      return target ? [...prev.filter((s) => s.id !== hit.id), target] : prev;
    });
    dragRef.current = { id: hit.id, dx: hit.x - p.x, dy: hit.y - p.y, pointerId: e.pointerId };
    e.currentTarget.style.cursor = 'grabbing';
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* abaikan: pointer capture tidak wajib */
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const p = toLogical(e.clientX, e.clientY);
    if (!p) return;
    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      const nx = clamp(p.x + drag.dx, 0, STRIP_W);
      const ny = clamp(p.y + drag.dy, 0, stripH);
      setStickers((prev) => prev.map((s) => (s.id === drag.id ? { ...s, x: nx, y: ny } : s)));
      return;
    }
    if (e.pointerType === 'mouse') {
      e.currentTarget.style.cursor = hitTest(stickers, p.x, p.y, 6) ? 'grab' : 'default';
    }
  };

  const endDrag = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
      e.currentTarget.style.cursor = 'default';
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* sudah dilepas */
      }
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>): void => {
    if (selectedId === null) return;
    const step = e.shiftKey ? 20 : 6;
    switch (e.key) {
      case 'ArrowLeft':
        updateSelected((s) => ({ ...s, x: clamp(s.x - step, 0, STRIP_W) }));
        break;
      case 'ArrowRight':
        updateSelected((s) => ({ ...s, x: clamp(s.x + step, 0, STRIP_W) }));
        break;
      case 'ArrowUp':
        updateSelected((s) => ({ ...s, y: clamp(s.y - step, 0, stripH) }));
        break;
      case 'ArrowDown':
        updateSelected((s) => ({ ...s, y: clamp(s.y + step, 0, stripH) }));
        break;
      case '+':
      case '=':
        updateSelected((s) => ({ ...s, scale: clamp(s.scale * 1.12, 0.4, 3.2) }));
        break;
      case '-':
      case '_':
        updateSelected((s) => ({ ...s, scale: clamp(s.scale / 1.12, 0.4, 3.2) }));
        break;
      case 'r':
      case 'R':
        updateSelected((s) => ({ ...s, rotation: s.rotation + (e.shiftKey ? -1 : 1) * (Math.PI / 12) }));
        break;
      case 'Delete':
      case 'Backspace':
        deleteSelected();
        break;
      case 'Escape':
        setSelectedId(null);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  /* ── Frame PNG kustom ── */
  const handleFrameFile = (e: ChangeEvent<HTMLInputElement>): void => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.type !== 'image/png') {
      setFrameError('Gunakan file PNG transparan (.png).');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setFrameError('Ukuran file terlalu besar (maksimal 20 MB).');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (!aliveRef.current) {
        URL.revokeObjectURL(url);
        return;
      }
      setFrame({ img, url, name: file.name });
      setUseFrame(true);
      setFrameError('');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      if (aliveRef.current) setFrameError('File tidak bisa dibaca sebagai gambar.');
    };
    img.src = url;
  };

  const handleDownloadTemplate = async (): Promise<void> => {
    try {
      const canvas = buildTemplateCanvas(photos.length);
      if (!canvas) throw new Error('canvas');
      await downloadCanvas(canvas, `myphoto-frame-template-${STRIP_W}x${stripH}.png`);
      setNotice('Template panduan berhasil diunduh.');
    } catch {
      setNotice('Gagal membuat template. Coba lagi.');
    }
  };

  /* ── Export ── */
  const renderStripCanvas = (scale: number): HTMLCanvasElement | null => {
    if (!ready) return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(STRIP_W * scale);
    canvas.height = Math.round(stripH * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    drawStrip(ctx, renderState, scale, false); // false → tanpa kotak seleksi
    return canvas;
  };

  const handleDownloadStrip = async (): Promise<void> => {
    if (exporting || !ready) return;
    setExporting('strip');
    setNotice('');
    try {
      await nextFrame();
      const canvas = renderStripCanvas(RENDER_SCALE);
      if (!canvas) throw new Error('canvas');
      await downloadCanvas(canvas, `myphoto-photostrip-${fileStamp(new Date())}.png`);
      setNotice('Photostrip berhasil diunduh.');
    } catch {
      setNotice('Gagal mengekspor photostrip. Coba lagi.');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadStory = async (): Promise<void> => {
    if (exporting || !ready) return;
    setExporting('story');
    setNotice('');
    try {
      await nextFrame();
      const sc = Math.min((STORY_H * 0.88) / stripH, 760 / STRIP_W);
      const strip = renderStripCanvas(sc * 2); // supersample lalu diperkecil → tepi mulus
      if (!strip) throw new Error('canvas');

      const canvas = document.createElement('canvas');
      canvas.width = STORY_W;
      canvas.height = STORY_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas');

      theme.paintStory(ctx, STORY_W, STORY_H);
      if (grain) drawGrain(ctx, 0, 0, STORY_W, STORY_H, 1, 0.16);

      // Teks vertikal editorial di sisi kiri & kanan
      ctx.save();
      ctx.fillStyle = theme.storyInk;
      ctx.globalAlpha = 0.55;
      ctx.font = `500 22px ${MONO_STACK}`;
      ctx.textBaseline = 'middle';
      ctx.translate(64, STORY_H / 2);
      ctx.rotate(-Math.PI / 2);
      drawSpaced(ctx, 'MYPHOTO • STUDIO EDITION', 0, 0, 6, 'center');
      ctx.restore();
      ctx.save();
      ctx.fillStyle = theme.storyInk;
      ctx.globalAlpha = 0.55;
      ctx.font = `500 22px ${MONO_STACK}`;
      ctx.textBaseline = 'middle';
      ctx.translate(STORY_W - 64, STORY_H / 2);
      ctx.rotate(Math.PI / 2);
      drawSpaced(ctx, `${dateText} • PHOTOBOOTH`, 0, 0, 6, 'center');
      ctx.restore();

      // Strip miring tipis dengan bayangan lembut
      const drawW = STRIP_W * sc;
      const drawH = stripH * sc;
      const tilt = (-3.5 * Math.PI) / 180;
      ctx.save();
      ctx.translate(STORY_W / 2, STORY_H / 2 + 6);
      ctx.rotate(tilt);
      ctx.shadowColor = 'rgba(0,0,0,0.38)';
      ctx.shadowBlur = 70;
      ctx.shadowOffsetX = 10;
      ctx.shadowOffsetY = 34;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(strip, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      // Washi tape di atas strip
      ctx.save();
      ctx.translate(STORY_W / 2, STORY_H / 2 + 6);
      ctx.rotate(tilt);
      ctx.translate(0, -drawH / 2 + 8);
      ctx.rotate(0.05);
      ctx.scale(2.1, 2.1);
      drawSticker(ctx, 'washiTape');
      ctx.restore();

      await downloadCanvas(canvas, `myphoto-ig-story-${fileStamp(new Date())}.png`);
      setNotice('IG Story (1080×1920) berhasil diunduh.');
    } catch {
      setNotice('Gagal mengekspor IG Story. Coba lagi.');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadVideo = async (): Promise<void> => {
    if (exporting || !ready) return;
    setExporting('video');
    setNotice('');

    const VIDEO_BG: Record<string, string> = {
      'cloud-cream': '#F7F3EC',
      'midnight-noir': '#141312',
      'coquette-blush': '#FFE6EC',
      'matcha-oat': '#E4EBD8',
      'cyber-silver': '#E3E8F0',
      'cobalt-pop': '#2544EB',
      'aesthetic-grid': '#FBF9F3',
      'cinema-35mm': '#161514',
      'burgundy-stamp': '#4E1119',
      'memory-ticket': '#121110',
      'pastel-gingham': '#FFF0F5',
      'archive-memory': '#181817',
      'espresso-lace': '#2E1E1B',
    };

    try {
      await exportPhotoboothVideo({
        photos,
        caption,
        bgColor: VIDEO_BG[theme.id] ?? '#F7F3EC',
        textColor: theme.ink,
      });
      setNotice('Video motion berhasil diunduh.');
    } catch {
      setNotice('Browser tidak mendukung export video.');
    } finally {
      setExporting(null);
    }
  };

  const handleCreateShareLink = async (): Promise<void> => {
    if (exporting || !ready) return;
    setExporting('share');
    setNotice('');
    setCopied(false);
    try {
      await nextFrame();
      const canvas = renderStripCanvas(RENDER_SCALE);
      if (!canvas) throw new Error('canvas');
      const result = await uploadAndShareStrip(canvas, caption);
      setShareUrl(result.shareUrl);
      setNotice('Link & QR Code berhasil dibuat (aktif 24 jam).');
    } catch (err) {
      console.error(err);
      setNotice('Gagal membuat link share. Cek koneksi atau setup Supabase.');
    } finally {
      setExporting(null);
    }
  };

  const handleCopyLink = async (): Promise<void> => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  /* ═════════════ JSX ═════════════ */
  return (
    <div className="min-h-screen bg-[#F5F0E8] text-[#1E1C1A] antialiased" style={{ fontFamily: SANS_STACK }}>
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 pt-6 sm:px-8">
        <button
          type="button"
          onClick={() => {
            unlockAudio();
            onBack();
          }}
          className={cx(BTN_GHOST, 'px-4')}
        >
          <IconArrowLeft />
          <span className="hidden sm:inline">Kembali ke Booth</span>
          <span className="sm:hidden">Booth</span>
        </button>
        <div className="text-[22px] font-bold tracking-tight">
          myphoto<span className="text-[#B5432B]">.</span>
        </div>
        <button type="button" onClick={onNewSession} className={cx(BTN_GHOST, 'px-4')}>
          Sesi Baru
        </button>
      </header>

      <section className="mx-auto w-full max-w-6xl px-5 pb-6 pt-8 sm:px-8 sm:pt-10">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#B5432B]">Editor Photostrip</p>
        <h1 className="mt-3 text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
          Percantik{' '}
          <em className="font-normal italic" style={{ fontFamily: SERIF_STACK }}>
            stripmu.
          </em>
        </h1>
      </section>

      <main className="mx-auto grid w-full max-w-6xl gap-8 px-5 pb-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
        {/* ── Kiri: preview ── */}
        <div className="lg:sticky lg:top-6 lg:max-h-[calc(100vh_-_3rem)] lg:self-start lg:overflow-y-auto">
          <div className="rounded-[32px] border border-[#1E1C1A]/10 bg-[#EAE3D7] p-4 sm:p-6">
            <div className="flex flex-col items-center">
              {/* Celah mesin cetak */}
              <div className="relative z-20 h-7 w-full max-w-[420px] rounded-full bg-gradient-to-b from-[#34302C] to-[#1E1C1A] shadow-[0_6px_14px_-6px_rgba(0,0,0,0.5)]">
                <span className="absolute inset-x-6 bottom-1.5 h-[5px] rounded-full bg-black" />
                <span
                  className={cx(
                    'absolute right-5 top-2 h-1.5 w-1.5 rounded-full',
                    animating ? 'animate-pulse bg-[#FF6B4A]' : 'bg-[#4ADE80]',
                  )}
                />
              </div>

              <div className="flex w-full justify-center overflow-hidden px-6 pb-8">
                <canvas
                  ref={canvasRef}
                  width={STRIP_W * RENDER_SCALE}
                  height={stripH * RENDER_SCALE}
                  tabIndex={0}
                  role="application"
                  aria-label="Photostrip. Klik atau ketuk stiker untuk memilih, geser untuk memindahkan. Saat stiker terpilih: tombol panah menggeser, plus dan minus mengubah ukuran, R memutar, Delete menghapus."
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={handleKeyDown}
                  className={cx(
                    'block h-auto w-[min(100%,340px)] rounded-[4px] shadow-[0_24px_50px_-18px_rgba(30,28,26,0.55)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2B4BFF] focus-visible:ring-offset-4 focus-visible:ring-offset-[#EAE3D7] lg:h-[clamp(520px,calc(100dvh_-_20rem),900px)] lg:w-auto',
                    animating && 'pointer-events-none',
                  )}
                  style={{
                    touchAction: 'pan-y',
                    transform: developed ? 'translateY(0)' : 'translateY(-101%)',
                    filter: developed ? 'none' : 'grayscale(1) brightness(1.7) contrast(0.55) blur(5px)',
                    opacity: developed ? 1 : 0.4,
                    transition: reduceMotion
                      ? 'none'
                      : 'transform 1100ms cubic-bezier(0.22,0.8,0.28,1), filter 1900ms ease-out, opacity 700ms ease-out',
                  }}
                />
              </div>
            </div>

            {/* Kontrol stiker terpilih */}
            <div
              role="toolbar"
              aria-label="Kontrol stiker terpilih"
              className="flex flex-col gap-1 rounded-3xl bg-white/80 p-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="min-w-0 truncate px-3 text-xs font-medium text-[#5E574E]" aria-live="polite">
                {selected ? `Terpilih: ${selectedLabel}` : 'Ketuk stiker di strip untuk mengubahnya'}
              </p>
              <div className="flex items-center justify-center gap-0.5">
                <IconButton
                  label="Perkecil"
                  disabled={!selected}
                  onClick={() => updateSelected((s) => ({ ...s, scale: clamp(s.scale / 1.15, 0.4, 3.2) }))}
                >
                  <IconMinus />
                </IconButton>
                <IconButton
                  label="Perbesar"
                  disabled={!selected}
                  onClick={() => updateSelected((s) => ({ ...s, scale: clamp(s.scale * 1.15, 0.4, 3.2) }))}
                >
                  <IconPlus />
                </IconButton>
                <IconButton
                  label="Putar ke kiri"
                  disabled={!selected}
                  onClick={() => updateSelected((s) => ({ ...s, rotation: s.rotation - Math.PI / 12 }))}
                >
                  <IconRotateLeft />
                </IconButton>
                <IconButton
                  label="Putar ke kanan"
                  disabled={!selected}
                  onClick={() => updateSelected((s) => ({ ...s, rotation: s.rotation + Math.PI / 12 }))}
                >
                  <IconRotateRight />
                </IconButton>
                <IconButton label="Hapus stiker" disabled={!selected} danger onClick={deleteSelected}>
                  <IconTrash />
                </IconButton>
              </div>
            </div>
          </div>
        </div>

        {/* ── Kanan: kontrol ── */}
        <div className="space-y-5">
          <Panel step={1} title="Tema Frame" hint="Delapan pilihan warna & suasana.">
            <div role="radiogroup" aria-label="Tema frame" className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {THEMES.map((t) => {
                const active = t.id === themeId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setThemeId(t.id)}
                    className={cx(
                      'flex min-h-[60px] cursor-pointer items-center gap-3 rounded-2xl border p-2.5 text-left transition duration-200',
                      FOCUS,
                      active ? 'border-[#1E1C1A] bg-white shadow-sm' : 'border-transparent bg-[#F1EBDF] hover:bg-[#EAE3D6]',
                    )}
                  >
                    <span className="h-10 w-8 shrink-0 rounded-md ring-1 ring-black/10" style={{ background: t.swatch }} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{t.name}</span>
                      <span className="block truncate text-xs text-[#6B635A]">{t.note}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </Panel>

          <Panel step={2} title="Detail Studio Modern" hint="Nyalakan atau matikan sesuai selera.">
            <div className="-mx-1 space-y-1">
              <Switch
                checked={showPhotoMeta}
                onChange={setShowPhotoMeta}
                label="Nomor & tanggal pada foto"
                description="01–0X di kiri atas, YYYY.MM.DD di kanan bawah"
              />
              <Switch
                checked={showFooterMeta}
                onChange={setShowFooterMeta}
                label="Footer editorial"
                description="Garis tipis, brand myphoto., dan Studio Edition"
              />
              <Switch checked={grain} onChange={setGrain} label="Film grain halus" description="Tekstur analog pada foto" />
            </div>
          </Panel>

          <Panel step={3} title="Caption Editorial" hint="Catatan singkat di bawah photostrip.">
            <label htmlFor="caption" className="mb-2 block text-sm font-medium">
              Tulisan di bawah strip
            </label>
            <input
              id="caption"
              type="text"
              value={caption}
              maxLength={60}
              placeholder="Tulis caption singkat…"
              onChange={(e) => setCaption(e.target.value)}
              className="h-12 w-full rounded-2xl border border-[#1E1C1A]/15 bg-white px-4 text-[15px] outline-none transition placeholder:text-[#8A8176] focus:border-[#1E1C1A] focus:ring-2 focus:ring-[#2B4BFF]/30"
            />
            <p className="mt-1.5 text-right text-xs tabular-nums text-[#6B635A]">{caption.length}/60</p>

            <p className="mb-2 mt-2 text-sm font-medium" id="caption-font-label">
              Gaya font
            </p>
            <div role="radiogroup" aria-labelledby="caption-font-label" className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: 'serif', label: 'Editorial Serif', style: { fontFamily: SERIF_STACK, fontStyle: 'italic' } },
                  { value: 'sans', label: 'Modern Sans', style: { fontFamily: SANS_STACK, fontWeight: 600 } },
                  { value: 'mono', label: 'Mono', style: { fontFamily: MONO_STACK } },
                ] as const
              ).map((option) => {
                const active = option.value === captionFont;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setCaptionFont(option.value)}
                    style={option.style}
                    className={cx(
                      'min-h-[48px] cursor-pointer rounded-2xl px-2 text-[13px] leading-tight transition duration-200',
                      FOCUS,
                      active ? 'bg-[#1E1C1A] text-[#F5F0E8]' : 'bg-[#F1EBDF] text-[#2B2825] hover:bg-[#EAE3D6]',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </Panel>

          <Panel step={4} title="Stiker Ilustrasi" hint="Ketuk untuk menambah, lalu geser langsung di atas strip.">
            <div className="grid grid-cols-4 gap-2">
              {STICKERS.map((s) => (
                <button
                  key={s.kind}
                  type="button"
                  onClick={() => addSticker(s.kind)}
                  aria-label={`Tambah stiker ${s.label}`}
                  title={s.label}
                  className={cx(
                    'grid aspect-square min-h-[64px] cursor-pointer place-items-center rounded-2xl bg-[#F1EBDF] transition duration-200 hover:-translate-y-0.5 hover:bg-white hover:shadow-md active:translate-y-0',
                    FOCUS,
                  )}
                >
                  <StickerThumb kind={s.kind} redrawKey={fontsTick} />
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-xs text-[#6B635A]">
                {stickers.length === 0 ? 'Belum ada stiker.' : `${stickers.length} stiker di strip.`}
              </p>
              <button
                type="button"
                disabled={stickers.length === 0}
                onClick={() => {
                  setStickers([]);
                  setSelectedId(null);
                }}
                className={cx(
                  'min-h-[44px] cursor-pointer rounded-full px-4 text-[13px] font-semibold text-[#B5432B] transition duration-200 hover:bg-[#B5432B]/10 disabled:cursor-not-allowed disabled:text-[#8A8176] disabled:hover:bg-transparent',
                  FOCUS,
                )}
              >
                Hapus semua
              </button>
            </div>
          </Panel>

          <Panel step={5} title="Frame PNG Kustom" hint="100% di perangkatmu — tanpa upload ke server.">
            <input ref={frameInputRef} type="file" accept="image/png" className="sr-only" tabIndex={-1} onChange={handleFrameFile} />
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button type="button" onClick={() => frameInputRef.current?.click()} className={cx(BTN_GHOST, 'flex-1')}>
                <IconUpload />
                Upload Frame PNG
              </button>
              <button type="button" onClick={() => void handleDownloadTemplate()} className={cx(BTN_GHOST, 'flex-1')}>
                <IconDownload />
                Template Panduan PNG
              </button>
            </div>

            {frameError && (
              <p role="alert" className="mt-3 text-[13px] font-medium text-[#B5432B]">
                {frameError}
              </p>
            )}

            {frame && (
              <div className="mt-3 rounded-2xl bg-[#F1EBDF] p-1">
                <Switch
                  checked={useFrame}
                  onChange={setUseFrame}
                  label="Pakai frame kustom"
                  description={frame.name}
                />
                <div className="flex items-center justify-between gap-3 px-3 pb-2">
                  {frameMismatch ? (
                    <p className="text-xs text-[#B5432B]">
                      Rasio frame berbeda dari {STRIP_W} × {stripH} px, gambar akan diregangkan.
                    </p>
                  ) : (
                    <p className="text-xs text-[#6B635A]">Frame tampil di atas foto.</p>
                  )}
                  <button
                    type="button"
                    onClick={() => setFrame(null)}
                    className={cx(
                      'min-h-[44px] shrink-0 cursor-pointer rounded-full px-3 text-[13px] font-semibold text-[#B5432B] hover:bg-[#B5432B]/10',
                      FOCUS,
                    )}
                  >
                    Hapus
                  </button>
                </div>
              </div>
            )}

            <div className="mt-4 rounded-2xl border border-dashed border-[#1E1C1A]/20 p-4 text-[13px] leading-relaxed text-[#4A443D]">
              <p>
                Buat frame sendiri di{' '}
                <a
                  href="https://www.canva.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cx('inline-flex items-center gap-1 rounded font-semibold text-[#B5432B] underline underline-offset-2 hover:text-[#8E3320]', FOCUS)}
                >
                  Canva <IconExternal />
                </a>{' '}
                atau{' '}
                <a
                  href="https://www.figma.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cx('inline-flex items-center gap-1 rounded font-semibold text-[#B5432B] underline underline-offset-2 hover:text-[#8E3320]', FOCUS)}
                >
                  Figma <IconExternal />
                </a>
                .
              </p>
              <p className="mt-2">
                Gunakan ukuran kanvas{' '}
                <span className="font-semibold tabular-nums">
                  {STRIP_W} × {stripH} px
                </span>
                , biarkan area foto kosong (transparan), lalu ekspor sebagai PNG transparan dan upload di sini.
              </p>
            </div>
          </Panel>

          <Panel step={6} title="Unduh & Bagikan" hint="Resolusi tajam, bersih tanpa garis seleksi.">
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => void handleDownloadStrip()}
                disabled={!ready || exporting !== null}
                className={BTN_DARK}
              >
                <IconDownload />
                {exporting === 'strip' ? 'Memproses…' : 'Download Photostrip (PNG)'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadStory()}
                disabled={!ready || exporting !== null}
                className={BTN_ACCENT}
              >
                <IconDownload />
                {exporting === 'story' ? 'Memproses…' : 'Download IG Story (9:16 — 1080×1920 PNG)'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadVideo()}
                disabled={!ready || exporting !== null}
                className={BTN_GHOST}
              >
                <IconDownload />
                {exporting === 'video' ? 'Merakit Video…' : 'Download Video Motion (Loop)'}
              </button>

              {/* 👇 Tombol Buat Link & QR Code */}
              <button
                type="button"
                onClick={() => void handleCreateShareLink()}
                disabled={!ready || exporting !== null}
                className={BTN_GHOST}
              >
                {exporting === 'share' ? 'Mengunggah ke Cloud…' : 'Buat Link & QR Code (Aktif 24 Jam)'}
              </button>
            </div>

            {/* 👇 Kotak QR Code & Link Share (muncul setelah berhasil upload) */}
            {shareUrl && (
              <div className="mt-4 flex flex-col items-center rounded-2xl border border-[#1E1C1A]/10 bg-[#F5F0E8] p-5 text-center">
                <div className="rounded-xl bg-white p-3 shadow-sm">
                  <QRCodeSVG value={shareUrl} size={156} fgColor="#1E1C1A" />
                </div>
                <p className="mt-3 text-xs font-medium text-[#6B635A]">
                  Scan QR atau bagikan link ini (otomatis nonaktif setelah 24 jam):
                </p>
                <div className="mt-2.5 flex w-full items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="h-10 flex-1 rounded-xl border border-[#1E1C1A]/15 bg-white px-3 text-xs text-[#1E1C1A]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="h-10 shrink-0 cursor-pointer rounded-xl bg-[#1E1C1A] px-4 text-xs font-semibold text-white hover:bg-[#35312D]"
                  >
                    {copied ? 'Tersalin ✓' : 'Salin'}
                  </button>
                </div>
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2.5 text-xs font-semibold text-[#B5432B] underline underline-offset-2"
                >
                  Buka halaman share ↗
                </a>
              </div>
            )}

            <p className="mt-3 text-xs leading-snug text-[#6B635A]">
              Photostrip diekspor {STRIP_W * RENDER_SCALE} × {stripH * RENDER_SCALE} px. IG Story siap unggah ke
              Instagram Story &amp; TikTok.
            </p>
            <p role="status" aria-live="polite" className="mt-2 min-h-[1.25rem] text-[13px] font-medium text-[#2F6B4A]">
              {notice}
            </p>
          </Panel>
        </div>
      </main>
    </div>
  );
}