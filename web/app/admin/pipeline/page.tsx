import type { Metadata } from "next";

import { PipelineMonitor } from "@/components/pipeline/pipeline-monitor";
import { PageHeader } from "@/components/section";

export const metadata: Metadata = { title: "Pipeline Monitor" };

export default function PipelinePage() {
  return (
    <>
      <PageHeader
        title="Pipeline Monitor"
        description="Live from GitHub Actions. Click a stage for details."
      />
      <PipelineMonitor />
    </>
  );
}
