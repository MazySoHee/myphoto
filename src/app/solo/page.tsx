'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PhotostripEditor from '@/components/PhotostripEditor';
import { playBeep, playShutterSound, unlockAudio } from '@/utils/sound';

/* ───────────────────────── Tipe & konstanta ───────────────────────── */

type PoseCount = 3 | 4;
type TimerSec = 3 | 5;
type CamStatus = 'starting' | 'live' | 'error';
type View = 'booth' | 'editor';

interface FilterSpec {
  sepia?: number;
  hue?: number;
  saturate?: number;
  grayscale?: number;
  contrast?: number;
  brightness?: number;
}

interface AnalogFilter {
  id: string;
  label: string;
  spec: FilterSpec;
  css: string;
}

const OUT_W = 1200;
const OUT_H = 900; // rasio 4:3

const SERIF = '"Instrument Serif", "Playfair Display", "Cormorant Garamond", Georgia, "Times New Roman", serif';
const SANS = '"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2B4BFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F0E8]';
const BTN_BASE =
  'inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold transition duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100';
const BTN_ACCENT = `${BTN_BASE} bg-[#B5432B] text-white shadow-[0_10px_24px_-12px_rgba(181,67,43,0.8)] hover:bg-[#9C3823] disabled:bg-[#D9D1C4] disabled:text-[#6F675D] disabled:shadow-none ${FOCUS}`;
const BTN_GHOST = `${BTN_BASE} border border-[#1E1C1A]/15 bg-white/60 text-[#1E1C1A] hover:bg-white disabled:border-transparent disabled:bg-transparent disabled:text-[#8A8176] ${FOCUS}`;

const CARD = 'rounded-[28px] border border-[#1E1C1A]/10 bg-white/70 p-5 shadow-[0_1px_0_rgba(30,28,26,0.04)]';

const SWATCH = 'linear-gradient(135deg, #f7d6b8 0%, #e0865f 38%, #8c6aa3 68%, #5f86c4 100%)';

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* ───────────────────────── Filter analog ───────────────────────── */

function buildCss(spec: FilterSpec): string {
  const parts: string[] = [];
  if (spec.sepia) parts.push(`sepia(${spec.sepia})`);
  if (spec.hue) parts.push(`hue-rotate(${spec.hue}deg)`);
  if (spec.saturate !== undefined && spec.saturate !== 1) parts.push(`saturate(${spec.saturate})`);
  if (spec.grayscale) parts.push(`grayscale(${spec.grayscale})`);
  if (spec.contrast !== undefined && spec.contrast !== 1) parts.push(`contrast(${spec.contrast})`);
  if (spec.brightness !== undefined && spec.brightness !== 1) parts.push(`brightness(${spec.brightness})`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function makeFilter(id: string, label: string, spec: FilterSpec): AnalogFilter {
  return { id, label, spec, css: buildCss(spec) };
}

const FILTERS: AnalogFilter[] = [
  makeFilter('original', 'Original', {}),
  makeFilter('warm-kodak', 'Warm Kodak', { sepia: 0.22, hue: -8, saturate: 1.3, contrast: 1.06, brightness: 1.04 }),
  makeFilter('classic-bw', 'Classic B&W', { grayscale: 1, contrast: 1.18, brightness: 1.02 }),
  makeFilter('faded-90s', 'Faded 90s', { sepia: 0.12, saturate: 0.8, contrast: 0.88, brightness: 1.08 }),
  makeFilter('soft-fuji', 'Soft Fuji', { hue: 6, saturate: 1.1, contrast: 0.95, brightness: 1.06 }),
];

/**
 * Fallback untuk browser yang belum mendukung `ctx.filter` pada canvas (mis. Safari):
 * filter yang sama dihitung manual per-piksel supaya hasil jepretan = live preview.
 */
type Mat3 = [number, number, number, number, number, number, number, number, number];

function mulMat(a: Mat3, b: Mat3): Mat3 {
  const out: number[] = new Array<number>(9).fill(0);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      let sum = 0;
      for (let k = 0; k < 3; k += 1) sum += a[r * 3 + k] * b[k * 3 + c];
      out[r * 3 + c] = sum;
    }
  }
  return out as Mat3;
}

