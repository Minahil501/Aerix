import { Hammer } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/section";
import { NAV_ITEMS } from "@/lib/nav";

/** Placeholder for a page that is being rebuilt; points to where its content lives today. */
export function ComingNext({ href, now }: { href: string; now: { href: string; label: string }[] }) {
  const item = NAV_ITEMS.find((i) => i.href === href);
  return (
    <div>
      <PageHeader title={item?.label ?? "Coming next"} description={item?.description ?? ""} />
      <div className="flex items-start gap-4 rounded-xl border border-dashed bg-card/60 p-6">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-elevated text-brand">
          <Hammer className="size-5" aria-hidden />
        </span>
        <div className="space-y-2 text-sm">
          <p className="font-medium">This page is being built in the next step of the dashboard revamp.</p>
          <p className="text-muted-foreground">
            Until then, its data is on{" "}
            {now.map((n, i) => (
              <span key={n.href}>
                {i > 0 ? (i === now.length - 1 ? " and " : ", ") : null}
                <Link href={n.href} className="text-brand underline-offset-2 hover:underline">
                  {n.label}
                </Link>
              </span>
            ))}
            .
          </p>
        </div>
      </div>
    </div>
  );
}
