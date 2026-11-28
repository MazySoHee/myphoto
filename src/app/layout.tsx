import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://myphoto-navy.vercel.app"),
  title: "myphoto. — Analog Web Photobooth",
  description:
    "Photobooth web bergaya studio analog modern. Foto sendiri atau bareng teman di Duo Room, hias dengan stiker & frame kustom, lalu bagikan via QR Code.",
  openGraph: {
    title: "myphoto. — Analog Web Photobooth",
    description:
      "Jepret photostrip estetik langsung dari browser — sendiri atau bareng teman, tanpa login.",
    url: "https://myphoto-navy.vercel.app",
    siteName: "myphoto.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "myphoto. — Analog Web Photobooth",
    description: "Jepret photostrip estetik langsung dari browser, tanpa login.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="antialiased">{children}</body>
    </html>
  );
}