function sepiaMat(a: number): Mat3 {
  const i = 1 - a;
  return [
    0.393 + 0.607 * i, 0.769 - 0.769 * i, 0.189 - 0.189 * i,
    0.349 - 0.349 * i, 0.686 + 0.314 * i, 0.168 - 0.168 * i,
    0.272 - 0.272 * i, 0.534 - 0.534 * i, 0.131 + 0.869 * i,
  ];
}

function hueMat(deg: number): Mat3 {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ];
}

function satMat(v: number): Mat3 {
  return [
    0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v,
    0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v,
    0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v,
  ];
}

function grayMat(a: number): Mat3 {
  const i = 1 - a;
  return [
    0.2126 + 0.7874 * i, 0.7152 - 0.7152 * i, 0.0722 - 0.0722 * i,
    0.2126 - 0.2126 * i, 0.7152 + 0.2848 * i, 0.0722 - 0.0722 * i,
    0.2126 - 0.2126 * i, 0.7152 - 0.7152 * i, 0.0722 + 0.9278 * i,
  ];
}

function applyPixelFilter(image: ImageData, spec: FilterSpec): void {
  let m: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (spec.sepia) m = mulMat(sepiaMat(spec.sepia), m);
  if (spec.hue) m = mulMat(hueMat(spec.hue), m);
  if (spec.saturate !== undefined) m = mulMat(satMat(spec.saturate), m);
  if (spec.grayscale) m = mulMat(grayMat(spec.grayscale), m);
  const contrast = spec.contrast ?? 1;
  const brightness = spec.brightness ?? 1;

  const d = image.data; // Uint8ClampedArray → otomatis di-clamp 0–255
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const nr = m[0] * r + m[1] * g + m[2] * b;
    const ng = m[3] * r + m[4] * g + m[5] * b;
    const nb = m[6] * r + m[7] * g + m[8] * b;
    d[i] = ((nr - 127.5) * contrast + 127.5) * brightness;
    d[i + 1] = ((ng - 127.5) * contrast + 127.5) * brightness;
    d[i + 2] = ((nb - 127.5) * contrast + 127.5) * brightness;
  }
}

/* ───────────────────────── Ikon (SVG, bukan emoji) ───────────────────────── */

