import type { Metadata, Viewport } from "next";
import { Geist_Mono, Heebo, Playfair_Display } from "next/font/google";
import "./globals.css";
import ColorSchemeMeta from "./components/ColorSchemeMeta";

const heebo = Heebo({
  variable: "--font-heebo",
  subsets: ["hebrew", "latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const playfairDisplay = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const SITE_URL = "https://nails-app-omega.vercel.app";
const DESCRIPTION = "קביעת תורים אונליין לאדר אברג'ל מנצור · ציפורניים, פדיקור וגבות · אור עקיבא";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Adar Cosmetics | בוטיק יופי וטיפוח",
  description: DESCRIPTION,
  applicationName: "Adar Cosmetics",
  appleWebApp: {
    capable: true,
    title: "Adar",
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
  other: {
    "color-scheme": "light only",
  },
  openGraph: {
    title: "Adar Cosmetics",
    description: DESCRIPTION,
    url: SITE_URL,
    siteName: "Adar Cosmetics",
    locale: "he_IL",
    type: "website",
    images: [{ url: "/opengraph-image.jpg", width: 1200, height: 630, alt: "Adar Cosmetics" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#FBF8F4",
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="he" dir="rtl" style={{ colorScheme: 'light only' }}>
      <body className={`${heebo.variable} ${geistMono.variable} ${playfairDisplay.variable} antialiased`}>
        <ColorSchemeMeta />
        {children}
      </body>
    </html>
  );
}