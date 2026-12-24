import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-4">
    <div className="w-full max-w-lg space-y-3 rounded-xl border bg-card p-6 text-center">
      <h1 className="text-lg font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">There is nothing at this address.</p>
      <Link href="/today" className="text-sm font-medium underline underline-offset-2">
        Back to today&apos;s forecast
      </Link>
    </div>
    </div>
  );
}
