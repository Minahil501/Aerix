import type { Metadata } from "next";

import { ComingNext } from "@/components/empty-state";

export const metadata: Metadata = { title: "Drift Monitoring" };

export default function Page() {
  return <ComingNext href="/admin/drift" now={[{ href: "/admin/system", label: "System Health" }]} />;
}
