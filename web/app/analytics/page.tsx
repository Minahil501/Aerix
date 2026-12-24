import type { Metadata } from "next";

import { ComingNext } from "@/components/empty-state";

export const metadata: Metadata = { title: "Historical Analytics" };

export default function Page() {
  return <ComingNext href="/analytics" now={[{ href: "/insights", label: "Model Insights" }]} />;
}
