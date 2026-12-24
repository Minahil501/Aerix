import { getLatest } from "@/lib/api";
import { SOURCE_LABEL } from "@/lib/format";

import { FreshnessPill } from "./freshness";

/** Server part of the top bar status: the newest run, from the same cached call as Today. */
export async function DataStatus() {
  const res = await getLatest();
  if (!res.ok) {
    return (
      <span className="inline-flex h-8 items-center rounded-full border px-3 text-xs text-muted-foreground" title={res.error}>
        API waking up
      </span>
    );
  }
  const { meta, data } = res.data;
  return <FreshnessPill issuedAt={data.issued_at} runId={data.run_id} source={SOURCE_LABEL[meta.source] ?? meta.source} />;
}
