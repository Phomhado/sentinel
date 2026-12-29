import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const resourceProbe = fileURLToPath(new URL("get-process-tree-usage.ps1", import.meta.url));
const sampleIntervalMs = 30_000;
const bytesPerMiB = 1024 ** 2;

function readResources(rootProcessId) {
  const raw = execFileSync("powershell.exe", [
    "-NoProfile", "-File", resourceProbe, "-RootProcessId", String(rootProcessId),
  ], { encoding: "utf8", timeout: 15_000 });
  return JSON.parse(raw);
}

export async function monitorResources(rootProcessId, minutes, reportPath, evaluate) {
  assert(Number.isInteger(rootProcessId) && rootProcessId > 0);
  assert(reportPath && reportPath !== "-", "A resource report path is required for soak testing.");
  await writeFile(reportPath, "");
  const start = performance.now();
  let previous;
  let initialUptime;

  while (true) {
    const elapsedMs = performance.now() - start;
    const probeStarted = performance.now();
    const dashboard = await evaluate(`({
      uptime: document.querySelector(".dashboard__settings span")?.textContent,
      metricCount: document.querySelectorAll("progress").length,
      errors: [...document.querySelectorAll(".dashboard > .monitor-status")].map((item) => item.textContent)
    })`);
    const responseMs = performance.now() - probeStarted;
    assert.equal(dashboard.metricCount, 3);
    assert.equal(dashboard.errors.length, 0, dashboard.errors.join(" | "));
    initialUptime ??= dashboard.uptime;

    const { logicalProcessors, processes } = readResources(rootProcessId);
    assert(processes.some((process) => process.id === rootProcessId), "Sentinel exited during the soak test.");
    assert(processes.length > 1, "The resource probe did not include the WebView process tree.");
    const privateMiB = processes.reduce((total, process) => total + process.privateBytes, 0) / bytesPerMiB;
    const workingSetMiB = processes.reduce((total, process) => total + process.workingSetBytes, 0) / bytesPerMiB;
    const id = (process) => `${process.id}:${process.started}`;
    let cpuPercent = null;
    if (previous) {
      const deltaMs = processes.reduce((total, process) => {
        const earlier = previous.counters.get(id(process));
        return earlier === undefined ? total : total + Math.max(0, process.cpuMs - earlier);
      }, 0);
      cpuPercent = 100 * deltaMs / (elapsedMs - previous.elapsedMs) / logicalProcessors;
    }
    previous = { elapsedMs, counters: new Map(processes.map((process) => [id(process), process.cpuMs])) };
    const sample = {
      elapsedSeconds: elapsedMs / 1000,
      processCount: processes.length,
      cpuPercent,
      privateMiB,
      workingSetMiB,
      responseMs,
      uptime: dashboard.uptime,
    };
    await appendFile(reportPath, JSON.stringify(sample) + "\n");
    console.log(`Soak: ${sample.elapsedSeconds.toFixed(0)} s | CPU ${cpuPercent?.toFixed(3) ?? "—"}% | private ${privateMiB.toFixed(1)} MiB | working set ${workingSetMiB.toFixed(1)} MiB | ${processes.length} processes`);

    if (elapsedMs >= minutes * 60_000) {
      if (minutes >= 2) assert.notEqual(dashboard.uptime, initialUptime, "The dashboard uptime did not advance.");
      break;
    }
    await delay(Math.min(sampleIntervalMs, minutes * 60_000 - elapsedMs));
  }
}
