import type { Metadata, Viewport } from "next";
import "./globals.css";
import { MobileDocumentEffects } from "@/components/layout/MobileDocumentEffects";
import { getBasePath } from "@/lib/config";

const basePath = getBasePath();

export const metadata: Metadata = {
  title: "Find My Tracker",
  description: "Live map and location history for shared Find My contacts",
  manifest: `${basePath}/manifest.webmanifest`,
  icons: {
    icon: `${basePath}/icons/icon-192.png`,
    apple: `${basePath}/icons/icon-192.png`,
  },
  appleWebApp: {
    capable: true,
    title: "Find My Tracker",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f4f5" },
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="fmt-root">
      <body className="fmt-body antialiased">
        <MobileDocumentEffects />
        {children}
      </body>
    </html>
  );
}