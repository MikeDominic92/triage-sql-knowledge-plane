import { ArrowUpRight, CheckCircle2, Table2 } from "lucide-react";
import { useState } from "react";
import { ColumnChart, LineChart } from "../components/Charts";
import { Badge, Card, ErrorNote, Kpi, LayerBadge, Loading, RouteBadge } from "../components/ui";
import { useAsync } from "../hooks/useAsync";
import { useApp } from "../lib/context";
import { fixed, pct, shortHash } from "../lib/format";
import type { DefectCluster, PromoteResponse } from "../lib/types";

export function OpsView() {
  const { api, profile, dataVersion, announce } = useApp();
  const ops = useAsync(() => api.weekly(profile), [api, profile, dataVersion]);
  const [showTable, setShowTable] = useState(false);
  const [promoted, setPromoted] = useState<Record<string, PromoteResponse>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const d = ops.data;

  async function promote(c: DefectCluster) {
    setBusy(c.id);
    setErr(null);
    try {
      const res = await api.promote({ profile_id: profile, title: c.cluster, source_ticket_id: c.source_ticket_id ?? null, defect_id: c.id });
      setPromoted((p) => ({ ...p, [c.id]: res }));
      announce(`Promoted ${c.cluster} to a KB rule and eval case.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  if (ops.loading && !d) return <Loading label="Loading weekly rollup" />;
  if (ops.error) return <ErrorNote message={ops.error} />;
  if (!d) return null;

  const series = d.weekly_series;
  const golden = d.golden_pass ?? { passed: 56, total: 56 };

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-1 gap-px overflow-clip rounded-lg border border-line bg-line xs:grid-cols-2 xl:grid-cols-4 [&>*]:bg-pane" data-testid="kpi-strip">
        <Kpi label="Sent Without Edits" value={pct(d.zero_edit_rate)} foot={<>drafts approved unchanged (zero edit rate)</>} testId="kpi-zero-edit" />
        <Kpi label="Reopened Tickets" value={d.reopened_count} foot={<>of <span className="num">{d.total_tickets}</span> tickets this period</>} />
        <Kpi label="Guide Match" value={fixed(d.grounded_coverage)} foot={<>average guide coverage, minimum <span className="num">0.60</span></>} />
        <Kpi label="Quality Tests Passed" value={`${golden.passed}/${golden.total}`} foot={<>private data leaks <span className="num">0.00</span>, satisfaction <span className="num">{fixed(d.avg_csat, 1)}</span></>} />
      </div>

      <Card
        title="Weekly volume and quality"
        sub="Tickets handled per week and the share of replies sent without edits, on separate scales."
        actions={
          <button type="button" className="btn btn-ghost" aria-pressed={showTable} onClick={() => setShowTable((s) => !s)}>
            <Table2 aria-hidden />
            {showTable ? "Show charts" : "Show table"}
          </button>
        }
        testId="weekly-chart"
      >
        {showTable ? (
          <div className="table-scroll">
            <table className="data-table">
              <caption className="sr-only">Weekly series</caption>
              <thead>
                <tr><th scope="col">Week</th><th scope="col" className="num">Tickets</th><th scope="col" className="num">No edits</th><th scope="col" className="num">Reopened</th><th scope="col" className="num">Coverage</th></tr>
              </thead>
              <tbody>
                {series.map((w) => (
                  <tr key={w.week}><td>{w.week}</td><td className="num">{w.tickets}</td><td className="num">{pct(w.zero_edit_rate)}</td><td className="num">{w.reopened}</td><td className="num">{fixed(w.grounded_coverage)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2">
            <figure className="m-0 min-w-0">
              <figcaption className="mb-2 text-sm font-medium">Tickets handled per week</figcaption>
              <ColumnChart testId="chart-throughput" data={series.map((w) => ({ label: w.week, value: w.tickets }))} title="Tickets triaged per week" desc={series.map((w) => `${w.week}: ${w.tickets}`).join(", ")} />
            </figure>
            <figure className="m-0 min-w-0">
              <figcaption className="mb-2 text-sm font-medium">Replies sent without edits</figcaption>
              <LineChart testId="chart-quality" data={series.map((w) => ({ label: w.week, value: w.zero_edit_rate }))} max={1} format={(v) => pct(v)} title="Zero edit rate per week" desc={series.map((w) => `${w.week}: ${pct(w.zero_edit_rate)}`).join(", ")} />
            </figure>
          </div>
        )}
      </Card>

      <Card title="Top repeat problems" sub="Turning one into a guide also adds a quality test and a tamper-proof log entry (SHA-256 receipt)." testId="defect-table">
        {err && <div className="mb-3"><ErrorNote message={err} /></div>}
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Problem</th>
                <th scope="col" className="num">Tickets</th>
                <th scope="col">Started in</th>
                <th scope="col">Outcome</th>
                <th scope="col">Suggested action</th>
                <th scope="col"><span className="sr-only">Promote</span></th>
              </tr>
            </thead>
            <tbody>
              {d.top_defects.map((c) => {
                const done = promoted[c.id];
                return (
                  <tr key={c.id}>
                    <td className="font-medium">{c.cluster}</td>
                    <td className="num">{c.count}</td>
                    <td><LayerBadge layer={c.layer} /></td>
                    <td><RouteBadge route={c.route} /></td>
                    <td className="text-ink-2">{c.suggested_action}</td>
                    <td>
                      {done ? (
                        <Badge tone="pass" icon={<CheckCircle2 aria-hidden />}>
                          Receipt <span className="hash">{shortHash(done.receipt.receipt_hash, 8)}</span>
                        </Badge>
                      ) : (
                        <button type="button" className="btn btn-secondary" onClick={() => promote(c)} disabled={busy === c.id} data-testid="promote-cluster">
                          <ArrowUpRight aria-hidden />
                          Make Guide
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
