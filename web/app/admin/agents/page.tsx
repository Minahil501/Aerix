import type { Metadata } from "next";

import { ComingNext } from "@/components/empty-state";

export const metadata: Metadata = { title: "Agent Activity" };

export default function Page() {
  return <ComingNext href="/admin/agents" now={[{ href: "/admin/system", label: "System Health" }, { href: "/alerts", label: "Alerts" }]} />;
}
