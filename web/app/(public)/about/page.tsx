import {
  ArrowRight,
  BadgeCheck,
  Bell,
  BrainCircuit,
  CloudDownload,
  Database,
  FileText,
  Gauge,
  type LucideIcon,
  Scale,
  ScrollText,
  ShieldCheck,
  TrendingUp,
  TrendingUpDown,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Section } from "@/components/section";
import { PUBLIC_API_URL } from "@/lib/api";

export const metadata: Metadata = { title: "About Aerix" };

type Agent = { icon: LucideIcon; name: string; href: string; link: string; forYou: string; how: string; ai: string };

const PUBLIC_AGENTS: Agent[] = [
  {
    icon: TrendingUp,
    name: "Forecast Agent",
    href: "/forecast",
    link: "See the 24-hour forecast",
    forYou: "Tells you what the next 24 hours will bring: air quality, temperature, rain, humidity, UV and wind, hour by hour.",
    how: "Uses models trained on two years of Lahore data, and shows a likely range, not just one number.",
    ai: "No AI: trained models",
  },
  {
    icon: Bell,
    name: "Alert Agent",
    href: "/alerts",
    link: "See health alerts",
    forYou: "Warns you before dangerous air, heat, humid heat, cold, strong UV, wind gusts or heavy rain, with advice for you, for sensitive groups and for outdoor workers.",
    how: "Fixed health rules (US EPA and WHO levels) decide when to warn. The AI only writes the words.",
    ai: "AI writes the wording",
  },
  {
    icon: FileText,
    name: "Report Agent",
    href: "/reports",
    link: "Read the weather report",
    forYou: "Writes a short, news-style weather report you can read in a minute.",
    how: "Every morning at 06:00, and whenever a warning starts or gets worse. Every number is checked against the forecast.",
    ai: "AI writes, numbers checked",
  },
];

const HOUR: { icon: LucideIcon; when: string; title: string; text: string }[] = [
  { icon: CloudDownload, when: "Every hour", title: "Collect", text: "Fresh readings from three free weather and air services, merged into one clean record." },
  { icon: TrendingUp, when: "Minutes later", title: "Forecast", text: "The next 24 hours for all six measures, with a likely range." },
  { icon: Bell, when: "Same run", title: "Warn", text: "Health rules check every hour of the forecast; a warning goes out if one is crossed." },
  { icon: FileText, when: "When needed", title: "Report", text: "A new report each morning, or when a warning starts or gets worse." },
  { icon: TrendingUpDown, when: "Last", title: "Self-check", text: "Is the data unusual, or are forecasts getting worse? If so, the models retrain." },
];

const TRUST: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Scale, title: "Tested against a simple guess", text: "Every model is compared with “the same as 24 hours ago”. A new model is only used if it does better." },
  { icon: ShieldCheck, title: "Rules decide, not the AI", text: "Whether to warn is decided by fixed health thresholds in code. The AI only turns the facts into plain words." },
  { icon: BadgeCheck, title: "Numbers are checked", text: "If the AI writes a number that is not in the forecast, the text is rejected and a safer version is used." },
  { icon: ScrollText, title: "Always published, always logged", text: "If the AI is down, ready-made templates are used. Every forecast, AI reply and decision is stored for review." },
];

const SOURCES = [
  ["Open-Meteo", "Temperature, humidity, rain, wind and UV, both two years of history and every new hour (no account needed)"],
  ["OpenWeather", "Air pollutants (PM2.5, PM10, NO₂, O₃), converted to the US EPA air quality index (AQI)"],
  ["AQICN (WAQI)", "The live AQI from Lahore's monitoring stations, used as an extra signal"],
] as const;

const STACK = [
  ["Data and models", "Hopsworks feature store and model registry"],
  ["Machine learning", "scikit-learn, LightGBM, statsmodels and PyTorch; SHAP to explain predictions"],
  ["AI agents", "LangGraph with Groq (gpt-oss-120b, then gpt-oss-20b, then templates)"],
  ["Automation", "GitHub Actions, started every hour"],
  ["Website and API", "Next.js on Vercel, FastAPI on Render"],
] as const;

