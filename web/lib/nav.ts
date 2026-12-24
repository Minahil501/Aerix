import {
  Activity,
  BrainCircuit,
  CalendarRange,
  Database,
  FileText,
  Info,
  LayoutDashboard,
  type LucideIcon,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Bot,
  Workflow,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; description: string };
export type NavGroup = { label: string; items: NavItem[] };
/** The public site, and the operations console for reviewers and the owner. */
export type Area = "public" | "admin";

export const PUBLIC_NAV: NavGroup[] = [
  {
    label: "Weather",
    items: [
      { href: "/today", label: "Today", icon: LayoutDashboard, description: "Lahore right now and the next 24 hours" },
      { href: "/forecast", label: "Next 24 Hours", icon: CalendarRange, description: "Hour-by-hour forecast charts with likely ranges" },
      { href: "/alerts", label: "Alerts", icon: ShieldAlert, description: "Health and safety alerts for Lahore" },
      { href: "/reports", label: "AI Weather Reports", icon: FileText, description: "News-style weather reports written by AI" },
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
      { href: "/admin/pipeline", label: "Pipeline Monitor", icon: Workflow, description: "Ingestion, agents and training on GitHub Actions" },
      { href: "/admin/agents", label: "Agent Activity", icon: Bot, description: "What each agent did in every hourly run" },
      { href: "/admin/drift", label: "Drift Monitoring", icon: TrendingUp, description: "Data drift (PSI) and model drift (error ratio)" },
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
  NAV_ITEMS.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));

export const areaOf = (pathname: string): Area => (pathname.startsWith("/admin") ? "admin" : "public");
