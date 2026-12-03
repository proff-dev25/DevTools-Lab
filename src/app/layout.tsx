import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "DevTools Lab — Anik Paul · EnvLedger · PageProof · QueueLens · RaceBench",
  description:
    "Twelve independent, open-source developer tools with full CLI ⇄ UI parity — planted-bug fixtures, CI gates, and production-stress workflows.",
  keywords: [
    "DevTools Lab",
    "EnvLedger",
    "PageProof",
    "QueueLens",
    "RaceBench",
    "SocketProof",
    "open source",
    "TypeScript",
    "Node.js",
  ],
  authors: [{ name: "Anik Paul" }],
  icons: {
    icon: [{ url: "/logo.svg", type: "image/svg+xml" }],
    shortcut: "/logo.svg",
  },
  openGraph: {
    title: "DevTools Lab — Anik Paul",
    description: "Production-stress tools for engineers — CLI and UI in full parity",
    siteName: "DevTools Lab",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "DevTools Lab — Anik Paul",
    description: "Production-stress tools for engineers — CLI and UI in full parity",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
