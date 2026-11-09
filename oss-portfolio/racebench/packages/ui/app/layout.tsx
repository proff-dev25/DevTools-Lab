import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'RaceBench — concurrency property testing',
  description:
    'Fire 50 parallel requests at your endpoint. Watch what survives. CLI ⇄ UI parity.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
