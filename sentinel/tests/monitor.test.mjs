import assert from "node:assert/strict";
import test from "node:test";
import { parseRefresh, selectProcesses, usagePercent } from "../src/monitor.ts";

const processes = [
  { pid: 12, name: "Explorer", cpuUsage: 3, memoryUsage: 300, startTime: 1 },
  { pid: 2, name: "Terminal", cpuUsage: 8, memoryUsage: 100, startTime: 2 },
  { pid: 32, name: "Editor", cpuUsage: 8, memoryUsage: 200, startTime: 3 },
];

test("finds processes by name or PID across the full list", () => {
  assert.deepEqual(selectProcesses(processes, " exPl ", "name", true).map((row) => row.pid), [12]);
  assert.deepEqual(selectProcesses(processes, "32", "pid", true).map((row) => row.pid), [32]);
});

test("sorts by CPU, memory, name and PID without changing the snapshot", () => {
  assert.deepEqual(selectProcesses(processes, "", "cpuUsage", false).map((row) => row.pid), [2, 32, 12]);
  assert.deepEqual(selectProcesses(processes, "", "memoryUsage", true).map((row) => row.pid), [2, 32, 12]);
  assert.deepEqual(selectProcesses(processes, "", "name", true).map((row) => row.pid), [32, 12, 2]);
  assert.deepEqual(selectProcesses(processes, "", "pid", false).map((row) => row.pid), [32, 12, 2]);
  assert.deepEqual(processes.map((row) => row.pid), [12, 2, 32]);
});

test("handles missing capacity and invalid saved settings", () => {
  assert.equal(usagePercent(null), null);
  assert.equal(usagePercent({ total: 0, used: 0 }), null);
  assert.equal(usagePercent({ total: 400, used: 100 }), 25);
  for (const invalid of [null, "", "bogus", "1", "999999999"]) assert.equal(parseRefresh(invalid), 2000);
  assert.equal(parseRefresh("5000"), 5000);
});
