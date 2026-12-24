import type { Metadata } from "next";

import { ComingNext } from "@/components/empty-state";

export const metadata: Metadata = { title: "Drift Monitoring" };

export default function Page() {
  return <ComingNext href="/drift" now={[{ href: "/system", label: "System Health" }]} />;
}
