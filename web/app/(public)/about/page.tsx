import {
  ArrowRight,
  BadgeCheck,
  Bell,
  BrainCircuit,
  CloudDownload,
  FileText,
  type LucideIcon,
  RefreshCw,
  Scale,
  ScrollText,
  ShieldCheck,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AgentActivity } from "@/components/agents/agent-activity";
import { AgentCore } from "@/components/agents/agent-core";
import { FlowSteps } from "@/components/public/flow-steps";
import { Section } from "@/components/section";
import { type AgentId, agentById } from "@/lib/agents";

export const metadata: Metadata = { title: "About Aerix" };

const PUBLIC_AGENTS: { id: AgentId; line: string; href: string; cta: string }[] = [
  { id: "forecast", line: "Predicts the next 24 hours.", href: "/forecast", cta: "Forecast" },
  { id: "alert", line: "Warns you before it gets unsafe.", href: "/alerts", cta: "Alerts" },
  { id: "report", line: "Tells the day in a short story.", href: "/reports", cta: "Reports" },
];

const TRUST: { icon: LucideIcon; title: string; line: string }[] = [
  { icon: Scale, title: "Beats a simple guess", line: "Or it is not used" },
  { icon: ShieldCheck, title: "Rules decide warnings", line: "Not the AI" },
  { icon: BadgeCheck, title: "Numbers are checked", line: "Wrong ones are rejected" },
  { icon: ScrollText, title: "Always on, all logged", line: "Templates if AI is down" },
];

const SOURCES = ["Open-Meteo", "OpenWeather", "AQICN"];
const TOOLS = ["Hopsworks", "LightGBM", "PyTorch", "LangGraph", "Groq", "GitHub Actions", "Next.js"];

export default function AboutPage() {
  return (
    <div className="space-y-14">
      <section className="relative overflow-hidden rounded-2xl bg-card p-6 ring-1 ring-foreground/10 sm:p-10">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-28 -right-20 size-96 rounded-full blur-3xl"
          style={{ background: "radial-gradient(circle, rgb(54 197 216 / 0.22), transparent 70%)" }}
        />
        <div className="relative space-y-8">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold tracking-[0.14em] text-brand uppercase">About Aerix</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Lahore&apos;s weather and air, 24 hours ahead</h1>
            <p className="text-lg text-muted-foreground">AI agents watch the sky for you, every hour.</p>
          </div>
          <FlowSteps
            steps={[
              { icon: CloudDownload, label: "Collect", caption: "Fresh data every hour" },
              { icon: BrainCircuit, label: "Predict", caption: "The next 24 hours" },
              { icon: Bell, label: "Warn", caption: "If it gets unsafe" },
              { icon: FileText, label: "Report", caption: "Every morning" },
              { icon: RefreshCw, label: "Self-check", caption: "Retrain if needed" },
            ]}
          />
        </div>
      </section>

      <Section title="Your AI agents">
        <AgentActivity className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {PUBLIC_AGENTS.map((p) => {
              const a = agentById(p.id);
              return (
                <Link
                  key={p.id}
                  href={p.href}
                  className="group relative flex flex-col items-center gap-2 rounded-2xl bg-card p-6 text-center ring-1 ring-foreground/10 transition-all hover:-translate-y-1 hover:ring-foreground/25"
                >
                  <AgentCore color={a.color} icon={a.icon} size={130} />
                  <span className="font-semibold">{a.name}</span>
                  <span className="text-sm text-muted-foreground">{p.line}</span>
                  <span className="inline-flex items-center gap-1 text-sm font-medium" style={{ color: a.color }}>
                    {p.cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
                  </span>
                </Link>
              );
            })}
          </div>
          <Link
            href="/admin/agents/drift"
            className="flex items-center gap-3 rounded-2xl border border-dashed px-5 py-3 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <AgentCore color={agentById("drift").color} icon={agentById("drift").icon} size={44} />
            <span>
              <span className="font-medium text-foreground">Drift Agent</span> works behind the scenes, keeping the forecasts sharp.
            </span>
            <ArrowRight className="ml-auto size-4" aria-hidden />
          </Link>
        </AgentActivity>
      </Section>

      <Section title="Why you can trust it">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {TRUST.map((t) => (
            <div key={t.title} className="flex flex-col items-center gap-2 rounded-2xl bg-card p-5 text-center ring-1 ring-foreground/10">
              <span className="grid size-11 place-items-center rounded-full bg-brand-2/12 text-brand-2">
                <t.icon className="size-5" aria-hidden />
              </span>
              <span className="font-medium">{t.title}</span>
              <span className="text-xs text-muted-foreground">{t.line}</span>
            </div>
          ))}
        </div>
      </Section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Chips title="Data from" items={SOURCES} />
        <Chips title="Built with free tools" items={TOOLS} />
      </div>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <span>A 10Pearls SHINE student project. For official warnings, follow PMD and Punjab EPD.</span>
        <Link href="/admin/how-it-works" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
          Technical details <ArrowRight className="size-4" aria-hidden />
        </Link>
      </p>
    </div>
  );
}

function Chips({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="space-y-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <p className="text-sm font-medium">{title}</p>
      <div className="flex flex-wrap gap-2">
        {items.map((x) => (
          <span key={x} className="rounded-full bg-elevated px-3 py-1 text-sm ring-1 ring-foreground/10">
            {x}
          </span>
        ))}
      </div>
    </div>
  );
}
