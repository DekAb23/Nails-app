import type { Metadata, Viewport } from 'next';
import { Heebo } from 'next/font/google';

const heebo = Heebo({
  subsets: ['hebrew', 'latin'],
  variable: '--font-admin',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ניהול | Adar Cosmetics',
  robots: { index: false, follow: false },
  // Installing from the admin opens the admin (needed for push notifications on iPhone).
  manifest: '/admin.webmanifest',
  appleWebApp: { capable: true, title: 'Adar ניהול', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#F6F1EA',
  viewportFit: 'cover',
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${heebo.variable} ${heebo.className}`}>{children}</div>;
}
