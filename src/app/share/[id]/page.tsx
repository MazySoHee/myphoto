import { Suspense } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import { supabase } from '@/lib/supabase';

interface SharePageProps {
  params: Promise<{ id: string }>;
}

async function ShareContent({ params }: SharePageProps) {
  await connection(); // Menandai halaman ini dirender secara dinamis saat dibuka
  const { id } = await params;

  const { data: strip, error } = await supabase
    .from('shared_strips')
    .select('id, image_url, caption, created_at, expires_at')
    .eq('id', id)
    .single();

  const now = new Date();
  const isExpired = !strip || error || new Date(strip.expires_at) < now;

  if (isExpired) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#F5F0E8] px-6 text-center text-[#1E1C1A]">
        <div className="max-w-md rounded-[32px] border border-[#1E1C1A]/10 bg-white/80 p-8 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#B5432B]">
            Link Kedaluwarsa
          </p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">
            Photostrip ini sudah tidak tersedia.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#6B635A]">
            Demi privasi, setiap link di myphoto. hanya aktif selama 24 jam setelah dibuat.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex min-h-[48px] items-center justify-center rounded-full bg-[#1E1C1A] px-6 text-sm font-semibold text-[#F5F0E8] transition hover:bg-[#35312D]"
          >
            Buat Photostrip Baru
          </Link>
        </div>
      </main>
    );
  }

  const msLeft = new Date(strip.expires_at).getTime() - now.getTime();
  const hoursLeft = Math.max(1, Math.ceil(msLeft / (1000 * 60 * 60)));

  return (
    <main className="flex min-h-screen flex-col items-center bg-[#F5F0E8] px-5 py-10 text-[#1E1C1A]">
      <header className="mb-8 text-center">
        <Link href="/" className="text-[24px] font-bold tracking-tight">
          myphoto<span className="text-[#B5432B]">.</span>
        </Link>
        <p className="mt-1 text-xs font-medium uppercase tracking-[0.18em] text-[#6B635A]">
          Aktif sekitar {hoursLeft} jam lagi
        </p>
      </header>

      <div className="flex w-full max-w-md flex-col items-center rounded-[32px] border border-[#1E1C1A]/10 bg-[#EAE3D7] p-6 shadow-sm">
        <img
          src={strip.image_url}
          alt={strip.caption || 'Hasil Photostrip myphoto'}
          className="h-auto w-full max-w-[320px] rounded-[4px] shadow-[0_24px_50px_-18px_rgba(30,28,26,0.55)]"
        />

        {strip.caption && (
          <p className="mt-5 text-center font-serif text-lg italic text-[#1E1C1A]">
            &ldquo;{strip.caption}&rdquo;
          </p>
        )}

        <div className="mt-6 flex w-full flex-col gap-2.5">
          <a
            href={strip.image_url}
            download={`myphoto-${strip.id.slice(0, 6)}.png`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[48px] w-full items-center justify-center rounded-full bg-[#B5432B] px-6 text-sm font-semibold text-white transition hover:bg-[#9C3823]"
          >
            Simpan Photostrip (PNG)
          </a>
          <Link
            href="/"
            className="inline-flex min-h-[48px] w-full items-center justify-center rounded-full border border-[#1E1C1A]/15 bg-white/70 px-6 text-sm font-semibold text-[#1E1C1A] transition hover:bg-white"
          >
            Coba Foto di myphoto.
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function SharePage({ params }: SharePageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#F5F0E8] text-sm text-[#6B635A]">
          Memuat photostrip…
        </main>
      }
    >
      <ShareContent params={params} />
    </Suspense>
  );
}