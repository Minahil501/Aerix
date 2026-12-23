import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { SiteHeader } from "@/components/site-header";
import { ThemeProvider } from "@/components/theme-provider";
import { PUBLIC_API_URL } from "@/lib/api";

import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "AgentWeather · Lahore 24h forecast", template: "%s · AgentWeather" },
  description:
    "24-hour forecasts of air quality, temperature, rain, humidity, UV and wind for Lahore, with hazard alerts, an AI-written weather report and live model monitoring.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0b" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <ThemeProvider>
          <SiteHeader />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>
          <footer className="border-t">
            <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-1 px-4 py-4 text-xs text-muted-foreground">
              <span>AgentWeather · 10Pearls SHINE internship project</span>
              <span>Data: OpenWeather, AQICN, Open-Meteo · times in PKT (UTC+5)</span>
              <a className="underline-offset-2 hover:underline" href={`${PUBLIC_API_URL}/docs`}>
                API docs
              </a>
              <a className="underline-offset-2 hover:underline" href="https://github.com/Minahil501/Aerix">
                Source code
              </a>
            </div>
          </footer>
        </ThemeProvider>
      </body>
    </html>
  );
}
