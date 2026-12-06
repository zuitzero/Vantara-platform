import type { Metadata } from 'next';
import './globals.css';
import localFont from 'next/font/local';
const dmSans = localFont({ src: '../../public/fonts/dm-sans-latin.woff2', variable: '--font-dm-sans', weight: '100 1000', display: 'swap' });
const spaceGrotesk = localFont({ src: '../../public/fonts/space-grotesk-latin.woff2', variable: '--font-space-grotesk', weight: '300 700', display: 'swap' });
import { LanguageProvider } from './i18n';

export const metadata: Metadata = {
  title: 'Vantara Workspace',
  description: 'Hotel operating workspace by Vantara',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body className={`${dmSans.variable} ${spaceGrotesk.variable}`}><LanguageProvider>{children}</LanguageProvider></body>
    </html>
  );
}
