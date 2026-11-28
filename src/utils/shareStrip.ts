import { supabase } from '@/lib/supabase';

export async function uploadAndShareStrip(
  canvas: HTMLCanvasElement,
  caption: string,
): Promise<{ id: string; shareUrl: string }> {
  // 1. Ubah canvas menjadi Blob PNG
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png'),
  );
  if (!blob) throw new Error('Gagal memproses gambar photostrip.');

  // 2. Upload ke Supabase Storage (bucket: photostrips)
  const fileName = `strip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
  const { error: uploadError } = await supabase.storage
    .from('photostrips')
    .upload(fileName, blob, {
      contentType: 'image/png',
      upsert: false,
    });

  if (uploadError) throw new Error(`Gagal upload: ${uploadError.message}`);

  // 3. Ambil URL publik gambar tersebut
  const { data: publicUrlData } = supabase.storage
    .from('photostrips')
    .getPublicUrl(fileName);

  // 4. Catat ke tabel shared_strips (expires_at otomatis +24 jam dari SQL)
  const { data: row, error: dbError } = await supabase
    .from('shared_strips')
    .insert({
      image_url: publicUrlData.publicUrl,
      caption: caption.trim() || null,
    })
    .select('id')
    .single();

  if (dbError || !row) throw new Error(`Gagal menyimpan link: ${dbError?.message}`);

  const shareUrl = `${window.location.origin}/share/${row.id}`;
  return { id: row.id, shareUrl };
}