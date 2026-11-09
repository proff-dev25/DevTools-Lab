import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'EnvLedger — env contract auditor',
  description:
    'The environment-variable contract auditor for TypeScript teams. CLI ⇄ UI parity: this dashboard renders engine report JSON.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
