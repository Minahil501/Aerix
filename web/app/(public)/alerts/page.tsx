import { Bot, HardHat, HeartPulse, Users } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { ApiError, PageHeader, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { StatusPill, severityKind } from "@/components/status";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getAlertHistory, getLatest } from "@/lib/api";
import { AUDIENCE_LABEL, fmtDayHour, fmtHour, fmtNumber, hazardName } from "@/lib/format";
import type { Alert, Audience } from "@/lib/types";

export const metadata: Metadata = { title: "Agent activity" };

const AUDIENCES: { id: Audience; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "public", icon: Users },
  { id: "sensitive_groups", icon: HeartPulse },
  { id: "outdoor_workers", icon: HardHat },
];

const STATUS_TEXT: Record<Alert["status"], string> = {
  new: "New",
  escalated: "Escalated",
  reminder: "Reminder",
  ongoing: "Ongoing",
};

const wordingText = (src: string | null) =>
  !src ? "not yet worded" : src === "template" ? "template (AI unavailable)" : `AI (${src})`;

export default function AlertsPage() {
  return (
    <>
      <PageHeader
        title="Agent activity"
        description="Fixed rules in code decide when a hazard is coming. The Alert Agent's AI writer only words the warning, once for each group of people. New and escalated alerts are published straight away; ongoing ones are repeated every 6 hours."
      />
      <div className="space-y-10">
        <Suspense fallback={<BlockSkeleton height="h-72" />}>
          <ActiveAlerts />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <AlertHistory />
        </Suspense>
        <Rules />
      </div>
    </>
  );
}

async function ActiveAlerts() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the active alerts" error={res.error} />;
  const alerts = [...res.data.data.alerts].sort((a, b) => b.severity - a.severity);
  return (
    <Section title="Active alerts" description="Hazards expected in the next 24 hours, from the latest hourly run.">
      {alerts.length === 0 ? (
        <Card>
          <CardContent>
            <StatusPill kind="good">No hazards expected in the next 24 hours.</StatusPill>
          </CardContent>
        </Card>
      ) : (
        <Tabs defaultValue="public">
          <TabsList className="h-auto flex-wrap">
            {AUDIENCES.map(({ id, icon: Icon }) => (
              <TabsTrigger key={id} value={id}>
                <Icon aria-hidden /> {AUDIENCE_LABEL[id]}
              </TabsTrigger>
            ))}
          </TabsList>
          {AUDIENCES.map(({ id }) => (
            <TabsContent key={id} value={id} className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-2">
              {alerts.map((a) => (
                <AlertCard key={`${a.hazard}-${a.level}`} alert={a} audience={id} />
              ))}
            </TabsContent>
          ))}
        </Tabs>
      )}
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}

function AlertCard({ alert: a, audience }: { alert: Alert; audience: Audience }) {
  return (
    <Card className="border-l-4" style={{ borderLeftColor: `var(--status-${severityKind(a.severity)})` }}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <StatusPill kind={severityKind(a.severity)} className="text-base">
            {hazardName(a.hazard)}: {a.label}
          </StatusPill>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{STATUS_TEXT[a.status]}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="leading-relaxed">{a.messages?.[audience] ?? "Wording will be added at the next publication."}</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Peak</dt>
            <dd className="tabular font-medium">
              {fmtNumber(a.peak_value, a.unit === "US AQI" ? 0 : 1)} {a.unit}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Peak time</dt>
            <dd className="font-medium">{fmtDayHour(a.peak_time)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Window</dt>
            <dd className="font-medium">
              {fmtHour(a.start_time)}–{fmtHour(a.end_time)}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Rule</dt>
            <dd className="tabular font-medium">
              {a.comparison === ">=" ? "≥" : "≤"} {fmtNumber(a.threshold, 0)} {a.unit}
            </dd>
          </div>
        </dl>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Bot className="size-3.5" aria-hidden /> Wording: {wordingText(a.wording_source)}
          {a.first_issued_at ? ` · first issued ${fmtDayHour(a.first_issued_at)}` : null}
        </p>
      </CardContent>
    </Card>
  );
}

async function AlertHistory() {
  const res = await getAlertHistory(7);
  if (!res.ok) return <ApiError what="the alert history" error={res.error} />;
  const items = res.data.alerts;
  const published = items.filter((i) => i.alert.published).length;
  return (
    <Section
      title="Alert history (last 7 days)"
      description={`${items.length} alert records from the hourly runs, ${published} of them published to the public.`}
    >
      <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Issued (PKT)</TableHead>
              <TableHead>Hazard</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Peak</TableHead>
              <TableHead>Peak time</TableHead>
              <TableHead>Wording</TableHead>
              <TableHead>Published</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-muted-foreground">
                  No alerts in the last 7 days.
                </TableCell>
              </TableRow>
            ) : (
              items.map(({ run_id, issued_at, alert: a }) => (
                <TableRow key={`${run_id}-${a.hazard}-${a.level}`}>
                  <TableCell className="whitespace-nowrap">{fmtDayHour(issued_at)}</TableCell>
                  <TableCell>
                    <StatusPill kind={severityKind(a.severity)}>
                      {hazardName(a.hazard)}: {a.label}
                    </StatusPill>
                  </TableCell>
                  <TableCell>{STATUS_TEXT[a.status]}</TableCell>
                  <TableCell className="tabular text-right">
                    {fmtNumber(a.peak_value, a.unit === "US AQI" ? 0 : 1)} {a.unit}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{fmtDayHour(a.peak_time)}</TableCell>
                  <TableCell className="text-muted-foreground">{wordingText(a.wording_source)}</TableCell>
                  <TableCell>{a.published ? "Yes" : "No (repeat)"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}

const RULES: [string, string, string][] = [
  ["Air quality (AQI)", "≥ 101", "≥ 151 unhealthy · ≥ 301 hazardous"],
  ["UV index", "≥ 6", "≥ 8 very high · ≥ 11 extreme"],
  ["Temperature", "≥ 38 °C", "≥ 42 °C heat · ≤ 4 °C cold"],
  ["Rain", "–", "≥ 10 mm in 3 h heavy · ≥ 80% chance with ≥ 7 mm in 3 h likely"],
  ["Humid heat (feels-like)", "–", "NOAA heat index ≥ 41 °C"],
  ["Wind gusts", "–", "≥ 40 km/h"],
];

function Rules() {
  return (
    <Section id="rules" title="How alerts are decided" description="Thresholds follow US EPA (AQI), WHO (UV) and NOAA (heat index); the rain, humid-heat and wind rules were set from two years of Lahore data (see docs/decisions.md).">
      <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Metric</TableHead>
              <TableHead>Sensitive groups</TableHead>
              <TableHead>Everyone</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {RULES.map(([m, s, e]) => (
              <TableRow key={m}>
                <TableCell className="font-medium">{m}</TableCell>
                <TableCell>{s}</TableCell>
                <TableCell>{e}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Section>
  );
}
