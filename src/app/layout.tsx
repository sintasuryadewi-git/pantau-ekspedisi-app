import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Pantau Ekspedisi — Live Sync & Converter',
  description: 'Konversi otomatis klaim ongkir kantor cabang langsung ke Google Sheet Konversi Pantau Ekspedisi tanpa duplikat.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className={inter.className}>{children}</body>
    </html>
  );
}
