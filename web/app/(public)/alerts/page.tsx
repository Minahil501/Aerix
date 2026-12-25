import {
  Bell,
  Bot,
  CloudRain,
  Droplets,
  HardHat,
  HeartPulse,
  type LucideIcon,
  MessageSquareText,
  ScanSearch,
  Send,
  ShieldCheck,
  Snowflake,
  Sun,
  Thermometer,
  Tornado,
  TriangleAlert,
  Users,
  Wind,
} from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { type KpiItem, KpiRow } from "@/components/kpi";
import { AgentIntro } from "@/components/public/agent-intro";
import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { StatusPill, severityKind } from "@/components/status";
import { getAlertHistory, getLatest } from "@/lib/api";
import { fmtDay, fmtDayHour, fmtNumber, hazardName, toDate } from "@/lib/format";
import type { Alert, Audience } from "@/lib/types";

export const metadata: Metadata = { title: "Health Alerts" };

const AUDIENCES: { id: Audience; label: string; who: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "public", label: "Everyone", who: "All residents", icon: Users },
  { id: "sensitive_groups", label: "Sensitive groups", who: "Children, elderly, asthma, heart", icon: HeartPulse },
  { id: "outdoor_workers", label: "Outdoor workers", who: "Riders, labourers, police, vendors", icon: HardHat },
];

const STATUS_TEXT: Record<Alert["status"], string> = {
  new: "New warning",
  escalated: "Got worse",
  reminder: "Reminder",
  ongoing: "Still in effect",
};

export default function AlertsPage() {
  return (
    <>
      <Suspense fallback={<BlockSkeleton height="h-72" />}>
        <Intro />
      </Suspense>
      <div className="space-y-12">
        <Suspense fallback={<BlockSkeleton height="h-24" />}>
          <AlertKpis />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <ActiveAlerts />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-80" />}>
          <RecentAlerts />
        </Suspense>
        <WhenWeWarn />
      </div>
    </>
  );
}

async function Intro() {
  const res = await getLatest();
  return (
    <AgentIntro
      agent="alert"
      title="Health alerts"
      tagline="Warns you before the air or weather turns dangerous."
      steps={[
        { icon: ScanSearch, label: "Checks the forecast", caption: "Every hour" },
        { icon: ShieldCheck, label: "Health rules decide", caption: "Not the AI" },
        { icon: MessageSquareText, label: "Advice for you", caption: "3 groups, checked" },
      ]}
      updatedAt={res.ok ? res.data.data.issued_at : null}
    />
  );
}

function Timeline({ alert: a }: { alert: Alert }) {
  const start = toDate(a.start_time).getTime();
  const end = toDate(a.end_time).getTime();
  const peak = toDate(a.peak_time).getTime();
  const pos = end > start ? ((peak - start) / (end - start)) * 100 : 50;
  return (
    <div className="space-y-1.5">
      <div className="relative h-2 rounded-full bg-elevated">
        <div className="absolute inset-0 rounded-full opacity-60" style={{ background: `var(--status-${severityKind(a.severity)})` }} />
        <span
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-foreground"
          style={{ left: `${Math.min(97, Math.max(3, pos))}%` }}
          title={`Worst at ${fmtDayHour(a.peak_time)}`}
        />
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>From {fmtDayHour(a.start_time)}</span>
        <span>Until {fmtDayHour(a.end_time)}</span>
      </div>
    </div>
  );
}