function Svg({ children, className = 'h-5 w-5' }: { children: React.ReactNode; className?: string }) {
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

function IconArrowRight() {
  return (
    <Svg>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Svg>
  );
}

function IconRefresh() {
  return (
    <Svg>
      <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
    </Svg>
  );
}

function IconLock() {
  return (
    <Svg className="h-3.5 w-3.5">
      <rect x="5" y="11" width="14" height="9" rx="2.5" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Svg>
  );
}

function IconCamera() {
  return (
    <Svg>
      <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </Svg>
  );
}

/* ───────────────────────── Komponen kecil ───────────────────────── */

interface SegmentedProps<T extends number | string> {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}

function Segmented<T extends number | string>({ label, value, options, onChange, disabled }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-full bg-[#E9E2D6] p-1">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cx(
              'min-h-[44px] cursor-pointer rounded-full px-4 text-sm font-semibold transition duration-200',
              FOCUS,
              active ? 'bg-[#1E1C1A] text-[#F5F0E8] shadow-sm' : 'text-[#4A443D] hover:bg-white/70',
              disabled && 'cursor-not-allowed',
              disabled && !active && 'opacity-45 hover:bg-transparent',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function FilterPicker({
  value,
  onChange,
  layout,
}: {
  value: string;
  onChange: (id: string) => void;
  layout: 'grid' | 'scroll';
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Filter analog"
      className={
        layout === 'grid'
          ? 'grid grid-cols-3 gap-2.5'
          : '-mx-1 flex snap-x gap-2.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
      }
    >
      {FILTERS.map((filter) => {
        const active = filter.id === value;
        return (
          <button
            key={filter.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(filter.id)}
            className={cx(
              'cursor-pointer rounded-2xl p-1.5 text-left transition duration-200',
              FOCUS,
              layout === 'scroll' && 'w-[96px] shrink-0 snap-start',
              active ? 'bg-[#1E1C1A] text-[#F5F0E8]' : 'bg-[#EFE9DE] text-[#2B2825] hover:bg-[#E6DFD1]',
            )}
          >
            <span
              className="block aspect-[4/3] w-full overflow-hidden rounded-xl"
              style={{ background: SWATCH, filter: filter.css }}
            />
            <span className="mt-1.5 block px-1 pb-0.5 text-[12px] font-semibold leading-tight">{filter.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ───────────────────────── Halaman utama ───────────────────────── */

export default function Page() {
  const [view, setView] = useState<View>('booth');
  const [poseCount, setPoseCount] = useState<PoseCount>(4);
  const [timerSec, setTimerSec] = useState<TimerSec>(3);
  const [filterId, setFilterId] = useState<string>('original');
  const [photos, setPhotos] = useState<(string | null)[]>(() => Array.from({ length: 4 }, () => null));
  const [retakeIndex, setRetakeIndex] = useState<number | null>(null);

  const [camStatus, setCamStatus] = useState<CamStatus>('starting');
  const [camError, setCamError] = useState('');
  const [camAttempt, setCamAttempt] = useState(0);

  const [capturing, setCapturing] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [flash, setFlash] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const filterRef = useRef<string>(filterId);
  const captureTargetRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    filterRef.current = filterId;
  }, [filterId]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  /* ── Kamera: nyalakan di booth, matikan otomatis saat masuk editor ── */
  useEffect(() => {
    if (view !== 'booth') return undefined;

    let cancelled = false;
    let stream: MediaStream | null = null;

    const start = async (): Promise<void> => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw new DOMException('Konteks tidak aman', 'SecurityError');
        }
        const media = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        const video = videoRef.current;
        if (video) {
          video.srcObject = media;
          try {
            await video.play();
          } catch {
            /* autoplay diblokir — atribut autoPlay + muted biasanya cukup */
          }
        }
        if (!cancelled) setCamStatus('live');
      } catch (error) {
        if (cancelled) return;
        const name = error instanceof DOMException ? error.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCamError('Izin kamera ditolak. Aktifkan izin kamera di pengaturan browser, lalu coba lagi.');
        } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
          setCamError('Kamera tidak ditemukan di perangkat ini.');
        } else if (name === 'NotReadableError') {
          setCamError('Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.');
        } else if (name === 'SecurityError') {
          setCamError('Kamera hanya bisa diakses lewat HTTPS atau localhost.');
        } else {
          setCamError('Kamera tidak bisa dinyalakan. Coba muat ulang halaman.');
        }
        setCamStatus('error');
      }
    };

    void start();

    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [view, camAttempt]);

  /* ── Turunan state ── */
  const activeFilter = useMemo(() => FILTERS.find((f) => f.id === filterId) ?? FILTERS[0], [filterId]);
  const filledCount = photos.filter(Boolean).length;
  const firstEmpty = photos.findIndex((p) => p === null);
  const allDone = firstEmpty === -1;
  const targetIndex = retakeIndex ?? (allDone ? null : firstEmpty);
  const sessionStarted = capturing || filledCount > 0;
  const canShoot = camStatus === 'live' && !capturing && targetIndex !== null;
  const readyPhotos = useMemo(() => photos.filter((p): p is string => p !== null), [photos]);

  /* ── Ambil foto: center-crop 4:3 + mirror + filter ikut terekam ── */
  const capturePhoto = useCallback((): string | null => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;

    const canvas = document.createElement('canvas');
    canvas.width = OUT_W;
    canvas.height = OUT_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const target = OUT_W / OUT_H;
    let sw = vw;
    let sh = vh;
    if (vw / vh > target) sw = vh * target;
    else sh = vw / target;
    const sx = (vw - sw) / 2;
    const sy = (vh - sh) / 2;

    const filter = FILTERS.find((f) => f.id === filterRef.current) ?? FILTERS[0];
    const nativeFilter = typeof ctx.filter === 'string';

    ctx.imageSmoothingQuality = 'high';
    ctx.save();
    ctx.translate(OUT_W, 0);
    ctx.scale(-1, 1); // sama dengan mirror pada live preview
    if (nativeFilter) ctx.filter = filter.css;
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, OUT_W, OUT_H);
    ctx.restore();

    if (!nativeFilter && filter.css !== 'none') {
      const data = ctx.getImageData(0, 0, OUT_W, OUT_H);
      applyPixelFilter(data, filter.spec);
      ctx.putImageData(data, 0, 0);
    }
    return canvas.toDataURL('image/jpeg', 0.92);
  }, []);

  const doCapture = useCallback(() => {
    setFlash(true);
    playShutterSound();
    const url = capturePhoto();
    const index = captureTargetRef.current;
    if (url && index !== null) {
      setPhotos((prev) => prev.map((p, i) => (i === index ? url : p)));
    }
    setRetakeIndex(null);
    setCapturing(false);
    setCountdown(null);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlash(false), 90);
  }, [capturePhoto]);

  /* ── Hitung mundur: 1 beep per detik, detik terakhir lebih tinggi ── */
  useEffect(() => {
    if (countdown === null) return undefined;
    if (countdown <= 0) {
      doCapture();
      return undefined;
    }
    playBeep(countdown === 1);
    const id = window.setTimeout(() => {
      setCountdown((c) => (c === null ? null : c - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [countdown, doCapture]);

  /* ── Handler ── */
  const handleReady = () => {
    if (!canShoot || targetIndex === null) return;
    unlockAudio();
    captureTargetRef.current = targetIndex;
    setCapturing(true);
    setCountdown(timerSec);
  };

  const resetSession = useCallback(() => {
    setCountdown(null);
    setCapturing(false);
    setRetakeIndex(null);
    setPhotos((prev) => prev.map(() => null));
  }, []);

  const changePoseCount = (next: PoseCount) => {
    if (sessionStarted) return;
    setPoseCount(next);
    setPhotos(Array.from({ length: next }, () => null));
    setRetakeIndex(null);
  };

  const toggleRetake = (index: number) => {
    if (capturing) return;
    setRetakeIndex((current) => (current === index ? null : index));
  };

  const retryCamera = () => {
    setCamError('');
    setCamStatus('starting');
    setCamAttempt((n) => n + 1);
  };

  const goEditor = () => {
    unlockAudio();
    setView('editor');
  };

  const backToBooth = () => {
    setCamError('');
    setCamStatus('starting');
    setView('booth');
  };

  const newSession = () => {
    resetSession();
    backToBooth();
  };

  /* ── Editor ── */
  if (view === 'editor') {
    return <PhotostripEditor photos={readyPhotos} onBack={backToBooth} onNewSession={newSession} />;
  }

  /* ── Booth ── */
  let ctaLabel = 'Menunggu kamera…';
  if (capturing) ctaLabel = `Bersiap… ${countdown !== null && countdown > 0 ? countdown : ''}`;
  else if (camStatus === 'live' && targetIndex !== null) ctaLabel = `Ready! Ambil Pose #${targetIndex + 1}`;

  let hint = 'Atur gayamu dulu — foto baru diambil setelah kamu menekan Ready.';
  if (retakeIndex !== null) hint = `Mengulang pose #${retakeIndex + 1}. Foto lama akan diganti saat kamu menekan Ready.`;
  else if (allDone) hint = 'Semua pose terkumpul. Puas? Lanjut ke editor, atau ulangi pose tertentu.';

  return (
    <div className="min-h-screen bg-[#F5F0E8] text-[#1E1C1A] antialiased" style={{ fontFamily: SANS }}>
      <style>{`
        @keyframes mp-pop {
          0% { transform: scale(1.35); opacity: 0; }
          25% { opacity: 1; }
          100% { transform: scale(0.92); opacity: 0.92; }
        }
        .mp-pop { animation: mp-pop 0.9s cubic-bezier(0.22, 1, 0.36, 1) both; }
        @media (prefers-reduced-motion: reduce) { .mp-pop { animation: none; } }
      `}</style>

      {/* Flash putih layar penuh */}
      <div
        aria-hidden="true"
        className={cx(
          'pointer-events-none fixed inset-0 z-50 bg-white transition-opacity',
          flash ? 'opacity-100 duration-0' : 'opacity-0 duration-500',
        )}
      />

      {/* Pengumuman untuk screen reader */}
      <div role="status" aria-live="polite" className="sr-only">
        {countdown !== null && countdown > 0 ? `Hitungan mundur ${countdown}` : ''}
      </div>

      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 pt-6 sm:px-8">
        <div className="text-[22px] font-bold tracking-tight">
          myphoto<span className="text-[#B5432B]">.</span>
        </div>
        <p className="hidden items-center gap-2 rounded-full border border-[#1E1C1A]/10 bg-white/60 px-3.5 py-1.5 text-xs font-medium text-[#5E574E] sm:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-[#2F8F5B]" />
          Tanpa login · Foto diproses di perangkatmu
        </p>
      </header>

      <section className="mx-auto w-full max-w-6xl px-5 pb-6 pt-8 sm:px-8 sm:pt-10">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#B5432B]">Photo Booth · Studio Edition</p>
        <h1 className="mt-3 text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
          Atur gaya dulu,{' '}
          <em className="font-normal italic" style={{ fontFamily: SERIF }}>
            baru jepret.
          </em>
        </h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-[#5E574E]">
          Pilih jumlah pose, tentukan filter analog favoritmu, lalu tekan Ready tiap kali kamu siap bergaya.
        </p>
      </section>

      <main className="mx-auto grid w-full max-w-6xl gap-6 px-5 pb-16 sm:px-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-8">
        {/* Panel pengaturan */}
        <aside className="space-y-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className={CARD}>
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#5E574E]">Pengaturan Sesi</h2>
              {sessionStarted && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B5432B]">
                  <IconLock /> Terkunci
                </span>
              )}
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <p className="mb-2 text-[13px] font-medium">Jumlah Pose</p>
                <Segmented<PoseCount>
                  label="Jumlah pose"
                  value={poseCount}
                  options={[
                    { value: 3, label: '3 Pose' },
                    { value: 4, label: '4 Pose' },
                  ]}
                  onChange={changePoseCount}
                  disabled={sessionStarted}
                />
                {sessionStarted && (
                  <p className="mt-2 text-xs leading-snug text-[#6B635A]">
                    Jumlah pose terkunci selama sesi berjalan. Tekan “Ulang dari Awal” untuk mengganti.
                  </p>
                )}
              </div>

              <div>
                <p className="mb-2 text-[13px] font-medium">Timer Hitung Mundur</p>
                <Segmented<TimerSec>
                  label="Durasi timer"
                  value={timerSec}
                  options={[
                    { value: 3, label: '3s' },
                    { value: 5, label: '5s' },
                  ]}
                  onChange={setTimerSec}
                  disabled={capturing}
                />
              </div>
            </div>
          </div>

          <div className={cx(CARD, 'hidden lg:block')}>
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#5E574E]">Filter Analog</h2>
            <p className="mt-1 text-[13px] text-[#6B635A]">Langsung terlihat di kamera dan ikut terekam di foto.</p>
            <div className="mt-4">
              <FilterPicker value={filterId} onChange={setFilterId} layout="grid" />
            </div>
          </div>
        </aside>

        {/* Kamera */}
        <section
          aria-label="Kamera"
          className="overflow-hidden rounded-[32px] border border-[#1E1C1A]/10 bg-white/70 p-3 shadow-[0_30px_60px_-40px_rgba(30,28,26,0.45)] sm:p-4 lg:col-start-1 lg:row-start-1"
        >
          <div className="relative aspect-[4/3] overflow-hidden rounded-[22px] bg-[#1E1C1A]">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              aria-label="Pratinjau kamera"
              className="absolute inset-0 h-full w-full -scale-x-100 object-cover"
              style={{ filter: activeFilter.css }}
            />

            {/* Bingkai viewfinder */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-4 sm:inset-6">
              <span className="absolute left-0 top-0 h-6 w-6 rounded-tl-lg border-l-2 border-t-2 border-white/80" />
              <span className="absolute right-0 top-0 h-6 w-6 rounded-tr-lg border-r-2 border-t-2 border-white/80" />
              <span className="absolute bottom-0 left-0 h-6 w-6 rounded-bl-lg border-b-2 border-l-2 border-white/80" />
              <span className="absolute bottom-0 right-0 h-6 w-6 rounded-br-lg border-b-2 border-r-2 border-white/80" />
            </div>

            {camStatus === 'live' && (
              <>
                <span className="absolute left-7 top-7 rounded-full bg-black/45 px-3 py-1 text-xs font-semibold text-white backdrop-blur sm:left-9 sm:top-9">
                  {targetIndex !== null ? `Pose ${targetIndex + 1}/${poseCount}` : 'Semua pose siap'}
                </span>
                <span className="absolute right-7 top-7 inline-flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1 text-xs font-semibold text-white backdrop-blur sm:right-9 sm:top-9">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#FF5A3C]" />
                  LIVE · {timerSec}s
                </span>
              </>
            )}

            {countdown !== null && countdown > 0 && (
              <div key={countdown} className="mp-pop absolute inset-0 grid place-items-center">
                <span
                  className="text-[9rem] italic leading-none text-white sm:text-[12rem]"
                  style={{ fontFamily: SERIF, textShadow: '0 8px 40px rgba(0,0,0,0.45)' }}
                >
                  {countdown}
                </span>
              </div>
            )}

            {camStatus === 'starting' && (
              <div className="absolute inset-0 grid place-items-center bg-[#1E1C1A] p-6 text-center text-white">
                <div className="flex flex-col items-center gap-3">
                  <span className="h-7 w-7 animate-spin rounded-full border-2 border-white/25 border-t-white" />
                  <p className="text-sm font-medium">Menyalakan kamera…</p>
                  <p className="max-w-xs text-xs text-white/70">Izinkan akses kamera saat browser menanyakan.</p>
                </div>
              </div>
            )}

            {camStatus === 'error' && (
              <div className="absolute inset-0 grid place-items-center bg-[#1E1C1A] p-6 text-center text-white">
                <div className="flex max-w-sm flex-col items-center gap-4">
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-white/10">
                    <IconCamera />
                  </span>
                  <p className="text-sm leading-relaxed text-white/90">{camError}</p>
                  <button
                    type="button"
                    onClick={retryCamera}
                    className={cx(BTN_BASE, 'bg-white text-[#1E1C1A] hover:bg-[#F5F0E8]', FOCUS)}
                  >
                    Coba Lagi
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 space-y-3 sm:mt-4">
            <div className="lg:hidden">
              <FilterPicker value={filterId} onChange={setFilterId} layout="scroll" />
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              {allDone && retakeIndex === null ? (
                <button type="button" onClick={goEditor} disabled={capturing} className={cx(BTN_ACCENT, 'flex-1')}>
                  Lanjut ke Editor Photostrip
                  <IconArrowRight />
                </button>
              ) : (
                <button type="button" onClick={handleReady} disabled={!canShoot} className={cx(BTN_ACCENT, 'flex-1')}>
                  {ctaLabel}
                </button>
              )}
              <button type="button" onClick={resetSession} disabled={!sessionStarted} className={BTN_GHOST}>
                <IconRefresh />
                Ulang dari Awal
              </button>
            </div>

            <p className="px-1 text-center text-xs leading-snug text-[#6B635A]">{hint}</p>
          </div>
        </section>

        {/* Hasil pose */}
        <section aria-label="Hasil pose" className={cx(CARD, 'lg:col-start-1 lg:row-start-2')}>
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#5E574E]">Hasil Pose</h2>
            <span className="text-sm font-semibold tabular-nums">
              {filledCount}/{poseCount}
            </span>
          </div>

          <ul className={cx('mt-4 grid gap-3', poseCount === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3')}>
            {photos.map((photo, index) => {
              const isTarget = targetIndex === index;
              const isRetaking = retakeIndex === index;
              return (
                <li key={index} className="min-w-0">
                  <div
                    className={cx(
                      'relative aspect-[4/3] overflow-hidden rounded-2xl transition duration-200',
                      photo ? 'bg-[#E9E2D6]' : 'border-2 border-dashed bg-[#F1EBDF]',
                      isTarget ? 'border-[#B5432B] ring-2 ring-[#B5432B] ring-offset-2 ring-offset-white' : 'border-[#1E1C1A]/20',
                    )}
                  >
                    {photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photo} alt={`Hasil pose ${index + 1}`} className="h-full w-full object-cover" />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-2xl italic text-[#8A8176]" style={{ fontFamily: SERIF }}>
                        {index + 1}
                      </span>
                    )}
                    <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                  </div>

                  {photo ? (
                    <button
                      type="button"
                      onClick={() => toggleRetake(index)}
                      disabled={capturing}
                      aria-pressed={isRetaking}
                      className={cx(
                        'mt-2 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold transition duration-200 disabled:cursor-not-allowed disabled:opacity-50',
                        FOCUS,
                        isRetaking
                          ? 'bg-[#B5432B] text-white hover:bg-[#9C3823]'
                          : 'border border-[#1E1C1A]/15 bg-white/70 text-[#1E1C1A] hover:bg-white',
                      )}
                    >
                      <IconRefresh />
                      {isRetaking ? 'Batal Ulang' : 'Retake'}
                    </button>
                  ) : (
                    <p className="mt-2 flex min-h-[44px] items-center justify-center text-center text-xs text-[#6B635A]">
                      {isTarget ? 'Berikutnya' : 'Menunggu'}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </main>
    </div>
  );
}