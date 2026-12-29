import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { monitorResources } from "./monitor-resources.mjs";

const port = Number(process.argv[2]);
const rootProcessId = Number(process.argv[3]);
const soakMinutes = Number(process.argv[4]);
const reportPath = process.argv[5];
const screenshotPath = process.argv[6];
assert(Number.isInteger(port) && port > 0 && port <= 65535);
const endpoint = `http://127.0.0.1:${port}/json/list`;

async function until(check, timeout = 35_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(250);
  }
  throw new Error("Timed out waiting for the installed dashboard.");
}

const page = await until(async () => {
  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(1000) });
    return (await response.json()).find(({ type, url }) => type === "page" && url.startsWith("http://tauri.localhost"));
  } catch {
    return undefined;
  }
});

const socket = new WebSocket(page.webSocketDebuggerUrl);
await once(socket, "open", { signal: AbortSignal.timeout(5000) });
let nextId = 0;

async function sendCommand(method, params) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    function onMessage(event) {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      socket.removeEventListener("message", onMessage);
      clearTimeout(timeout);
      if (message.error) {
        reject(new Error(JSON.stringify(message.error)));
      } else {
        resolve(message.result);
      }
    }

    socket.addEventListener("message", onMessage);
    const timeout = setTimeout(() => {
      socket.removeEventListener("message", onMessage);
      reject(new Error(`${method} timed out`));
    }, 5000);
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const response = await sendCommand("Runtime.evaluate", { expression, returnByValue: true });
  if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
  return response.result.value;
}

function searchFor(query) {
  return evaluate(`(() => {
    const search = document.querySelector("input[type=search]");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, ${JSON.stringify(query)});
    search.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
}

try {
  await until(() => evaluate(`document.querySelectorAll("progress").length === 3
    && document.querySelector("tbody tr td:nth-child(2)") !== null`));
  const usableMetrics = await evaluate(`[...document.querySelectorAll("progress")].every(
    (metric) => Number.isFinite(metric.value) && metric.value >= 0 && metric.value <= 100
  )`);
  assert(usableMetrics);
  const windows = JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-Command", [
    "$ErrorActionPreference = 'Stop'",
    "$os = Get-CimInstance -ClassName Win32_OperatingSystem",
    "$drive = [IO.DriveInfo]::new($env:SystemDrive)",
    "$cpu = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Processor | Where-Object Name -eq '_Total'",
    "[ordered]@{ memory = 100 * (1 - $os.FreePhysicalMemory / $os.TotalVisibleMemorySize); disk = 100 * (1 - $drive.AvailableFreeSpace / $drive.TotalSize); cpu = $cpu.PercentProcessorTime } | ConvertTo-Json -Compress",
  ].join("; ")], { encoding: "utf8", timeout: 15000 }));
  const metrics = await evaluate(`Object.fromEntries([...document.querySelectorAll(".stat-card progress")]
    .map((metric) => [metric.getAttribute("aria-label"), Number(metric.getAttribute("value"))]))`);
  assert(Math.abs(metrics.Memory - windows.memory) <= 5, `Sentinel memory ${metrics.Memory}% vs Windows ${windows.memory}%`);
  assert(Math.abs(metrics["System disk"] - windows.disk) <= 0.2, `Sentinel disk ${metrics["System disk"]}% vs Windows ${windows.disk}%`);
  console.log(`Sentinel / Windows usage: CPU ${metrics.CPU.toFixed(1)}% / ${windows.cpu}%; memory ${metrics.Memory.toFixed(1)}% / ${windows.memory.toFixed(1)}%; disk ${metrics["System disk"].toFixed(1)}% / ${windows.disk.toFixed(1)}%.`);
  const network = await evaluate(`document.querySelector(".network-rates").textContent`);
  console.log("Network panel:", network);
  if (screenshotPath) {
    await searchFor("svchost");
    await until(() => evaluate(`document.querySelector("tbody tr td")?.textContent.toLowerCase() === "svchost.exe"`), 5000);
    const { data } = await sendCommand("Page.captureScreenshot", { format: "png" });
    await writeFile(screenshotPath, Buffer.from(data, "base64"));
  }
  await evaluate(`(() => {
    const search = document.querySelector("input[type=search]");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, "sentinel");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await until(() => evaluate(`[...document.querySelectorAll("tbody tr")].some(
    (row) => row.cells.length > 1 && row.cells[0].textContent.toLowerCase().startsWith("sentinel")
  ) && [...document.querySelectorAll("tbody tr")].every(
    (row) => row.cells[0].textContent.toLowerCase().includes("sentinel")
  )`), 5000);
  await evaluate(`(() => {
    const select = document.querySelector("select");
    select.value = "5000";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector("th:nth-child(2) button").click();
  })()`);
  assert(await evaluate(`document.querySelector("th:nth-child(2)").getAttribute("aria-sort") === "ascending"
    && localStorage.getItem("sentinel.refresh-ms") === "5000"`));

  const child = spawn("ping.exe", ["-n", "30", "127.0.0.1"], { stdio: "ignore", windowsHide: true });
  await once(child, "spawn", { signal: AbortSignal.timeout(5000) });
  try {
    await evaluate(`(() => {
      const search = document.querySelector("input[type=search]");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, "${child.pid}");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    const row = `[...document.querySelectorAll("tbody tr")].find(
      (row) => row.cells[1]?.textContent === "${child.pid}" && row.cells[0].textContent.toLowerCase() === "ping.exe"
    )`;
    await until(() => evaluate(`Boolean((${row})?.querySelector("button:not(:disabled)"))`), 12000);
    await evaluate(`(${row}).querySelector("button").click()`);
    await until(() => evaluate(`document.querySelector("dialog").open
      && document.querySelector("dialog").textContent.includes("PID ${child.pid}")`), 5000);
    if (screenshotPath) {
      const { data } = await sendCommand("Page.captureScreenshot", { format: "png" });
      await writeFile(screenshotPath.replace(/\.png$/i, "-termination.png"), Buffer.from(data, "base64"));
    }
    await evaluate(`document.querySelector("dialog .terminate-button").click()`);
    await until(() => child.exitCode !== null, 5000);
    assert.equal(child.exitCode, 1);
    await until(() => evaluate(`!document.querySelector("dialog").open`), 5000);
  } finally {
    if (child.exitCode === null) child.kill();
    await evaluate(`(() => {
      const select = document.querySelector("select");
      select.value = "2000";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
  }
  console.log("Process search, PID sorting, refresh settings, and ending an owned process passed.");
  if (soakMinutes > 0) {
    await searchFor("");
    await monitorResources(rootProcessId, soakMinutes, reportPath, evaluate);
  }
} finally {
  socket.close();
}
