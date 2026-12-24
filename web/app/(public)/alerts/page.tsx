import { Bell, Bot, HardHat, HeartPulse, Users } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { AgentIntro } from "@/components/public/agent-intro";
import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { StatusPill, severityKind } from "@/components/status";
import { getAlertHistory, getLatest } from "@/lib/api";
import { fmtDay, fmtDayHour, fmtNumber, hazardName, toDate } from "@/lib/format";
import type { Alert, Audience } from "@/lib/types";

export const metadata: Metadata = { title: "Health Alerts" };

const AUDIENCES: { id: Audience; label: string; who: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "public", label: "Everyone", who: "General advice for all residents", icon: Users },
  { id: "sensitive_groups", label: "Sensitive groups", who: "Children, older adults, pregnant women, and people with asthma, heart or lung conditions", icon: HeartPulse },
  { id: "outdoor_workers", label: "Outdoor workers", who: "Labourers, riders, traffic police, vendors and anyone working outside", icon: HardHat },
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
      icon={Bell}
      name="Alert Agent"
      title="Health alerts"
      tagline="Watches the next 24 hours of Lahore's forecast every hour and warns you before smog, heat, cold, heavy rain or strong winds arrive."
      forYou={[
        "Warns you hours ahead, so you can plan your day, your commute and your children's outdoor time.",
        "Gives separate advice for everyone, for sensitive people and for outdoor workers.",
        "Only warns when official health limits are crossed (US EPA, WHO, NOAA), never on a guess.",
      ]}
      steps={[
        ["Checks the forecast", "Every hour, as soon as new data arrives."],
        ["Applies fixed safety rules", "Health limits decide if there is a hazard. The AI never decides this."],
        ["Writes clear advice", "AI words the warning for three groups. Every number is checked against the forecast."],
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
              {label}
            </h3>
            <p className="text-xs text-muted-foreground">{who}</p>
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

async function ActiveAlerts() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the alerts" error={res.error} />;
  const alerts = [...res.data.data.alerts].sort((a, b) => b.severity - a.severity);
  return (
    <Section title={alerts.length ? `Active now: ${alerts.length}` : "Active now"} description="Hazards expected in the next 24 hours.">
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
    <Section title="Warnings sent in the last 7 days" description="Each time the Alert Agent published a warning: when it first appeared, when it got worse, and its 6-hourly reminders.">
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

const RULES: { what: string; sensitive: string; everyone: string }[] = [
  { what: "Air quality (AQI)", sensitive: "101 or more", everyone: "151 or more (unhealthy), 301 or more (hazardous)" },
  { what: "UV index", sensitive: "6 or more", everyone: "8 or more (very high), 11 or more (extreme)" },
  { what: "Heat", sensitive: "38 °C or more", everyone: "42 °C or more" },
  { what: "Cold", sensitive: "–", everyone: "4 °C or less" },
  { what: "Humid heat (feels-like)", sensitive: "–", everyone: "Feels like 41 °C or more (NOAA heat index)" },
  { what: "Heavy rain", sensitive: "–", everyone: "10 mm or more in 3 hours, or 80%+ chance of 7 mm or more" },
  { what: "Strong wind", sensitive: "–", everyone: "Gusts of 40 km/h or more" },
];

function WhenWeWarn() {
  return (
    <Section id="rules" title="When do we warn you?" description="Fixed limits from US EPA (air), WHO (UV) and NOAA (heat index); the rain, heat and wind limits were checked against two years of Lahore data.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {RULES.map((r) => (
          <div key={r.what} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <p className="font-medium">{r.what}</p>
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex gap-2">
                <dt className="w-28 shrink-0 text-muted-foreground">Sensitive</dt>
                <dd>{r.sensitive}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-28 shrink-0 text-muted-foreground">Everyone</dt>
                <dd>{r.everyone}</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
    </Section>
  );
}
