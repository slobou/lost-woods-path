import type { Metadata } from "next";
import { Press_Start_2P, VT323 } from "next/font/google";
import "./globals.css";

const pixel = Press_Start_2P({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-pixel",
});

const body = VT323({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-body",
});

export const metadata: Metadata = {
  title: "Lost Woods Dash · Pura Vida Arcade",
  description:
    "Corré por el Lost Woods en 8-bit: juntá shards, esquivá trampas, enviá la carrera on-chain. Stellar Testnet.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body className={`${pixel.variable} ${body.variable} antialiased`}>{children}</body>
    </html>
  );
}
