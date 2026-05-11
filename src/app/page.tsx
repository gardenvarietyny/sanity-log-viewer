"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface LogBody {
  duration: number;
  insertId: string;
  method: string;
  referer: string;
  remoteIp: string;
  requestSize: number;
  responseSize: number;
  status: number;
  url: string;
  userAgent: string;
}

interface LogEntry {
  timestamp: string;
  traceId: string;
  spanId: string;
  severityText: string;
  severityNumber: number;
  body: LogBody;
  attributes: {
    sanity: {
      projectId: string;
      dataset: string;
      domain: string;
      endpoint: string;
      groqQueryIdentifier: string;
      apiVersion: string;
      tags: string[];
      studioRequest: boolean;
    };
  };
  resource: {
    service: { name: string };
    sanity: { type: string; version: string };
  };
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function formatDuration(ms: number) {
  if (ms < 1000) return `${ms.toFixed(0)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function statusColor(status: number) {
  if (status >= 500) return "text-red-400";
  if (status >= 400) return "text-orange-400";
  if (status >= 300) return "text-yellow-400";
  return "text-green-400";
}

function ExpandedRow({ entry }: { entry: LogEntry }) {
  return (
    <tr>
      <td colSpan={9} className="px-0 py-0">
        <div className="bg-neutral-900 border-t border-b border-neutral-700 px-6 py-4">
          <div className="grid grid-cols-2 gap-6 text-xs">
            <div>
              <p className="text-neutral-500 uppercase tracking-wider mb-1 font-semibold">URL</p>
              <p className="text-neutral-200 break-all font-mono">{entry.body.url}</p>
            </div>
            <div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-neutral-500 uppercase tracking-wider mb-1 font-semibold">Trace ID</p>
                  <p className="text-neutral-400 font-mono">{entry.traceId}</p>
                </div>
                <div>
                  <p className="text-neutral-500 uppercase tracking-wider mb-1 font-semibold">Span ID</p>
                  <p className="text-neutral-400 font-mono">{entry.spanId}</p>
                </div>
                <div>
                  <p className="text-neutral-500 uppercase tracking-wider mb-1 font-semibold">Remote IP</p>
                  <p className="text-neutral-300 font-mono">{entry.body.remoteIp}</p>
                </div>
                <div>
                  <p className="text-neutral-500 uppercase tracking-wider mb-1 font-semibold">Insert ID</p>
                  <p className="text-neutral-400 font-mono">{entry.body.insertId}</p>
                </div>
                <div>
                  <p className="text-neutral-500 uppercase tracking-wider mb-1 font-semibold">Tags</p>
                  <p className="text-neutral-300">{entry.attributes.sanity.tags.join(", ") || "—"}</p>
                </div>
                <div>
                  <p className="text-neutral-500 uppercase tracking-wider mb-1 font-semibold">Studio Request</p>
                  <p className="text-neutral-300">{entry.attributes.sanity.studioRequest ? "Yes" : "No"}</p>
                </div>
              </div>
            </div>
            {entry.body.referer && (
              <div>
                <p className="text-neutral-500 uppercase tracking-wider mb-1 font-semibold">Referer</p>
                <p className="text-neutral-300 break-all">{entry.body.referer}</p>
              </div>
            )}
            <div>
              <p className="text-neutral-500 uppercase tracking-wider mb-1 font-semibold">User Agent</p>
              <p className="text-neutral-300 break-all">{entry.body.userAgent}</p>
            </div>
          </div>
          <details className="mt-4">
            <summary className="text-neutral-500 text-xs cursor-pointer hover:text-neutral-300">Raw JSON</summary>
            <pre className="mt-2 text-xs text-neutral-400 bg-black rounded p-3 overflow-auto max-h-64">
              {JSON.stringify(entry, null, 2)}
            </pre>
          </details>
        </div>
      </td>
    </tr>
  );
}

export default function Home() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(50);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/logs?limit=${limit}`)
      .then((r) => r.json())
      .then((data) => {
        setLogs(data.lines);
        setLoading(false);
      })
      .catch((e) => {
        setError(e.message);
        setLoading(false);
      });
  }, [limit]);

  function toggleRow(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 font-mono">
      <header className="border-b border-neutral-800 px-6 py-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-semibold text-white">Sanity Log Viewer</h1>
            <p className="text-xs text-neutral-500 mt-0.5">rose-logs.ndjson</p>
            <Link href="/analytics" className="text-xs text-indigo-400 hover:text-indigo-300 mt-1 inline-block transition-colors">
              Analytics →
            </Link>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-neutral-400 text-xs">Rows:</span>
            {[50, 100, 250, 500].map((n) => (
              <button
                key={n}
                onClick={() => setLimit(n)}
                className={`px-3 py-1 rounded text-xs border transition-colors cursor-pointer ${
                  limit === n
                    ? "bg-blue-600 border-blue-500 text-white"
                    : "border-neutral-700 text-neutral-400 hover:border-neutral-500 hover:text-neutral-200"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="overflow-x-auto">
        {loading && (
          <div className="flex items-center justify-center h-64 text-neutral-500">
            Loading {limit} log entries…
          </div>
        )}
        {error && (
          <div className="flex items-center justify-center h-64 text-red-400">
            Error: {error}
          </div>
        )}
        {!loading && !error && (
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-neutral-800 text-neutral-500 text-left uppercase tracking-wider">
                <th className="px-4 py-3 font-medium">Timestamp</th>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Domain</th>
                <th className="px-4 py-3 font-medium">Endpoint</th>
                <th className="px-4 py-3 font-medium">Dataset</th>
                <th className="px-4 py-3 font-medium">Duration</th>
                <th className="px-4 py-3 font-medium">Req Size</th>
                <th className="px-4 py-3 font-medium">Res Size</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((entry, i) => {
                const id = entry.body.insertId || `${i}`;
                const isExpanded = expanded.has(id);
                return (
                  <>
                    <tr
                      key={id}
                      onClick={() => toggleRow(id)}
                      className={`border-b border-neutral-800/50 cursor-pointer transition-colors ${
                        isExpanded
                          ? "bg-neutral-800"
                          : "hover:bg-neutral-900"
                      }`}
                    >
                      <td className="px-4 py-2.5 text-neutral-400 whitespace-nowrap">
                        {new Date(entry.timestamp).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="text-blue-400 font-semibold">{entry.body.method}</span>
                      </td>
                      <td className={`px-4 py-2.5 font-semibold ${statusColor(entry.body.status)}`}>
                        {entry.body.status}
                      </td>
                      <td className="px-4 py-2.5 text-purple-400">{entry.attributes.sanity.domain}</td>
                      <td className="px-4 py-2.5 text-cyan-400">{entry.attributes.sanity.endpoint}</td>
                      <td className="px-4 py-2.5 text-neutral-300">{entry.attributes.sanity.dataset}</td>
                      <td className="px-4 py-2.5 text-yellow-400 whitespace-nowrap">
                        {formatDuration(entry.body.duration)}
                      </td>
                      <td className="px-4 py-2.5 text-neutral-400 whitespace-nowrap">
                        {formatBytes(entry.body.requestSize)}
                      </td>
                      <td className="px-4 py-2.5 text-neutral-300 whitespace-nowrap">
                        {formatBytes(entry.body.responseSize)}
                      </td>
                    </tr>
                    {isExpanded && <ExpandedRow key={`${id}-expanded`} entry={entry} />}
                  </>
                );
              })}
            </tbody>
          </table>
        )}
      </main>
    </div>
  );
}
