import { TrendingUp } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { ForecastCards } from "@/components/forecast-cards";
import { AgentIntro } from "@/components/public/agent-intro";
import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton, CardsSkeleton } from "@/components/skeletons";
import { HourlyStrip } from "@/components/today/hourly-strip";
import { getLatest } from "@/lib/api";

export const metadata: Metadata = { title: "24-Hour Forecast" };

export default function ForecastPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <BlockSkeleton height="h-72" />
          <CardsSkeleton />
        </div>
      }
    >
      <Forecast />
    </Suspense>
  );
}

async function Forecast() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the forecast" error={res.error} />;
  const { meta, data: snap } = res.data;
  return (
    <>
      <AgentIntro
        icon={TrendingUp}
        name="Forecast Agent"
        title="24-hour forecast"
        tagline="Predicts air quality, temperature, rain, humidity, UV and wind for every hour of the next day in Lahore."
        forYou={[
          "Shows what the next 24 hours will be like, hour by hour, so you can plan ahead.",
          "Tells you how sure it is: the shaded band is where the value should land 8 times out of 10.",
          "Uses the model that proved most accurate on past Lahore data for each measurement.",
        ]}
        steps={[
          ["Reads the latest weather and air data", "From OpenWeather, AQICN and Open-Meteo, every hour."],
          ["Runs trained forecasting models", "Machine-learning models trained on two years of Lahore data. No AI writer here."],
          ["Publishes the forecast", "With a likely range for each hour; the Alert and Report agents then use it."],
        ]}
        updatedAt={snap.issued_at}
      />
      <div className="space-y-12">
        <Section title="Hour by hour" description="Temperature, air quality and rain chance for each of the next 24 hours (PKT). Scroll sideways for more.">
          <HourlyStrip snap={snap} />
        </Section>
        <Section title="Charts with likely ranges" description="The line is the forecast; the shaded band is the likely range (P10 to P90).">
          <ForecastCards snap={snap} />
        </Section>
        <SourceNote meta={meta} />
      </div>
    </>
  );
}
