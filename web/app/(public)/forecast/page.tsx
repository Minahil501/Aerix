import { BrainCircuit, CloudDownload, LineChart } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { ForecastCards } from "@/components/forecast-cards";
import { ForecastKpis } from "@/components/forecast-kpis";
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
        agent="forecast"
        title="24-hour forecast"
        tagline="The next 24 hours in Lahore, hour by hour."
        steps={[
          { icon: CloudDownload, label: "Reads fresh data", caption: "Every hour" },
          { icon: BrainCircuit, label: "Predicts 24 hours", caption: "Models trained on 2 years" },
          { icon: LineChart, label: "Shows you", caption: "With a likely range" },
        ]}
        updatedAt={snap.issued_at}
      />
      <div className="space-y-12">
        <ForecastKpis snap={snap} />
        <Section title="Hour by hour" description="Scroll sideways for all 24 hours.">
          <HourlyStrip snap={snap} />
        </Section>
        <Section title="The next 24 hours in charts" description="Line = forecast · shaded band = likely range.">
          <ForecastCards snap={snap} />
        </Section>
        <SourceNote meta={meta} />
      </div>
    </>
  );
}
