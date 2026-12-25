import type { Metadata } from "next";

import { PageHeader } from "@/components/section";
import { WorkflowDiagram } from "@/components/workflow/workflow-diagram";

export const metadata: Metadata = { title: "Workflow" };

export default function WorkflowPage() {
  return (
    <>
      <PageHeader title="Workflow" description="The whole system in one picture. Links light up while that part runs. Tap a box for details." />
      <WorkflowDiagram />
    </>
  );
}
