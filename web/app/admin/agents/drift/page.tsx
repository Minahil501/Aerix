import type { Metadata } from "next";
import { Suspense } from "react";

import { AgentHeader, AgentTimeline } from "@/components/agents/agent-parts";
import { DriftAgentKpis } from "@/components/agents/agent-kpis";
import { DriftScores } from "@/components/agents/drift-sections";
import { BlockSkeleton } from "@/components/skeletons";
import { agentById } from "@/lib/agents";

export const metadata: Metadata = { title: "Drift Agent" };

export default function DriftAgentPage() {
  return (
    <>
      <AgentHeader agent={agentById("drift")} kpis={<DriftAgentKpis />} />
      <div className="space-y-12">
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <DriftScores />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-80" />}>
          <AgentTimeline id="drift" limit={12} />
        </Suspense>
      </div>
    </>
  );
}
