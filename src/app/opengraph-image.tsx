import { ImageResponse } from "next/og";

export const alt = "myphoto. — Analog Web Photobooth";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#F5F0E8",
          color: "#1E1C1A",
          fontFamily: "sans-serif",
          border: "24px solid #1E1C1A",
        }}
      >
        <div
          style={{
            fontSize: 28,
            letterSpacing: "0.25em",
            textTransform: "uppercase",
            color: "#B5432B",
            fontWeight: 700,
            marginBottom: 16,
          }}
        >
          ANALOG WEB PHOTOBOOTH
        </div>
        <div style={{ fontSize: 120, fontWeight: 800, display: "flex" }}>
          myphoto<span style={{ color: "#B5432B" }}>.</span>
        </div>
        <div style={{ fontSize: 32, color: "#6B635A", marginTop: 20 }}>
          Foto sendiri atau bareng teman · Tanpa login
        </div>
      </div>
    ),
    { ...size }
  );
}