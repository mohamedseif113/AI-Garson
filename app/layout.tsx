import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const playfair = localFont({
  src: [
    { path: "./fonts/playfair-latin.woff2", weight: "600 700", style: "normal" },
    { path: "./fonts/playfair-latin-ext.woff2", weight: "600 700", style: "normal" },
  ],
  variable: "--font-playfair",
  display: "swap",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "Konuma Gel Cafe",
  description: "Konuma Gel Cafe & Brunch, Nalbantoğlu Çarşısı, Bursa.",
  applicationName: "Konuma Gel Cafe",
  other: { google: "notranslate" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#05070d",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr" translate="no" suppressHydrationWarning>
      <body translate="no" className={`${playfair.variable} antialiased`} suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
