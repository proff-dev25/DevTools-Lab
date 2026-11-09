import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PageProof — pagination correctness prover',
  description:
    'Prove your API pagination is correct — completeness, mutation stability, cursor soundness, tie-breaks and boundary probes. CLI ⇄ UI parity.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