export default function AboutPage() {
  return (
    <div className="space-y-14">
      <Hero />
      <Agents />
      <EveryHour />
      <Trust />
      <Section title="Where the data comes from" description="All free services. Times are stored in UTC and shown here in Pakistan time (PKT).">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <List items={SOURCES} icon={Database} title="Sources" />
          <List items={STACK} icon={BrainCircuit} title="Built with free tools and free tiers" />
        </div>
      </Section>
      <section className="space-y-2 rounded-2xl border border-dashed p-5 text-sm text-muted-foreground">
        <p>
          <span className="font-medium text-foreground">A student project.</span> Aerix was built for the 10Pearls SHINE internship. For official
          warnings, follow the Pakistan Meteorological Department and the Punjab Environment Protection Department.
        </p>
        <p>
          Every number on this site comes from a public API (
          <a className="font-medium text-foreground underline underline-offset-2" href={`${PUBLIC_API_URL}/docs`}>
            API docs
          </a>
          ). The code, the data analysis and the project report are on{" "}
          <a className="font-medium text-foreground underline underline-offset-2" href="https://github.com/Minahil501/Aerix">
            GitHub
          </a>
          , and the{" "}
          <Link className="font-medium text-foreground underline underline-offset-2" href="/admin/system">
            operations console
          </Link>{" "}
          shows how the system itself is doing.
        </p>
      </section>
    </div>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-card p-6 ring-1 ring-foreground/10 sm:p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-28 -right-20 size-80 rounded-full blur-3xl"
        style={{ background: "radial-gradient(circle, rgb(54 197 216 / 0.2), transparent 70%)" }}
      />
      <div className="relative max-w-3xl space-y-4">
        <p className="text-xs font-semibold tracking-[0.14em] text-brand uppercase">About Aerix</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Lahore&apos;s air and weather, 24 hours ahead</h1>
        <p className="text-lg text-muted-foreground">
          Aerix forecasts six things that affect your day in Lahore: air quality, temperature, rain, humidity, UV and wind. A small team of AI
          agents turns those forecasts into warnings and a daily report, every hour, with no one pressing a button.
        </p>
        <ul className="grid gap-2 pt-1 text-sm sm:grid-cols-3">
          {["Free and open", "Updated every hour", "Warns before it happens"].map((t) => (
            <li key={t} className="flex items-center gap-2">
              <BadgeCheck className="size-4 text-brand-2" aria-hidden /> {t}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Agents() {
  return (
    <Section
      title="Meet the agents"
      description="Four agents run one after another every hour. Three of them work directly for you; the fourth keeps the others honest."
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {PUBLIC_AGENTS.map((a) => (
          <Link
            key={a.name}
            href={a.href}
            className="group flex flex-col gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/10 transition-all hover:-translate-y-0.5 hover:ring-brand/40"
          >
            <div className="flex items-center gap-3">
              <span className="grid size-11 place-items-center rounded-xl bg-brand/12 text-brand ring-1 ring-brand/30">
                <a.icon className="size-5" aria-hidden />
              </span>
              <div>
                <p className="font-semibold">{a.name}</p>
                <p className="text-xs text-muted-foreground">{a.ai}</p>
              </div>
            </div>
            <div className="space-y-2 text-sm">
              <p>
                <span className="font-medium text-brand">For you: </span>
                {a.forYou}
              </p>
              <p className="text-muted-foreground">{a.how}</p>
            </div>
            <span className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-brand">
              {a.link} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </span>
          </Link>
        ))}
      </div>
      <div className="flex flex-col gap-4 rounded-2xl border border-dashed p-5 sm:flex-row sm:items-center">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-elevated text-muted-foreground">
          <TrendingUpDown className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-1 text-sm">
          <p className="font-semibold">
            Drift Agent <span className="ml-1 text-xs font-normal text-muted-foreground">· behind the scenes, no AI</span>
          </p>
          <p className="text-muted-foreground">
            Lahore&apos;s weather changes with the seasons, and models can go stale. This agent checks every hour whether the incoming data looks
            unusual or the forecasts have started missing, and if so it retrains the models, at most once a day.
          </p>
        </div>
        <Link href="/admin/agents/drift" className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-brand hover:underline">
          In the console <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </Section>
  );
}

function EveryHour() {
  return (
    <Section title="What happens every hour" description="The whole chain runs on its own, on free cloud services, about ten minutes from start to finish.">
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {HOUR.map((s, i) => (
          <li key={s.title} className="relative rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <div className="mb-3 flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-lg bg-brand/12 text-brand">
                <s.icon className="size-4" aria-hidden />
              </span>
              <span className="text-xs text-muted-foreground">{s.when}</span>
              {i < HOUR.length - 1 ? <ArrowRight className="ml-auto size-4 text-muted-foreground max-lg:hidden" aria-hidden /> : null}
            </div>
            <p className="font-medium">
              <span className="mr-1.5 text-muted-foreground tabular">{i + 1}.</span>
              {s.title}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
          </li>
        ))}
      </ol>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Gauge className="size-4 shrink-0 text-brand-2" aria-hidden />
        Once a day the models are retrained on the newest data, and a new model only replaces the old one if it forecasts better.
      </p>
    </Section>
  );
}

function Trust() {
  return (
    <Section title="Why you can trust the numbers" description="AI is useful for words, not for deciding when your health is at risk.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {TRUST.map((t) => (
          <div key={t.title} className="space-y-2 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
            <t.icon className="size-5 text-brand-2" aria-hidden />
            <p className="font-medium">{t.title}</p>
            <p className="text-sm text-muted-foreground">{t.text}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}

function List({ items, icon: Icon, title }: { items: readonly (readonly [string, string])[]; icon: LucideIcon; title: string }) {
  return (
    <div className="space-y-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <p className="flex items-center gap-2 font-medium">
        <Icon className="size-4 text-muted-foreground" aria-hidden /> {title}
      </p>
      <dl className="space-y-3 text-sm">
        {items.map(([name, what]) => (
          <div key={name}>
            <dt className="font-medium">{name}</dt>
            <dd className="text-muted-foreground">{what}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
