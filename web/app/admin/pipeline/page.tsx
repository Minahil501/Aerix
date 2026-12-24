import type { Metadata } from "next";

import { PipelineMonitor } from "@/components/pipeline/pipeline-monitor";
import { PageHeader } from "@/components/section";

export const metadata: Metadata = { title: "Pipeline Monitor" };

export default function PipelinePage() {
  return (
    <>
      <PageHeader
        title="Pipeline Monitor"
        description="Every stage of the hourly and daily pipelines, lit up live from the GitHub Actions API. Click a stage to see what it reads, writes and which run it belongs to."
      />
      <PipelineMonitor />
    </>
  );
}
