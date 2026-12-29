import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { defaultRefresh, formatBytes, parseRefresh, refreshIntervals, refreshKey, usagePercent } from "../monitor";
import type { Capacity, Snapshot } from "../monitor";
import ProcessList from "./ProcessList";
import ProgressBar from "./ProgressBar";
import "../styles/components/Dashboard.css";

function initialRefresh() {
  try {
    return parseRefresh(localStorage.getItem(refreshKey));
  } catch {
    return defaultRefresh;
  }
}

function Metric({ label, percent, detail }: { label: string; percent: number | null; detail: string }) {
  return (
    <section className="stat-card">
      <h2>{label}</h2>
      <strong className="metric-value">{percent === null ? "—" : `${percent.toFixed(1)}%`}</strong>
      {percent !== null && <ProgressBar percent={percent} label={label} />}
      <p>{detail}</p>
    </section>
  );
}

function capacityDetail(value: Capacity | null | undefined): string {
  return value ? `${formatBytes(value.used)} of ${formatBytes(value.total)}` : "Unavailable";
}

export default function Dashboard() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(initialRefresh);
  const interval = useRef(refresh);
  const pending = useRef<Promise<Snapshot> | null>(null);

  useEffect(() => {
    let active = true;
    let timer: number;

    async function poll() {
      const started = performance.now();
      const request = pending.current ?? invoke<Snapshot>("sample");
      pending.current = request;
      try {
        const result = await request;
        if (active) {
          setSnapshot(result);
          setError(false);
        }
      } catch (reason) {
        if (active) {
          setError(true);
          console.error("Unable to refresh Sentinel metrics", reason);
        }
      } finally {
        if (pending.current === request) pending.current = null;
        if (active) {
          timer = window.setTimeout(poll, Math.max(250, interval.current - (performance.now() - started)));
        }
      }
    }

    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  function changeRefresh(value: string) {
    const next = parseRefresh(value);
    interval.current = next;
    setRefresh(next);
    try {
      localStorage.setItem(refreshKey, String(next));
    } catch (reason) {
      console.warn("Unable to save the refresh interval", reason);
    }
  }

  const network = snapshot?.network;
  const uptime = snapshot?.uptime;
  return (
    <main className="dashboard">
      <header className="dashboard__header">
        <div className="dashboard__brand">
          <img alt="" src="/sentinel.png" width="42" height="42" />
          <div><h1>Sentinel</h1><p>System monitor</p></div>
        </div>
        <div className="dashboard__settings">
          {uptime !== undefined && <span>Uptime {Math.floor(uptime / 3600)}h {Math.floor(uptime % 3600 / 60)}m</span>}
          <label>Refresh interval
            <select value={refresh} onChange={(event) => changeRefresh(event.target.value)}>
              {refreshIntervals.map((value) => <option key={value} value={value}>{value / 1000} s</option>)}
            </select>
          </label>
        </div>
      </header>
      {error && <p className="monitor-status" role="status">
        {snapshot ? "Refresh failed. Showing the last available measurements." : "Unable to read system metrics."} Retrying automatically.
      </p>}
      {!snapshot && !error && <p className="monitor-status" role="status">Collecting system metrics…</p>}
      <div className="stats-grid">
        <Metric label="CPU" percent={snapshot?.cpuUsage ?? null} detail="Total usage across logical processors" />
        <Metric label="Memory" percent={usagePercent(snapshot?.memory ?? null)} detail={capacityDetail(snapshot?.memory)} />
        <Metric label="System disk" percent={usagePercent(snapshot?.disk ?? null)} detail={capacityDetail(snapshot?.disk)} />
        <section className="stat-card">
          <h2>Network</h2>
          <dl className="network-rates">
            <div><dt>Download</dt><dd>{network ? `${formatBytes(network.receivedPerSecond)}/s` : "—"}</dd></div>
            <div><dt>Upload</dt><dd>{network ? `${formatBytes(network.transmittedPerSecond)}/s` : "—"}</dd></div>
          </dl>
        </section>
      </div>
      {snapshot && <ProcessList processes={snapshot.processes} />}
    </main>
  );
}
