function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat potongan foto.'));
    img.src = src;
  });
}

/**
 * Menggabungkan foto kiri (400x600) dan kanan (400x600)
 * menjadi 1 frame standar 800x600 (rasio 4:3) agar langsung cocok dengan PhotostripEditor.
 */
export async function mergeDuoPhotos(leftSrc: string, rightSrc: string): Promise<string> {
  const [leftImg, rightImg] = await Promise.all([loadImage(leftSrc), loadImage(rightSrc)]);

  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak didukung.');

  // Gambar sisi kiri & sisi kanan
  ctx.drawImage(leftImg, 0, 0, 400, 600);
  ctx.drawImage(rightImg, 400, 0, 400, 600);

  // Garis pemisah tipis estetik di tengah
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(399, 0, 2, 600);

  return canvas.toDataURL('image/jpeg', 0.9);
}