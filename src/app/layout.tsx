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
  description: "Four independent, open-source developer tools with full CLI ⇄ UI parity — env-drift auditing, pagination correctness proving, queue topology auditing, and concurrency property testing.",
  keywords: ["DevTools", "EnvLedger", "PageProof", "QueueLens", "RaceBench", "open source", "TypeScript", "Node.js"],
  authors: [{ name: "Anik Paul" }],
  icons: {
    icon: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg",
  },
  openGraph: {
    title: "DevTools Lab — Anik Paul",
    description: "Production-stress tools for engineers — CLI and UI in full parity",
    url: "https://chat.z.ai",
    siteName: "Z.ai",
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
