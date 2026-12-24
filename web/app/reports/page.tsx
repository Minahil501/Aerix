import type { Metadata } from "next";

import { ComingNext } from "@/components/empty-state";

export const metadata: Metadata = { title: "AI Weather Reports" };

export default function Page() {
  return <ComingNext href="/reports" now={[{ href: "/today", label: "Today" }]} />;
}
