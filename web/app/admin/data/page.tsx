import type { Metadata } from "next";

import { ComingNext } from "@/components/empty-state";

export const metadata: Metadata = { title: "Data & Feature Store" };

export default function Page() {
  return <ComingNext href="/admin/data" now={[{ href: "/about", label: "About Aerix" }]} />;
}
