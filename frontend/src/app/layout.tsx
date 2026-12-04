import type { Metadata } from "next";
import { Press_Start_2P, Share_Tech_Mono } from "next/font/google";
import "./globals.css";

const pixel = Press_Start_2P({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-pixel",
});

const body = Share_Tech_Mono({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-body",
});

export const metadata: Metadata = {
  title: "Bosque del Velo — Lost Woods Path",
  description:
    "Pura Vida Arcade: camina cámaras del bosque, lee augurios, cuida el farol. Contrato Soroban en Stellar Testnet.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body className={`${pixel.variable} ${body.variable} antialiased`}>{children}</body>
    </html>
  );
}
