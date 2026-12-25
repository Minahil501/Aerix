"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import type { Area } from "@/lib/nav";

import { LogoMark, Wordmark } from "./logo";
import { SidebarNav } from "./sidebar";

/** Slide-out navigation below md. */
export function MobileNav({ area }: { area: Area }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        className="grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground md:hidden"
        aria-label="Open navigation"
      >
        <Menu className="size-5" aria-hidden />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-sidebar-border bg-sidebar shadow-2xl transition-transform duration-200 ease-out data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full">
          <div className="flex h-16 shrink-0 items-center gap-3 px-4">
            <LogoMark />
            <Wordmark console={area === "admin"} />
            <Dialog.Title className="sr-only">Navigation</Dialog.Title>
            <Dialog.Close
              className="ml-auto grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-elevated hover:text-foreground"
              aria-label="Close navigation"
            >
              <X className="size-5" aria-hidden />
            </Dialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-3">
            <SidebarNav area={area} forceFull onNavigate={() => setOpen(false)} />
          </div>
          {area === "admin" ? (
            <div className="border-t border-sidebar-border p-3">
              <Link href="/today" onClick={() => setOpen(false)} className="flex h-9 items-center rounded-lg px-2.5 text-sm text-muted-foreground hover:bg-elevated hover:text-foreground">
                ← Back to public site
              </Link>
            </div>
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
