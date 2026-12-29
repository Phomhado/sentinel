import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { formatBytes, selectProcesses } from "../monitor";
import type { ProcessInfo, SortKey } from "../monitor";
import "../styles/components/ProcessList.css";

const columns: ReadonlyArray<[SortKey, string]> = [
  ["name", "Process"], ["pid", "PID"], ["cpuUsage", "CPU"], ["memoryUsage", "Memory"],
];
const pageSize = 20;

export default function ProcessList({ processes }: { processes: ProcessInfo[] }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({ key: "cpuUsage", ascending: false });
  const [page, setPage] = useState(0);
  const [target, setTarget] = useState<{ process: ProcessInfo; identity: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const matches = useMemo(() => selectProcesses(processes, query, sort.key, sort.ascending), [processes, query, sort]);
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pages - 1);

  useEffect(() => {
    const modal = dialog.current;
    if (target && modal && !modal.open) modal.showModal();
  }, [target]);

  function changeSort(key: SortKey) {
    setSort((previous) => ({
      key,
      ascending: previous.key === key ? !previous.ascending : key === "name" || key === "pid",
    }));
    setPage(0);
  }

  async function requestTermination(process: ProcessInfo) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const identity = await invoke<string>("identify_process", { pid: process.pid, startTime: process.startTime });
      setTarget({ process, identity });
    } catch (error) {
      setMessage(typeof error === "string" ? error : "Unable to verify this process.");
    } finally {
      setBusy(false);
    }
  }

  async function terminate() {
    if (!target || busy) return;
    setBusy(true);
    try {
      await invoke("terminate_process", { pid: target.process.pid, identity: target.identity });
      setMessage(`Termination requested for ${target.process.name} (PID ${target.process.pid}).`);
    } catch (error) {
      setMessage(typeof error === "string" ? error : "Unable to terminate this process.");
    } finally {
      setBusy(false);
      dialog.current?.close();
    }
  }

  return (
    <section className="process-panel">
      <div className="process-toolbar">
        <h2>Processes <span>{matches.length} / {processes.length}</span></h2>
        <input aria-label="Search by process name or PID" type="search" placeholder="Search name or PID"
          value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
      </div>
      {message && <p className="monitor-status" role="status">{message}</p>}
      <div className="process-table">
        <table>
          <thead><tr>
            {columns.map(([key, label]) => (
              <th key={key} scope="col" aria-sort={sort.key === key ? sort.ascending ? "ascending" : "descending" : undefined}>
                <button type="button" onClick={() => changeSort(key)}>
                  {label}{sort.key === key && <span aria-hidden="true">{sort.ascending ? " ↑" : " ↓"}</span>}
                </button>
              </th>
            ))}
            <th scope="col">Action</th>
          </tr></thead>
          <tbody>
            {matches.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((process) => (
              <tr key={`${process.pid}-${process.startTime}`}>
                <td>{process.name || "Unknown"}</td>
                <td>{process.pid}</td>
                <td>{process.cpuUsage.toFixed(1)}%</td>
                <td>{formatBytes(process.memoryUsage)}</td>
                <td><button className="terminate-button" type="button" disabled={busy || !process.canTerminate}
                  aria-label={`End ${process.name || "process"} (PID ${process.pid})`}
                  onClick={() => void requestTermination(process)}>End</button></td>
              </tr>
            ))}
            {matches.length === 0 && <tr><td colSpan={5}>No matching processes.</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav className="pagination" aria-label="Process pages">
          <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
          <span>{currentPage + 1} / {pages}</span>
          <button type="button" disabled={currentPage + 1 === pages} onClick={() => setPage(currentPage + 1)}>Next</button>
        </nav>
      )}
      <dialog ref={dialog} aria-labelledby="terminate-title" onClose={() => setTarget(null)}
        onCancel={(event) => { if (busy) event.preventDefault(); }}>
        <h2 id="terminate-title">End process?</h2>
        <p>{target?.process.name || "Unknown process"} (PID {target?.process.pid}) may lose unsaved work.</p>
        <div className="dialog-actions">
          <button type="button" autoFocus disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="terminate-button" type="button" disabled={busy} onClick={() => void terminate()}>
            {busy ? "Ending…" : "End process"}
          </button>
        </div>
      </dialog>
    </section>
  );
}
