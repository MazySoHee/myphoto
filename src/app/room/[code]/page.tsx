'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { playBeep, playShutterSound, unlockAudio } from '@/utils/sound';
import { mergeDuoPhotos } from '@/utils/duoMerge';
import PhotostripEditor from '@/components/PhotostripEditor';

const FILTERS = [
  { name: 'Original', css: 'none' },
  { name: 'Warm Kodak', css: 'sepia(0.35) contrast(1.1) saturate(1.25) brightness(1.02)' },
  { name: 'Classic B&W', css: 'grayscale(1) contrast(1.25) brightness(0.98)' },
  { name: 'Faded 90s', css: 'sepia(0.2) contrast(0.9) brightness(1.08) saturate(0.85)' },
  { name: 'Soft Fuji', css: 'contrast(1.05) saturate(1.1) hue-rotate(-8deg) brightness(1.03)' },
];

interface Member {
  id: string;
  joinedAt: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function DuoRoomContent() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const roomCode = (params.code || 'ROOM').toUpperCase();

  // ID unik untuk tab/perangkat ini
  const [myId] = useState(() => `u-${Math.random().toString(36).slice(2, 9)}`);
  const [joinedAt] = useState(() => Date.now());

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);

  // Menyimpan potongan foto sementara sebelum digabung: { [poseIndex]: { left?, right? } }
  const pendingShotsRef = useRef<Record<number, { left?: string; right?: string }>>({});

  const [mode, setMode] = useState<'booth' | 'editor'>('booth');
  const [members, setMembers] = useState<Member[]>([]);
  const [poseCount, setPoseCount] = useState<3 | 4>(4);
  const [timerDuration, setTimerDuration] = useState<3 | 5>(3);
  const [selectedFilter, setSelectedFilter] = useState(FILTERS[1]);
  const selectedFilterRef = useRef(selectedFilter);

  const [mergedPhotos, setMergedPhotos] = useState<string[]>([]);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isFlashing, setIsFlashing] = useState(false);
  const [statusText, setStatusText] = useState('Menghubungkan ke room…');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteUrl, setInviteUrl] = useState('');

  // Tentukan posisi berdasarkan urutan masuk (terlama = Host / Kiri, kedua = Guest / Kanan)
  const sortedMembers = [...members].sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
  const myIndex = sortedMembers.findIndex((m) => m.id === myId);
  const mySide: 'left' | 'right' | 'spectator' = myIndex === 0 ? 'left' : myIndex === 1 ? 'right' : 'spectator';
  const isHost = mySide === 'left';
  const isRoomReady = sortedMembers.length >= 2;
  const isSessionComplete = mergedPhotos.length >= poseCount;

  const mySideRef = useRef(mySide);
  useEffect(() => {
    mySideRef.current = mySide;
  }, [mySide]);

  useEffect(() => {
    selectedFilterRef.current = selectedFilter;
  }, [selectedFilter]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setInviteUrl(`${window.location.origin}/room/${roomCode}`);
    }
  }, [roomCode]);

  // 1. Nyalakan kamera saat di mode booth
  useEffect(() => {
    if (mode !== 'booth') return;
    let stream: MediaStream | null = null;

    async function startCamera() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: false,
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch {
        setCameraError('Kamera tidak bisa diakses. Pastikan izin kamera aktif.');
      }
    }

    startCamera();
    return () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [mode]);

  // 2. Potret setengah bingkai (400 x 600, rasio 2:3) agar ringan dikirim via Realtime
  const captureHalfFrame = useCallback((): string | null => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return null;

    const targetW = 400;
    const targetH = 600;
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const videoRatio = video.videoWidth / video.videoHeight;
    const targetRatio = targetW / targetH;
    let sx = 0;
    let sy = 0;
    let sw = video.videoWidth;
    let sh = video.videoHeight;

    if (videoRatio > targetRatio) {
      sw = video.videoHeight * targetRatio;
      sx = (video.videoWidth - sw) / 2;
    } else {
      sh = video.videoWidth / targetRatio;
      sy = (video.videoHeight - sh) / 2;
    }

    ctx.save();
    ctx.filter = selectedFilterRef.current.css;
    ctx.translate(targetW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetW, targetH);
    ctx.restore();

    return canvas.toDataURL('image/jpeg', 0.78);
  }, []);

  // 3. Gabungkan foto kiri + kanan jika keduanya untuk pose tersebut sudah masuk
  const tryMergePose = useCallback(async (poseIdx: number) => {
    const pair = pendingShotsRef.current[poseIdx];
    if (!pair?.left || !pair?.right) return;

    try {
      const merged = await mergeDuoPhotos(pair.left, pair.right);
      setMergedPhotos((prev) => {
        const next = [...prev];
        next[poseIdx] = merged;
        return next;
      });
      setStatusText(`Pose #${poseIdx + 1} berhasil digabungkan!`);
    } catch {
      setStatusText('Gagal menggabungkan foto. Coba retake pose ini.');
    }
  }, []);

  // 4. Jalankan hitungan mundur serentak lalu kirim foto ke room
  const executeSyncedShot = useCallback(
    async (poseIdx: number, seconds: number) => {
      if (mySideRef.current === 'spectator') return;
      setIsCapturing(true);
      setStatusText(`Bersiap Pose #${poseIdx + 1}…`);

      for (let i = seconds; i >= 1; i--) {
        setCountdown(i);
        playBeep(i === 1);
        await sleep(1000);
      }

      setCountdown(null);
      playShutterSound();
      setIsFlashing(true);

      const halfPhoto = captureHalfFrame();
      await sleep(180);
      setIsFlashing(false);

      if (halfPhoto && channelRef.current) {
        setStatusText('Menggabungkan foto dengan temanmu…');
        await channelRef.current.send({
          type: 'broadcast',
          event: 'photo_piece',
          payload: {
            poseIdx,
            side: mySideRef.current,
            dataUrl: halfPhoto,
          },
        });
      }

      setIsCapturing(false);
    },
    [captureHalfFrame],
  );

  // 5. Koneksi Supabase Realtime (Presence + Broadcast)
  useEffect(() => {
    const channel = supabase.channel(`myphoto-room-${roomCode}`, {
      config: {
        broadcast: { self: true },
        presence: { key: myId },
      },
    });

    channelRef.current = channel;

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<{ joinedAt: number }>();
        const list: Member[] = Object.entries(state).map(([id, metas]) => ({
          id,
          joinedAt: metas[0]?.joinedAt ?? Date.now(),
        }));
        setMembers(list);
      })
      .on('broadcast', { event: 'start_shot' }, ({ payload }) => {
        void executeSyncedShot(payload.poseIdx, payload.seconds);
      })
      .on('broadcast', { event: 'photo_piece' }, ({ payload }) => {
        const { poseIdx, side, dataUrl } = payload as {
          poseIdx: number;
          side: 'left' | 'right';
          dataUrl: string;
        };
        if (!pendingShotsRef.current[poseIdx]) {
          pendingShotsRef.current[poseIdx] = {};
        }
        pendingShotsRef.current[poseIdx][side] = dataUrl;
        void tryMergePose(poseIdx);
      })
      .on('broadcast', { event: 'sync_config' }, ({ payload }) => {
        if (payload.poseCount) setPoseCount(payload.poseCount);
        if (payload.timerDuration) setTimerDuration(payload.timerDuration);
      })
      .on('broadcast', { event: 'reset_session' }, () => {
        pendingShotsRef.current = {};
        setMergedPhotos([]);
        setMode('booth');
        setStatusText('Sesi diulang dari awal.');
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ joinedAt });
          setStatusText('Terhubung ke room.');
        }
      });

    return () => {
      void supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [roomCode, myId, joinedAt, executeSyncedShot, tryMergePose]);

  // Aksi Host: memicu jepretan serentak
  const triggerShot = async (poseIdx: number) => {
    if (!channelRef.current || isCapturing || !isRoomReady) return;
    unlockAudio();
    await channelRef.current.send({
      type: 'broadcast',
      event: 'start_shot',
      payload: { poseIdx, seconds: timerDuration },
    });
  };

  const handleChangePoseCount = async (count: 3 | 4) => {
    setPoseCount(count);
    await channelRef.current?.send({
      type: 'broadcast',
      event: 'sync_config',
      payload: { poseCount: count },
    });
  };

  const handleChangeTimer = async (sec: 3 | 5) => {
    setTimerDuration(sec);
    await channelRef.current?.send({
      type: 'broadcast',
      event: 'sync_config',
      payload: { timerDuration: sec },
    });
  };

  const handleReset = async () => {
    await channelRef.current?.send({
      type: 'broadcast',
      event: 'reset_session',
      payload: {},
    });
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  // Jika sudah masuk ke mode Editor, pakai PhotostripEditor yang sama persis!
  if (mode === 'editor') {
    return (
      <PhotostripEditor
        photos={mergedPhotos.filter(Boolean)}
        onBack={() => setMode('booth')}
        onNewSession={() => {
          void handleReset();
        }}
      />
    );
  }

  return (
    <main className="min-h-screen bg-[#F5F0E8] px-4 py-8 text-[#1E1C1A]">
      <canvas ref={canvasRef} className="hidden" />

      {/* Header */}
      <header className="mx-auto mb-6 flex max-w-4xl items-center justify-between">
        <Link
          href="/"
          className="rounded-full border border-[#1E1C1A]/15 bg-white/70 px-4 py-2 text-sm font-medium hover:bg-white"
        >
          ← Keluar Room
        </Link>
        <div className="text-center">
          <div className="text-xl font-bold tracking-tight">
            myphoto<span className="text-[#B5432B]">.</span>{' '}
            <span className="rounded-full bg-[#1E1C1A] px-2.5 py-0.5 text-xs font-semibold text-[#F5F0E8]">
              DUO ROOM
            </span>
          </div>
          <p className="mt-0.5 font-mono text-xs text-[#6B635A]">KODE: {roomCode}</p>
        </div>
        <div className="rounded-full bg-white/80 px-3 py-1.5 text-xs font-semibold">
          {sortedMembers.length}/2 Orang
        </div>
      </header>

      {/* Kartu Undangan (tampil jika baru 1 orang di room) */}
      {!isRoomReady && (
        <div className="mx-auto mb-6 max-w-xl rounded-[28px] border border-[#1E1C1A]/10 bg-white/85 p-6 text-center shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#B5432B]">
            Menunggu Teman Bergabung
          </p>
          <h2 className="mt-2 text-xl font-semibold">Undang 1 temanmu ke room ini</h2>
          <p className="mt-1 text-xs text-[#6B635A]">
            Kamu di <strong>Sisi Kiri</strong>, temanmu otomatis di <strong>Sisi Kanan</strong>.
          </p>

          {inviteUrl && (
            <div className="mt-4 flex flex-col items-center gap-3">
              <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
                <QRCodeSVG value={inviteUrl} size={136} fgColor="#1E1C1A" />
              </div>
              <div className="flex w-full max-w-md items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteUrl}
                  className="h-10 flex-1 rounded-xl border border-[#1E1C1A]/15 bg-[#F5F0E8] px-3 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyInvite()}
                  className="h-10 shrink-0 cursor-pointer rounded-xl bg-[#1E1C1A] px-4 text-xs font-semibold text-white hover:bg-[#35312D]"
                >
                  {copied ? 'Tersalin ✓' : 'Salin Link'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Jika lebih dari 2 orang */}
      {mySide === 'spectator' && (
        <div className="mx-auto mb-6 max-w-md rounded-2xl bg-[#B5432B]/10 p-4 text-center text-sm text-[#B5432B]">
          Room ini sudah penuh (2/2 orang).{' '}
          <button onClick={() => router.push('/')} className="font-semibold underline cursor-pointer">
            Buat room baru
          </button>
        </div>
      )}

      {/* Pengaturan Pose & Timer (Hanya Host yang bisa ubah) */}
      <div className="mx-auto mb-4 flex max-w-xl flex-wrap items-center justify-center gap-3 text-xs">
        <div className="flex items-center gap-1 rounded-full border border-[#1E1C1A]/15 bg-white/70 p-1">
          {([3, 4] as const).map((count) => (
            <button
              key={count}
              disabled={!isHost || isCapturing || mergedPhotos.length > 0}
              onClick={() => void handleChangePoseCount(count)}
              className={`cursor-pointer rounded-full px-3 py-1 font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                poseCount === count ? 'bg-[#1E1C1A] text-white' : 'text-[#6B635A]'
              }`}
            >
              {count} Pose
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-full border border-[#1E1C1A]/15 bg-white/70 p-1">
          {([3, 5] as const).map((sec) => (
            <button
              key={sec}
              disabled={!isHost || isCapturing}
              onClick={() => void handleChangeTimer(sec)}
              className={`cursor-pointer rounded-full px-3 py-1 font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                timerDuration === sec ? 'bg-[#1E1C1A] text-white' : 'text-[#6B635A]'
              }`}
            >
              Timer {sec}s
            </button>
          ))}
        </div>
      </div>

      {/* Preview Kamera (Rasio 2:3 — Setengah Frame Duo) */}
      <div className="mx-auto flex max-w-xl flex-col items-center">
        <div className="relative aspect-[2/3] w-full max-w-[300px] overflow-hidden rounded-[24px] border-4 border-[#1E1C1A] bg-black shadow-xl">
          {cameraError ? (
            <div className="flex h-full items-center justify-center p-6 text-center text-sm text-white">
              {cameraError}
            </div>
          ) : (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full -scale-x-100 object-cover transition-all duration-300"
              style={{ filter: selectedFilter.css }}
            />
          )}

          {/* Label Posisi Sisi Kiri / Kanan */}
          <div className="absolute left-3 top-3 rounded-full bg-black/65 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white">
            {mySide === 'left' ? 'Sisi Kiri (Host)' : mySide === 'right' ? 'Sisi Kanan (Teman)' : 'Penonton'}
          </div>

          <div className="absolute right-3 top-3 rounded-full bg-black/65 px-3 py-1 text-[11px] text-white">
            {isSessionComplete ? 'Selesai ✓' : `Pose ${mergedPhotos.length + 1}/${poseCount}`}
          </div>

          {countdown !== null && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/30">
              <span className="font-serif text-8xl font-bold text-white drop-shadow-lg animate-pulse">
                {countdown}
              </span>
            </div>
          )}

          {isFlashing && <div className="absolute inset-0 z-20 bg-white" />}
        </div>

        {/* Pilihan Filter Lokal (masing-masing orang bisa pilih filter sendiri!) */}
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.name}
              disabled={isCapturing}
              onClick={() => setSelectedFilter(f)}
              className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                selectedFilter.name === f.name
                  ? 'border-[#1E1C1A] bg-[#1E1C1A] text-white'
                  : 'border-[#1E1C1A]/15 bg-white/70 text-[#1E1C1A] hover:bg-white'
              }`}
            >
              {f.name}
            </button>
          ))}
        </div>

        {/* Tombol Kontrol Jepret */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {!isSessionComplete ? (
            isHost ? (
              <button
                onClick={() => void triggerShot(mergedPhotos.length)}
                disabled={!isRoomReady || isCapturing || !!cameraError}
                className="cursor-pointer rounded-full bg-[#B5432B] px-7 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-[#9C3823] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {!isRoomReady
                  ? 'Menunggu Teman Masuk…'
                  : isCapturing
                    ? `Bersiap Pose #${mergedPhotos.length + 1}…`
                    : `Ready! Jepret Bareng Pose #${mergedPhotos.length + 1}`}
              </button>
            ) : (
              <div className="rounded-full border border-[#1E1C1A]/15 bg-white/80 px-5 py-2.5 text-xs font-medium text-[#5E574E]">
                {isCapturing
                  ? `Bersiap Pose #${mergedPhotos.length + 1}…`
                  : 'Menunggu Host menekan tombol Ready…'}
              </div>
            )
          ) : (
            <button
              onClick={() => setMode('editor')}
              className="cursor-pointer rounded-full bg-[#1E1C1A] px-7 py-3 text-sm font-semibold text-[#F5F0E8] shadow-md transition hover:bg-[#35312D]"
            >
              Lanjut ke Editor Photostrip →
            </button>
          )}

          {isHost && mergedPhotos.length > 0 && (
            <button
              onClick={() => void handleReset()}
              disabled={isCapturing}
              className="cursor-pointer rounded-full border border-[#1E1C1A]/15 bg-white/80 px-5 py-3 text-xs font-semibold hover:bg-white disabled:opacity-50"
            >
              Ulang Sesi
            </button>
          )}
        </div>

        <p className="mt-3 text-xs text-[#6B635A]">{statusText}</p>

        {/* Hasil Gabungan Duo (Kiri + Kanan) */}
        {mergedPhotos.length > 0 && (
          <div className="mt-7 w-full max-w-2xl">
            <h3 className="mb-3 text-center text-xs font-semibold uppercase tracking-[0.2em] text-[#6B635A]">
              Hasil Gabungan Duo ({mergedPhotos.filter(Boolean).length}/{poseCount})
            </h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {mergedPhotos.map((photo, idx) => (
                <div
                  key={idx}
                  className="relative overflow-hidden rounded-xl border-2 border-[#1E1C1A] bg-black"
                >
                  <img src={photo} alt={`Pose Duo ${idx + 1}`} className="aspect-[4/3] w-full object-cover" />
                  {isHost && (
                    <button
                      disabled={isCapturing}
                      onClick={() => void triggerShot(idx)}
                      className="absolute bottom-2 right-2 cursor-pointer rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-black disabled:opacity-50"
                    >
                      Retake #{idx + 1}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

export default function DuoRoomPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#F5F0E8] text-sm text-[#6B635A]">
          Memuat Duo Room…
        </main>
      }
    >
      <DuoRoomContent />
    </Suspense>
  );
}