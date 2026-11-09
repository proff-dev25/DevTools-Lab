import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'QueueLens — queue topology auditor',
  description:
    'X-ray for your BullMQ & RabbitMQ topology. Find the black holes before production does. CLI ⇄ UI parity.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
