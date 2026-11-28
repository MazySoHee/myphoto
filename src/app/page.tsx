'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const SERIF_STACK =
  '"Instrument Serif", "Playfair Display", "Cormorant Garamond", Georgia, "Times New Roman", serif';

// Membuat kode room 5 huruf/angka yang mudah dibaca (tanpa 0/O atau 1/I)
function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export default function HomePage() {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState('');
  const [creating, setCreating] = useState(false);

  const handleCreateRoom = () => {
    setCreating(true);
    const code = generateRoomCode();
    router.push(`/room/${code}`);
  };

  const handleJoinRoom = (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanCode) return;
    router.push(`/room/${cleanCode}`);
  };

  return (
    <main className="flex min-h-screen flex-col justify-between bg-[#F5F0E8] px-5 py-8 text-[#1E1C1A] antialiased sm:px-8">
      {/* Header */}
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <div className="text-[24px] font-bold tracking-tight">
          myphoto<span className="text-[#B5432B]">.</span>
        </div>
        <span className="rounded-full border border-[#1E1C1A]/15 bg-white/70 px-3.5 py-1 text-xs font-medium text-[#6B635A]">
          Tanpa Login • Gratis
        </span>
      </header>

      {/* Hero & Pilihan Mode */}
      <section className="mx-auto my-12 w-full max-w-5xl">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#B5432B]">
            Analog Web Photobooth
          </p>
          <h1 className="mt-3 text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
            Abadikan momen,{' '}
            <em className="font-normal italic" style={{ fontFamily: SERIF_STACK }}>
              sendiri atau bareng teman.
            </em>
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-[#6B635A] sm:text-base">
            Jepret photostrip bergaya studio analog langsung dari browser. Hias dengan stiker,
            frame kustom, lalu bagikan lewat QR Code yang aktif 24 jam.
          </p>
        </div>

        {/* 2 Kartu Mode Utama */}
        <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Mode 1: Foto Sendiri */}
          <div className="flex flex-col justify-between rounded-[28px] border border-[#1E1C1A]/10 bg-white/80 p-6 shadow-sm transition hover:border-[#1E1C1A]/25 sm:p-8">
            <div>
              <span className="inline-flex rounded-full bg-[#F1EBDF] px-3 py-1 text-xs font-semibold text-[#1E1C1A]">
                Mode 01 • Solo
              </span>
              <h2 className="mt-4 text-2xl font-semibold tracking-tight">Foto Sendiri</h2>
              <p className="mt-2 text-sm leading-relaxed text-[#6B635A]">
                Langsung masuk ke studio untuk jepret 3–4 pose dengan filter analog, kontrol
                tombol Ready di tiap pose, dan editor photostrip lengkap.
              </p>
            </div>

            <div className="mt-8">
              <Link
                href="/solo"
                className="inline-flex min-h-[50px] w-full items-center justify-center rounded-full bg-[#1E1C1A] px-6 text-sm font-semibold text-[#F5F0E8] transition hover:bg-[#35312D] active:scale-[0.99]"
              >
                Mulai Foto Sendiri →
              </Link>
            </div>
          </div>

          {/* Mode 2: Buat / Gabung Room Duo */}
          <div className="flex flex-col justify-between rounded-[28px] border border-[#1E1C1A]/10 bg-white/80 p-6 shadow-sm transition hover:border-[#1E1C1A]/25 sm:p-8">
            <div>
              <span className="inline-flex rounded-full bg-[#B5432B]/10 px-3 py-1 text-xs font-semibold text-[#B5432B]">
                Mode 02 • Duo Room (LDR)
              </span>
              <h2 className="mt-4 text-2xl font-semibold tracking-tight">Foto Bareng Teman</h2>
              <p className="mt-2 text-sm leading-relaxed text-[#6B635A]">
                Buat room dan undang 1 teman lewat link atau QR Code. Timer berjalan serentak,
                lalu hasil foto kalian otomatis digabung kiri-kanan dalam satu strip.
              </p>
            </div>

            <div className="mt-8 space-y-3">
              <button
                type="button"
                onClick={handleCreateRoom}
                disabled={creating}
                className="inline-flex min-h-[50px] w-full cursor-pointer items-center justify-center rounded-full bg-[#B5432B] px-6 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgba(181,67,43,0.8)] transition hover:bg-[#9C3823] active:scale-[0.99] disabled:opacity-60"
              >
                {creating ? 'Membuat Room…' : 'Buat Room Baru +'}
              </button>

              <form onSubmit={handleJoinRoom} className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  maxLength={8}
                  placeholder="Punya kode room? Misal: AB12C"
                  className="h-11 flex-1 rounded-full border border-[#1E1C1A]/15 bg-[#F5F0E8]/70 px-4 font-mono text-xs uppercase tracking-wider text-[#1E1C1A] outline-none transition placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-[#8A8176] focus:border-[#1E1C1A] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={!joinCode.trim()}
                  className="h-11 shrink-0 cursor-pointer rounded-full border border-[#1E1C1A]/15 bg-white px-5 text-xs font-semibold text-[#1E1C1A] transition hover:bg-[#F1EBDF] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Gabung
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 border-t border-[#1E1C1A]/10 pt-5 text-xs text-[#6B635A]">
        <span>myphoto. • Studio Edition</span>
        <span>Foto diproses lokal di browser · Share link aktif 24 jam</span>
      </footer>
    </main>
  );
}