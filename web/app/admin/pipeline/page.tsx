import type { Metadata } from "next";

import { ComingNext } from "@/components/empty-state";

export const metadata: Metadata = { title: "Pipeline Monitor" };

export default function Page() {
  return <ComingNext href="/admin/pipeline" now={[{ href: "/admin/system", label: "System Health" }]} />;
}
