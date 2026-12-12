import { HealthStatus } from "@/components/health-status";
import { RewardsChartDemo } from "@/components/rewards-chart-demo";

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground">
          Rewards earned vs. missed across your cards will appear here (Phase 1).
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
        <HealthStatus />
        <RewardsChartDemo />
      </div>
    </div>
  );
}
