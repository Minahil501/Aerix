import {
  Activity,
  BarChart3,
  Bot,
  BrainCircuit,
  CalendarRange,
  Database,
  FileText,
  Info,
  LayoutDashboard,
  type LucideIcon,
  ShieldAlert,
  TrendingUp,
  Workflow,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; description: string };
export type NavGroup = { label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { href: "/today", label: "Today", icon: LayoutDashboard, description: "Lahore right now and the next 24 hours" },
      { href: "/forecast", label: "Forecast", icon: CalendarRange, description: "Hour-by-hour forecasts with uncertainty" },
      { href: "/alerts", label: "Alerts", icon: ShieldAlert, description: "Hazard alerts decided by fixed rules, worded by AI" },
      { href: "/reports", label: "AI Weather Reports", icon: FileText, description: "News-style reports written by the Report Agent" },
    ],
  },
  {
    label: "Intelligence",
    items: [
      { href: "/insights", label: "Model Insights", icon: BrainCircuit, description: "Models, skill against baselines and SHAP explanations" },
      { href: "/analytics", label: "Historical Analytics", icon: BarChart3, description: "Patterns in two years of Lahore data" },
      { href: "/drift", label: "Drift Monitoring", icon: TrendingUp, description: "Data drift (PSI) and model drift (error ratio)" },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/pipeline", label: "Pipeline Monitor", icon: Workflow, description: "Ingestion, agents and training on GitHub Actions" },
      { href: "/agents", label: "Agent Activity", icon: Bot, description: "What each agent did in every hourly run" },
      { href: "/data", label: "Data & Feature Store", icon: Database, description: "Sources, fusion, imputation and Hopsworks tables" },
      { href: "/system", label: "System Health", icon: Activity, description: "Freshness, run success, AI calls and failures" },
    ],
  },
  {
    label: "Information",
    items: [{ href: "/about", label: "About Aerix", icon: Info, description: "How it works and where the data comes from" }],
  },
];

export const NAV_ITEMS = NAV.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label })));

export const navItemFor = (pathname: string) =>
  NAV_ITEMS.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
