import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ClipForge AI — AI Clipping & Smart Framing Studio",
  description: "Your Long Videos. Our AI. Endless Shorts.",
  icons: { icon: "/favicon.ico" },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-[#11120e] text-[#141611] antialiased">
        {children}
      </body>
    </html>
  );
}
