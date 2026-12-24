import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SIDEBAR_INIT_SCRIPT } from "@/lib/sidebar-script";

import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Aerix · Lahore weather intelligence", template: "%s · Aerix" },
  description:
    "24-hour forecasts of air quality, temperature, rain, humidity, UV and wind for Lahore, with hazard alerts, an AI-written weather report and live model monitoring.",
};

export const viewport: Viewport = { themeColor: "#0b1120", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-sidebar is set before paint by the script below, so React must not complain about it.
    <html lang="en" suppressHydrationWarning className={`dark ${geistSans.variable} ${geistMono.variable} antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SIDEBAR_INIT_SCRIPT }} />
      </head>
      <body>
        <DashboardShell>{children}</DashboardShell>
      </body>
    </html>
  );
}
