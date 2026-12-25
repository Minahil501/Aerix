import {
  Activity,
  Bell,
  BookOpen,
  Bot,
  BrainCircuit,
  CalendarRange,
  Database,
  FileText,
  Info,
  LayoutDashboard,
  type LucideIcon,
  Network,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  TrendingUpDown,
  Workflow,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; description: string };
export type NavGroup = { label: string; items: NavItem[] };
/** The public site, and the operations console for reviewers and the owner. */
export type Area = "public" | "admin";

export const PUBLIC_NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [{ href: "/today", label: "Today", icon: LayoutDashboard, description: "Lahore right now and what to do today" }],
  },
  {
    label: "Your AI agents",
    items: [
      { href: "/forecast", label: "24-Hour Forecast", icon: CalendarRange, description: "The Forecast Agent's hour-by-hour forecast" },
      { href: "/alerts", label: "Health Alerts", icon: ShieldAlert, description: "The Alert Agent's warnings and advice" },
      { href: "/reports", label: "Weather Reports", icon: FileText, description: "The Report Agent's news-style reports" },
    ],
  },
  {
    label: "Explore",
    items: [
      { href: "/patterns", label: "Lahore Patterns", icon: Sparkles, description: "Daily and seasonal patterns, and the smog season" },
      { href: "/about", label: "About Aerix", icon: Info, description: "How it works and where the data comes from" },
    ],
  },
];

export const ADMIN_NAV: NavGroup[] = [
  {
    label: "Monitoring",
    items: [
      { href: "/admin/system", label: "System Health", icon: Activity, description: "Freshness, run success, AI calls and failures" },
      { href: "/admin/workflow", label: "Workflow", icon: Network, description: "The whole system as one live diagram" },
      { href: "/admin/pipeline", label: "Pipeline Monitor", icon: Workflow, description: "Ingestion, agents and training on GitHub Actions" },
      { href: "/admin/how-it-works", label: "How it works", icon: BookOpen, description: "The whole system explained in detail" },
    ],
  },
  {
    label: "Agents",
    items: [
      { href: "/admin/agents", label: "Agent Activity", icon: Bot, description: "All four agents, run by run" },
      { href: "/admin/agents/forecast", label: "Forecast Agent", icon: TrendingUp, description: "24-hour forecasts from the registry's best models" },
      { href: "/admin/agents/alert", label: "Alert Agent", icon: Bell, description: "Rule-based hazard alerts with AI wording" },
      { href: "/admin/agents/report", label: "Report Agent", icon: FileText, description: "News-style reports, AI-written and number-checked" },
      { href: "/admin/agents/drift", label: "Drift Agent", icon: TrendingUpDown, description: "Data drift (PSI), model drift (error ratio) and retraining" },
    ],
  },
  {
    label: "Models & data",
    items: [
      { href: "/admin/models", label: "Model Insights", icon: BrainCircuit, description: "Models, skill against baselines and SHAP explanations" },
      { href: "/admin/data", label: "Data & Feature Store", icon: Database, description: "Sources, fusion, imputation and Hopsworks tables" },
    ],
  },
];

export const NAV: Record<Area, NavGroup[]> = { public: PUBLIC_NAV, admin: ADMIN_NAV };
export const HOME: Record<Area, string> = { public: "/today", admin: "/admin/system" };

export const NAV_ITEMS = (Object.keys(NAV) as Area[]).flatMap((area) =>
  NAV[area].flatMap((group) => group.items.map((item) => ({ ...item, group: group.label, area }))),
);

export const navItemFor = (pathname: string) =>
  NAV_ITEMS.filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];

export const areaOf = (pathname: string): Area => (pathname.startsWith("/admin") ? "admin" : "public");
