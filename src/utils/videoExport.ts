// Helper untuk memuat gambar
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

interface VideoExportOptions {
  photos: string[];
  caption?: string;
  bgColor?: string;
  textColor?: string;
  loops?: number; // Berapa kali putaran semua pose
  frameDurationMs?: number; // Durasi tiap pose dalam milidetik
}

export async function exportPhotoboothVideo({
  photos,
  caption = "myphoto.",
  bgColor = "#F9F7F3",
  textColor = "#18181B",
  loops = 2,
  frameDurationMs = 550,
}: VideoExportOptions): Promise<void> {
  if (photos.length === 0) return;

  // 1. Muat semua foto terlebih dahulu
  const loadedImages = await Promise.all(photos.map((src) => loadImage(src)));

  // 2. Siapkan kanvas rasio 4:5 (estetik & ideal untuk IG/TikTok)
  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 900;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak didukung");

  // 3. Tentukan format video terbaik yang didukung browser (MP4 di Safari/Chrome baru, WebM sebagai cadangan)
  const mimeType = MediaRecorder.isTypeSupported("video/mp4;codecs=avc1")
    ? "video/mp4;codecs=avc1"
    : MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
    ? "video/webm;codecs=vp9"
    : "video/webm";

  const fileExtension = mimeType.includes("mp4") ? "mp4" : "webm";

  // 4. Mulai merekam stream dari Canvas (30 FPS)
  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_000_000 });
  const chunks: BlobPart[] = [];

  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  // Bungkus proses selesai rekaman dalam Promise agar bisa di-await
  const recordingDone = new Promise<void>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.download = `myphoto-motion-${Date.now()}.${fileExtension}`;
      link.href = url;
      link.click();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    };
  });

  recorder.start();

  // 5. Gambar pose satu per satu secara bergantian (efek stop-motion Polaroid)
  const PADDING = 48;
  const PHOTO_W = canvas.width - PADDING * 2; // 624px
  const PHOTO_H = Math.round((PHOTO_W * 3) / 4); // 468px

  const drawFrame = (img: HTMLImageElement, index: number) => {
    // Background Polaroid
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Foto utama di tengah atas
    const photoY = 120;
    ctx.drawImage(img, PADDING, photoY, PHOTO_W, PHOTO_H);

    // Indikator nomor pose (01 / 04)
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    ctx.font = "600 18px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`0${index + 1} / 0${loadedImages.length}`, PADDING + 18, photoY + 34);

    // Caption & Brand di bawah
    ctx.fillStyle = textColor;
    ctx.textAlign = "center";
    if (caption.trim()) {
      ctx.font = "italic 34px Georgia, serif";
      ctx.fillText(caption.trim(), canvas.width / 2, photoY + PHOTO_H + 95);
    }

    ctx.globalAlpha = 0.6;
    ctx.font = "700 16px system-ui, sans-serif";
    ctx.fillText("myphoto. • MOTION EDITION", canvas.width / 2, canvas.height - 60);
    ctx.globalAlpha = 1;
  };

  for (let loop = 0; loop < loops; loop++) {
    for (let i = 0; i < loadedImages.length; i++) {
      drawFrame(loadedImages[i], i);
      await new Promise((r) => setTimeout(r, frameDurationMs));
    }
  }

  // 6. Hentikan rekaman & tunggu file ter-download
  recorder.stop();
  await recordingDone;
}