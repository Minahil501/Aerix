import type { Metadata } from "next";

import { ComingNext } from "@/components/empty-state";

export const metadata: Metadata = { title: "Agent Activity" };

export default function Page() {
  return <ComingNext href="/agents" now={[{ href: "/alerts", label: "Alerts" }, { href: "/system", label: "System Health" }]} />;
}
