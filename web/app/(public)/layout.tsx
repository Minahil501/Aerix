import { DashboardShell } from "@/components/layout/dashboard-shell";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <DashboardShell area="public">{children}</DashboardShell>;
}
