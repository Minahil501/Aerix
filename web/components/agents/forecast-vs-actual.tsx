import { BandLineChart } from "@/components/charts/band-line-chart";
import { ApiError, Section } from "@/components/section";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getHistory } from "@/lib/api";
import { fmtNumber } from "@/lib/format";

// --- forecast vs actual ---------------------------------------------------------------------

const HISTORY = [
  { id: "aqi", label: "AQI", digits: 0 },
  { id: "temperature_c", label: "Temperature", digits: 1 },
  { id: "precipitation_mm", label: "Rain", digits: 2 },
  { id: "humidity_pct", label: "Humidity", digits: 0 },
  { id: "uv_index", label: "UV", digits: 1 },
  { id: "wind_speed_kmh", label: "Wind", digits: 1 },
] as const;

export async function ForecastVsActual() {
  const results = await Promise.all(HISTORY.map((h) => getHistory(h.id, 7)));
  if (results.every((r) => !r.ok)) {
    const first = results[0];
    return <ApiError what="the forecast history" error={first.ok ? "" : first.error} />;
  }
  return (
    <Section
      title="Forecast vs actual (last 7 days)"
      description="Each point is the forecast made 24 hours before that hour, next to what was then measured."
    >
      <Card>
        <CardContent>
          <Tabs defaultValue="aqi">
            <TabsList className="h-auto flex-wrap justify-start">
              {HISTORY.map((h) => (
                <TabsTrigger key={h.id} value={h.id}>
                  {h.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {HISTORY.map((h, i) => {
              const r = results[i];
              if (!r.ok)
                return (
                  <TabsContent key={h.id} value={h.id}>
                    <ApiError what={`the ${h.label} history`} error={r.error} />
                  </TabsContent>
                );
              const d = r.data;
              return (
                <TabsContent key={h.id} value={h.id} className="mt-3 space-y-2">
                  <p className="text-sm text-muted-foreground">
                    {d.n_matured} hours checked · mean absolute error{" "}
                    <span className="tabular font-medium text-foreground">
                      {d.mae === null ? "–" : `${fmtNumber(d.mae, h.digits + 1)} ${d.unit}`}
                    </span>
                  </p>
                  <BandLineChart
                    data={d.points.map((p) => ({ t: p.target_time, forecast: p.forecast, actual: p.actual, lower: p.lower, upper: p.upper }))}
                    xKey="t"
                    xFormat="day"
                    lines={[
                      { key: "forecast", name: "Forecast (24h ahead)", color: 1 },
                      { key: "actual", name: "Actual", color: 2 },
                    ]}
                    band={{ lower: "lower", upper: "upper", name: "Likely range (P10–P90)" }}
                    unit={d.unit}
                    digits={h.digits}
                    height={280}
                    ariaLabel={`${d.label}: forecast versus actual over the last 7 days`}
                  />
                </TabsContent>
              );
            })}
          </Tabs>
        </CardContent>
      </Card>
    </Section>
  );
}
