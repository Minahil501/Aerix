import { Activity, BellRing, Bot, BrainCircuit, Database, FileText, Gauge, Server } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader, Section } from "@/components/section";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PUBLIC_API_URL } from "@/lib/api";

export const metadata: Metadata = { title: "About" };

const STEPS = [
  {
    icon: Database,
    title: "1. Collect (every hour)",
    text: "GitHub Actions fetches weather and air pollution from OpenWeather, live AQI from AQICN and gap-filling history from Open-Meteo. The sources are merged into one record per hour, gaps are filled and flagged, and features (lags, rolling means, time of day) go to the Hopsworks Feature Store.",
  },
  {
    icon: BrainCircuit,
    title: "2. Train (daily, or on drift)",
    text: "Ridge, random forest, LightGBM, SARIMAX and an LSTM compete against a naive “same as 24 hours ago” baseline. The best model per metric is registered with its validation scores, P10–P90 interval models and SHAP explanations; a new version is promoted only if it is better.",
  },
  {
    icon: Gauge,
    title: "3. Forecast Agent",
    text: "Loads the latest features and the production model for each metric, predicts the next 24 hours with a likely range, and writes every value to the forecast ledger.",
  },
  {
    icon: BellRing,
    title: "4. Alert Agent",
    text: "Fixed rules in code (US EPA, WHO, NOAA thresholds) decide whether a hazard is coming. The AI only words the warning for the public, sensitive groups and outdoor workers.",
  },
  {
    icon: FileText,
    title: "5. Report Agent",
    text: "Writes a short news-style report when a new alert appears and every morning at 06:00 PKT. A grounding check rejects any text whose numbers don't match the forecast.",
  },
  {
    icon: Activity,
    title: "6. Drift Agent",
    text: "Checks whether inputs have shifted (PSI > 0.2) or live errors have grown (MAE ratio > 1.5). On drift it logs the event, opens a GitHub issue and starts retraining, at most once per 24 hours.",
  },
];

const SOURCES = [
  ["OpenWeather", "Current weather, air pollutants (PM2.5, PM10, NO₂, O₃), converted to the US EPA AQI"],
  ["AQICN (WAQI)", "Live AQI from Lahore monitoring stations; preferred for AQI when available"],
  ["Open-Meteo", "Two years of hourly weather and air-quality history for training, plus the wind-gust forecast"],
] as const;

const STACK = [
  ["Feature store & model registry", "Hopsworks (free tier)"],
  ["Models", "scikit-learn, LightGBM, statsmodels, PyTorch; SHAP for explanations"],
  ["Agents", "LangGraph with Groq (openai/gpt-oss-120b, then gpt-oss-20b, then templates)"],
  ["Automation", "GitHub Actions, started hourly by cron-job.org"],
  ["API", "FastAPI on Render (free), with a 10-minute cache and an hourly snapshot fallback"],
  ["Dashboard", "Next.js, Tailwind CSS, shadcn/ui and Recharts on Vercel"],
] as const;

export default function AboutPage() {
  return (
    <>
      <PageHeader
        title="How AgentWeather works"
        description="A fully automated forecasting system for Lahore that runs on free tiers. Four agents forecast, warn, report and watch themselves; every decision they make is logged."
      />
      <div className="space-y-10">
        <Section title="Every hour, end to end">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, text }) => (
              <Card key={title}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Icon className="size-4 text-series-1" aria-hidden /> {title}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </Section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Server className="size-4 text-muted-foreground" aria-hidden /> Data sources
              </CardTitle>
              <CardDescription>All timestamps are stored in UTC and shown here in PKT (UTC+5).</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-sm">
                {SOURCES.map(([name, what]) => (
                  <div key={name}>
                    <dt className="font-medium">{name}</dt>
                    <dd className="text-muted-foreground">{what}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bot className="size-4 text-muted-foreground" aria-hidden /> Built with
              </CardTitle>
              <CardDescription>Free tools and free tiers only.</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-sm">
                {STACK.map(([name, what]) => (
                  <div key={name}>
                    <dt className="font-medium">{name}</dt>
                    <dd className="text-muted-foreground">{what}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </div>

        <Section title="Open data">
          <p className="text-sm text-muted-foreground">
            Every number on this site comes from the public API:{" "}
            <a className="font-medium text-foreground underline underline-offset-2" href={`${PUBLIC_API_URL}/docs`}>
              interactive API docs
            </a>
            . The code, the analysis notebook and the project report are on{" "}
            <a className="font-medium text-foreground underline underline-offset-2" href="https://github.com/Minahil501/Aerix">
              GitHub
            </a>
            . This is a student project: for official warnings, follow the Pakistan Meteorological Department and the Punjab EPA.
          </p>
        </Section>
      </div>
    </>
  );
}
