import type { Metadata } from "next";

import { ComingNext } from "@/components/empty-state";

export const metadata: Metadata = { title: "Forecast" };

export default function Page() {
  return <ComingNext href="/forecast" now={[{ href: "/today", label: "Today" }]} />;
}