function AlertPanel({ alert: a }: { alert: Alert }) {
  const kind = severityKind(a.severity);
  return (
    <article className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
      <div className="space-y-4 p-5 sm:p-6" style={{ background: `linear-gradient(180deg, color-mix(in oklab, var(--status-${kind}) 14%, transparent), transparent)` }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StatusPill kind={kind} className="text-lg font-semibold">
            {hazardName(a.hazard)}: {a.label}
          </StatusPill>
          <span className="rounded-full bg-elevated px-2.5 py-1 text-xs font-medium">{STATUS_TEXT[a.status]}</span>
        </div>
        <p className="text-sm text-muted-foreground">
          Worst at <span className="font-medium text-foreground">{fmtDayHour(a.peak_time)}</span>, when {hazardName(a.hazard).toLowerCase()} reaches{" "}
          <span className="font-medium text-foreground tabular">
            {fmtNumber(a.peak_value, a.unit === "US AQI" ? 0 : 1)} {a.unit}
          </span>{" "}
          (warning level: {a.comparison === "<=" ? "at or below" : "at or above"} {fmtNumber(a.threshold)} {a.unit}).
        </p>
        <Timeline alert={a} />
      </div>
      <div className="grid grid-cols-1 gap-px bg-border md:grid-cols-3">
        {AUDIENCES.map(({ id, label, who, icon: Icon }) => (
          <section key={id} className="space-y-2 bg-card p-5">
            <h3 className="flex items-center gap-2 font-medium">
              <span className="grid size-8 place-items-center rounded-lg bg-brand/12 text-brand">
                <Icon className="size-4" aria-hidden />
              </span>
              <span>
                {label}
                <span className="block text-xs font-normal text-muted-foreground">{who}</span>
              </span>
            </h3>
            <p className="leading-relaxed">{a.messages?.[id] ?? "Advice is added at the next hourly update."}</p>
          </section>
        ))}
      </div>
      <p className="flex items-center gap-1.5 border-t px-5 py-3 text-xs text-muted-foreground">
        <Bot className="size-3.5" aria-hidden />
        {a.wording_source && a.wording_source !== "template"
          ? "Advice written by AI and checked against the forecast"
          : "Advice from a standard template (the AI writer was unavailable)"}
        {a.first_issued_at ? ` · first warned ${fmtDayHour(a.first_issued_at)}` : null}
      </p>
    </article>
  );
}

async function AlertKpis() {
  const [latest, history] = await Promise.all([getLatest(), getAlertHistory(7)]);
  const alerts = latest.ok ? latest.data.data.alerts : [];
  const worst = [...alerts].sort((a, b) => b.severity - a.severity)[0];
  const sent = history.ok ? history.data.alerts.filter((i) => i.alert.published) : [];
  const items: KpiItem[] = [
    {
      label: "Active now",
      icon: Bell,
      value: latest.ok ? fmtNumber(alerts.length) : "–",
      note: alerts.length ? "In the next 24 hours" : "All clear",
      kind: alerts.length ? undefined : "good",
    },
    {
      label: "Worst right now",
      icon: TriangleAlert,
      value: worst ? hazardName(worst.hazard) : "None",
      note: worst ? worst.label : "Nothing hazardous",
      kind: worst ? severityKind(worst.severity) : "good",
    },
    { label: "Warnings sent (7 days)", icon: Send, value: history.ok ? fmtNumber(sent.length) : "–", note: "New, worse or reminders" },
    { label: "Groups advised", icon: Users, value: "3", note: "Everyone, sensitive, outdoor workers" },
  ];
  return <KpiRow items={items} />;
}

async function ActiveAlerts() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the alerts" error={res.error} />;
  const alerts = [...res.data.data.alerts].sort((a, b) => b.severity - a.severity);
  return (
    <Section title="Active alerts" description="What to do, for each group.">
      {alerts.length === 0 ? (
        <div className="rounded-2xl bg-card p-6 ring-1 ring-foreground/10">
          <StatusPill kind="good" className="text-base">
            No warnings: nothing hazardous is expected in the next 24 hours.
          </StatusPill>
        </div>
      ) : (
        <div className="space-y-6">
          {alerts.map((a) => (
            <AlertPanel key={`${a.hazard}-${a.level}`} alert={a} />
          ))}
        </div>
      )}
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}

async function RecentAlerts() {
  const res = await getAlertHistory(7);
  if (!res.ok) return <ApiError what="recent alerts" error={res.error} />;
  const items = res.data.alerts.filter((i) => i.alert.published);
  return (
    <Section title="Warnings sent in the last 7 days" description="New, worse, and 6-hourly reminders.">
      {items.length === 0 ? <p className="text-sm text-muted-foreground">No warnings in the last 7 days.</p> : null}
      <ol className="relative space-y-0 border-l border-border pl-5">
        {items.slice(0, 30).map(({ run_id, issued_at, alert: a }) => (
          <li key={`${run_id}-${a.hazard}-${a.level}`} className="relative pb-4">
            <span
              className="absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-background"
              style={{ background: `var(--status-${severityKind(a.severity)})` }}
              aria-hidden
            />
            <p className="text-xs text-muted-foreground">
              {fmtDay(issued_at)} · {fmtDayHour(issued_at).split(", ")[1] ?? ""} · {STATUS_TEXT[a.status]}
            </p>
            <p className="text-sm">
              <span className="font-medium">
                {hazardName(a.hazard)}: {a.label}
              </span>
              <span className="text-muted-foreground">
                {" "}
                · worst {fmtNumber(a.peak_value, a.unit === "US AQI" ? 0 : 1)} {a.unit} at {fmtDayHour(a.peak_time)}
              </span>
            </p>
          </li>
        ))}
      </ol>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}

const RULES: { icon: LucideIcon; what: string; value: string; unit: string; sensitive?: string; note?: string }[] = [
  { icon: Wind, what: "Air quality", value: "151+", unit: "US AQI", sensitive: "101+", note: "301+ hazardous" },
  { icon: Sun, what: "UV", value: "8+", unit: "UV index", sensitive: "6+", note: "11+ extreme" },
  { icon: Thermometer, what: "Heat", value: "42+", unit: "°C", sensitive: "38+" },
  { icon: Droplets, what: "Humid heat", value: "41+", unit: "°C feels like" },
  { icon: Snowflake, what: "Cold", value: "4 or less", unit: "°C" },
  { icon: CloudRain, what: "Heavy rain", value: "10+", unit: "mm in 3 hours" },
  { icon: Tornado, what: "Wind gusts", value: "40+", unit: "km/h" },
];

function WhenWeWarn() {
  return (
    <Section id="rules" title="When do we warn you?" description="Fixed health limits (US EPA, WHO, NOAA).">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {RULES.map((r) => (
          <div key={r.what} className="flex flex-col gap-2 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <span className="flex items-center gap-2 text-sm font-medium">
              <r.icon className="size-4 text-brand" aria-hidden /> {r.what}
            </span>
            <span>
              <span className="block text-2xl font-semibold tracking-tight tabular">{r.value}</span>
              <span className="text-xs text-muted-foreground">{r.unit}</span>
            </span>
            <span className="mt-auto flex flex-wrap gap-1 text-[11px]">
              {r.sensitive ? (
                <span className="rounded-full bg-warning/12 px-2 py-0.5 text-warning" title="Sensitive groups are warned earlier">
                  Sensitive {r.sensitive}
                </span>
              ) : null}
              {r.note ? <span className="rounded-full bg-critical/12 px-2 py-0.5 text-critical">{r.note}</span> : null}
            </span>
          </div>
        ))}
      </div>
    </Section>
  );
}
