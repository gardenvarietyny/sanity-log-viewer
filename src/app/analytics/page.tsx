"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  CartesianGrid,
} from "recharts";
import Link from "next/link";
import { formatBytes, formatCount, formatDuration, statusColor } from "@/lib/fmt";
import type {
  BandwidthPoint,
  BreakdownItem,
  ReferrerItem,
  Summary,
  TopRequest,
  TopUrl,
} from "@/lib/types";

// ─── constants ────────────────────────────────────────────────────────────────

const DOMAIN_COLORS: Record<string, string> = {
  cdn: "#818cf8",
  api: "#34d399",
  apicdn: "#fb923c",
  "": "#94a3b8",
};

const ENDPOINT_COLORS = [
  "#818cf8", "#34d399", "#fb923c", "#f472b6", "#facc15",
  "#38bdf8", "#a78bfa", "#4ade80", "#f87171", "#e879f9",
];

// ─── helpers ──────────────────────────────────────────────────────────────────

function callAnalytics(params: object): Promise<unknown> {
  return fetch("/api/analytics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  }).then((r) => r.json());
}

function tickBytes(v: number) {
  return formatBytes(v, 0);
}

function fmtAxisTime(iso: string, bucket: string) {
  const d = new Date(iso);
  if (bucket === "day") return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (bucket === "hour") return d.toLocaleTimeString("en-US", { month: "short", day: "numeric", hour: "numeric" });
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

// ─── sub-components ───────────────────────────────────────────────────────────

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-lg px-5 py-4">
      <p className="text-neutral-500 text-xs uppercase tracking-wider mb-1">{label}</p>
      <p className="text-white text-2xl font-semibold font-mono">{value}</p>
      {sub && <p className="text-neutral-500 text-xs mt-1">{sub}</p>}
    </div>
  );
}

function SectionHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-white font-semibold text-sm">{title}</h2>
      {description && <p className="text-neutral-500 text-xs mt-0.5">{description}</p>}
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center h-40 text-neutral-600 text-xs">{label}</div>
  );
}

// ─── bandwidth chart ──────────────────────────────────────────────────────────

function BandwidthChart({
  data,
  bucket,
  metric,
}: {
  data: BandwidthPoint[];
  bucket: string;
  metric: "responseBytes" | "requestCount";
}) {
  const key = metric === "responseBytes" ? "totalResponseBytes" : "requestCount";
  const color = metric === "responseBytes" ? "#818cf8" : "#34d399";

  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={color} stopOpacity={0.3} />
            <stop offset="95%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
        <XAxis
          dataKey="time"
          tickFormatter={(v) => fmtAxisTime(v, bucket)}
          tick={{ fill: "#737373", fontSize: 10 }}
          axisLine={false}
          tickLine={false}
          interval="preserveStartEnd"
        />
        <YAxis
          tickFormatter={metric === "responseBytes" ? tickBytes : formatCount}
          tick={{ fill: "#737373", fontSize: 10 }}
          axisLine={false}
          tickLine={false}
          width={64}
        />
        <Tooltip
          contentStyle={{ background: "#171717", border: "1px solid #404040", borderRadius: 6, fontSize: 11 }}
          labelFormatter={(v) => new Date(v as string).toLocaleString()}
          formatter={(v) =>
            metric === "responseBytes" ? formatBytes(Number(v)) : formatCount(Number(v))
          }
        />
        <Area
          type="monotone"
          dataKey={key}
          stroke={color}
          strokeWidth={1.5}
          fill="url(#grad)"
          dot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// ─── breakdown bar chart ──────────────────────────────────────────────────────

function BreakdownChart({ data }: { data: BreakdownItem[] }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
        <XAxis
          type="number"
          tickFormatter={tickBytes}
          tick={{ fill: "#737373", fontSize: 10 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          type="category"
          dataKey="label"
          tick={{ fill: "#a3a3a3", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          width={80}
        />
        <Tooltip
          contentStyle={{ background: "#171717", border: "1px solid #404040", borderRadius: 6, fontSize: 11 }}
          formatter={(v, _name, entry) => [
            `${formatBytes(Number(v))} · ${formatCount((entry as { payload: { requestCount: number } }).payload.requestCount)} reqs`,
            "Response bytes",
          ]}
        />
        <Bar dataKey="totalResponseBytes" radius={[0, 3, 3, 0]}>
          {data.map((_entry, i) => (
            <Cell key={i} fill={ENDPOINT_COLORS[i % ENDPOINT_COLORS.length]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// ─── top URLs table ───────────────────────────────────────────────────────────

function TopUrlsTable({
  data,
  sortBy,
  onSortChange,
}: {
  data: TopUrl[];
  sortBy: string;
  onSortChange: (s: string) => void;
}) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const cols: { key: string; label: string; align?: string }[] = [
    { key: "responseSize", label: "Response BW" },
    { key: "count", label: "Requests" },
    { key: "requestSize", label: "Request BW" },
    { key: "duration", label: "Avg Duration" },
  ];

  return (
    <div className="overflow-x-auto">
      <div className="flex gap-2 mb-3 text-xs">
        <span className="text-neutral-500">Sort by:</span>
        {cols.map((c) => (
          <button
            key={c.key}
            onClick={() => onSortChange(c.key)}
            className={`px-2 py-0.5 rounded border transition-colors cursor-pointer ${
              sortBy === c.key
                ? "bg-indigo-600 border-indigo-500 text-white"
                : "border-neutral-700 text-neutral-400 hover:border-neutral-500"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="border-b border-neutral-800 text-neutral-500 text-left uppercase tracking-wider">
            <th className="px-3 py-2 font-medium">URL Path</th>
            <th className="px-3 py-2 font-medium text-right">Res Bytes</th>
            <th className="px-3 py-2 font-medium text-right">Requests</th>
            <th className="px-3 py-2 font-medium text-right">Avg/req</th>
            <th className="px-3 py-2 font-medium text-right">Avg Dur</th>
            <th className="px-3 py-2 font-medium text-right">P99 Dur</th>
            <th className="px-3 py-2 font-medium">Domain</th>
            <th className="px-3 py-2 font-medium">Endpoint</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row, i) => {
            const isExpanded = expanded.has(i);
            const avgPerReq = row.requestCount > 0 ? row.totalResponseBytes / row.requestCount : 0;
            return (
              <>
                <tr
                  key={i}
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(i)) next.delete(i);
                      else next.add(i);
                      return next;
                    })
                  }
                  className={`border-b border-neutral-800/50 cursor-pointer transition-colors ${
                    isExpanded ? "bg-neutral-800" : "hover:bg-neutral-900"
                  }`}
                >
                  <td className="px-3 py-2.5 max-w-xs">
                    <span className="text-neutral-200 truncate block font-mono text-[11px]">
                      {row.urlPath}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right text-indigo-400 font-semibold">
                    {formatBytes(row.totalResponseBytes)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-neutral-300">
                    {formatCount(row.requestCount)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-neutral-400">
                    {formatBytes(avgPerReq)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-yellow-400">
                    {formatDuration(row.avgDuration)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-neutral-400">
                    {formatDuration(row.p99Duration)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span style={{ color: DOMAIN_COLORS[row.domain] ?? "#94a3b8" }}>
                      {row.domain}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-cyan-400">{row.endpoint}</td>
                </tr>
                {isExpanded && (
                  <tr key={`${i}-exp`}>
                    <td colSpan={8} className="px-0 py-0">
                      <div className="bg-neutral-900 border-t border-b border-neutral-700 px-4 py-3 text-xs">
                        <p className="text-neutral-500 uppercase tracking-wider mb-1">Full example URL</p>
                        <p className="text-neutral-300 font-mono break-all">{row.exampleUrl}</p>
                        <div className="grid grid-cols-3 gap-4 mt-3">
                          <div>
                            <p className="text-neutral-500 uppercase tracking-wider mb-0.5">Dataset</p>
                            <p className="text-neutral-300">{row.dataset || "—"}</p>
                          </div>
                          <div>
                            <p className="text-neutral-500 uppercase tracking-wider mb-0.5">Total req bytes</p>
                            <p className="text-neutral-300">{formatBytes(row.totalRequestBytes)}</p>
                          </div>
                          <div>
                            <p className="text-neutral-500 uppercase tracking-wider mb-0.5">Avg bytes/req</p>
                            <p className="text-neutral-300">{formatBytes(avgPerReq)}</p>
                          </div>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─── top requests table ───────────────────────────────────────────────────────

function TopRequestsTable({
  data,
  sortBy,
  onSortChange,
}: {
  data: TopRequest[];
  sortBy: string;
  onSortChange: (s: string) => void;
}) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  return (
    <div className="overflow-x-auto">
      <div className="flex gap-2 mb-3 text-xs">
        <span className="text-neutral-500">Sort by:</span>
        {["responseSize", "requestSize", "duration"].map((k) => (
          <button
            key={k}
            onClick={() => onSortChange(k)}
            className={`px-2 py-0.5 rounded border transition-colors cursor-pointer ${
              sortBy === k
                ? "bg-indigo-600 border-indigo-500 text-white"
                : "border-neutral-700 text-neutral-400 hover:border-neutral-500"
            }`}
          >
            {k === "responseSize" ? "Res Size" : k === "requestSize" ? "Req Size" : "Duration"}
          </button>
        ))}
      </div>
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="border-b border-neutral-800 text-neutral-500 text-left uppercase tracking-wider">
            <th className="px-3 py-2 font-medium">Timestamp</th>
            <th className="px-3 py-2 font-medium">Method</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Domain</th>
            <th className="px-3 py-2 font-medium">Endpoint</th>
            <th className="px-3 py-2 font-medium text-right">Res Size</th>
            <th className="px-3 py-2 font-medium text-right">Duration</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row, i) => {
            const isExpanded = expanded.has(i);
            return (
              <>
                <tr
                  key={i}
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(i)) next.delete(i);
                      else next.add(i);
                      return next;
                    })
                  }
                  className={`border-b border-neutral-800/50 cursor-pointer transition-colors ${
                    isExpanded ? "bg-neutral-800" : "hover:bg-neutral-900"
                  }`}
                >
                  <td className="px-3 py-2.5 text-neutral-400 whitespace-nowrap">
                    {new Date(row.timestamp).toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 text-blue-400 font-semibold">{row.method}</td>
                  <td className={`px-3 py-2.5 font-semibold ${statusColor(row.status)}`}>
                    {row.status}
                  </td>
                  <td className="px-3 py-2.5" style={{ color: DOMAIN_COLORS[row.domain] ?? "#94a3b8" }}>
                    {row.domain}
                  </td>
                  <td className="px-3 py-2.5 text-cyan-400">{row.endpoint}</td>
                  <td className="px-3 py-2.5 text-right text-indigo-400 font-semibold">
                    {formatBytes(row.responseSize)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-yellow-400">
                    {formatDuration(row.duration)}
                  </td>
                </tr>
                {isExpanded && (
                  <tr key={`${i}-exp`}>
                    <td colSpan={7} className="px-0 py-0">
                      <div className="bg-neutral-900 border-t border-b border-neutral-700 px-4 py-3 text-xs">
                        <p className="text-neutral-500 uppercase tracking-wider mb-1">URL</p>
                        <p className="text-neutral-300 font-mono break-all">{row.url}</p>
                        <div className="grid grid-cols-4 gap-4 mt-3">
                          <div>
                            <p className="text-neutral-500 uppercase tracking-wider mb-0.5">Dataset</p>
                            <p className="text-neutral-300">{row.dataset || "—"}</p>
                          </div>
                          <div>
                            <p className="text-neutral-500 uppercase tracking-wider mb-0.5">Req Size</p>
                            <p className="text-neutral-300">{formatBytes(row.requestSize)}</p>
                          </div>
                          <div>
                            <p className="text-neutral-500 uppercase tracking-wider mb-0.5">Remote IP</p>
                            <p className="text-neutral-300 font-mono">{row.remoteIp}</p>
                          </div>
                          <div>
                            <p className="text-neutral-500 uppercase tracking-wider mb-0.5">Tags</p>
                            <p className="text-neutral-300">{row.tags || "—"}</p>
                          </div>
                        </div>
                        <div className="mt-3">
                          <p className="text-neutral-500 uppercase tracking-wider mb-0.5">User Agent</p>
                          <p className="text-neutral-400 break-all">{row.userAgent}</p>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─── top referrers table ──────────────────────────────────────────────────────

const ENDPOINT_TAG_COLORS: Record<string, string> = {
  files: "#818cf8",
  images: "#34d399",
  query: "#fb923c",
  live: "#f472b6",
  listen: "#facc15",
};

function TopReferrersTable({ data, totalBytes }: { data: ReferrerItem[]; totalBytes: number }) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  return (
    <table className="w-full text-xs border-collapse">
      <thead>
        <tr className="border-b border-neutral-800 text-neutral-500 text-left uppercase tracking-wider">
          <th className="px-3 py-2 font-medium">Referrer</th>
          <th className="px-3 py-2 font-medium text-right">Res Bytes</th>
          <th className="px-3 py-2 font-medium text-right">% Total</th>
          <th className="px-3 py-2 font-medium text-right">Requests</th>
          <th className="px-3 py-2 font-medium text-right">Avg Dur</th>
          <th className="px-3 py-2 font-medium">Endpoints</th>
        </tr>
      </thead>
      <tbody>
        {data.map((row, i) => {
          const isExpanded = expanded.has(i);
          const pct = totalBytes > 0 ? ((row.totalResponseBytes / totalBytes) * 100).toFixed(1) : "0";
          const topEndpoints = Object.entries(row.endpointBreakdown)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4);
          return (
            <>
              <tr
                key={i}
                onClick={() =>
                  setExpanded((prev) => {
                    const next = new Set(prev);
                    if (next.has(i)) next.delete(i);
                    else next.add(i);
                    return next;
                  })
                }
                className={`border-b border-neutral-800/50 cursor-pointer transition-colors ${
                  isExpanded ? "bg-neutral-800" : "hover:bg-neutral-900"
                }`}
              >
                <td className="px-3 py-2.5 max-w-xs">
                  <span className="text-neutral-200 font-mono text-[11px] truncate block">{row.referer}</span>
                </td>
                <td className="px-3 py-2.5 text-right text-indigo-400 font-semibold">
                  {formatBytes(row.totalResponseBytes)}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <div className="w-16 h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-500 rounded-full"
                        style={{ width: `${Math.min(parseFloat(pct), 100)}%` }}
                      />
                    </div>
                    <span className="text-neutral-400 w-10 text-right">{pct}%</span>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right text-neutral-300">{formatCount(row.requestCount)}</td>
                <td className="px-3 py-2.5 text-right text-yellow-400">{formatDuration(row.avgDuration)}</td>
                <td className="px-3 py-2.5">
                  <div className="flex gap-1 flex-wrap">
                    {topEndpoints.map(([ep, count]) => (
                      <span
                        key={ep}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                        style={{
                          background: (ENDPOINT_TAG_COLORS[ep] ?? "#94a3b8") + "22",
                          color: ENDPOINT_TAG_COLORS[ep] ?? "#94a3b8",
                          border: `1px solid ${(ENDPOINT_TAG_COLORS[ep] ?? "#94a3b8")}44`,
                        }}
                      >
                        {ep} {formatCount(count)}
                      </span>
                    ))}
                  </div>
                </td>
              </tr>
              {isExpanded && (
                <tr key={`${i}-exp`}>
                  <td colSpan={6} className="px-0 py-0">
                    <div className="bg-neutral-900 border-t border-b border-neutral-700 px-4 py-3 text-xs">
                      <p className="text-neutral-500 uppercase tracking-wider mb-2">All endpoints</p>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(row.endpointBreakdown)
                          .sort((a, b) => b[1] - a[1])
                          .map(([ep, count]) => (
                            <div key={ep} className="flex items-center gap-1.5">
                              <span style={{ color: ENDPOINT_TAG_COLORS[ep] ?? "#94a3b8" }}>{ep || "—"}</span>
                              <span className="text-neutral-400">{formatCount(count)} reqs</span>
                            </div>
                          ))}
                      </div>
                      <div className="grid grid-cols-3 gap-4 mt-3">
                        <div>
                          <p className="text-neutral-500 uppercase tracking-wider mb-0.5">Total request bytes</p>
                          <p className="text-neutral-300">{formatBytes(row.totalRequestBytes)}</p>
                        </div>
                        <div>
                          <p className="text-neutral-500 uppercase tracking-wider mb-0.5">Avg bytes/req</p>
                          <p className="text-neutral-300">
                            {formatBytes(row.requestCount > 0 ? row.totalResponseBytes / row.requestCount : 0)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>
              )}
            </>
          );
        })}
      </tbody>
    </table>
  );
}

// ─── main page ────────────────────────────────────────────────────────────────

type Bucket = "15min" | "hour" | "day";
type BreakdownField = "domain" | "endpoint" | "dataset" | "method";

export default function AnalyticsPage() {
  // time range
  const [timeFrom, setTimeFrom] = useState("");
  const [timeTo, setTimeTo] = useState("");
  const [bucket, setBucket] = useState<Bucket>("hour");

  // data
  const [summary, setSummary] = useState<Summary | null>(null);
  const [bandwidth, setBandwidth] = useState<BandwidthPoint[]>([]);
  const [topUrls, setTopUrls] = useState<TopUrl[]>([]);
  const [topRequests, setTopRequests] = useState<TopRequest[]>([]);
  const [breakdownData, setBreakdownData] = useState<BreakdownItem[]>([]);
  const [referrers, setReferrers] = useState<ReferrerItem[]>([]);

  // controls
  const [bandwidthMetric, setBandwidthMetric] = useState<"responseBytes" | "requestCount">("responseBytes");
  const [urlSortBy, setUrlSortBy] = useState("responseSize");
  const [reqSortBy, setReqSortBy] = useState("responseSize");
  const [breakdownField, setBreakdownField] = useState<BreakdownField>("endpoint");
  const [refEndpointFilter, setRefEndpointFilter] = useState("");
  const [refGroupBy, setRefGroupBy] = useState<"path" | "origin">("path");

  // loading states
  const [loading, setLoading] = useState({
    summary: false,
    bandwidth: false,
    topUrls: false,
    topRequests: false,
    breakdown: false,
    referrers: false,
  });

  const abortRef = useRef<AbortController | null>(null);

  const timeParams = useCallback(
    () => ({
      ...(timeFrom ? { timeFrom } : {}),
      ...(timeTo ? { timeTo } : {}),
    }),
    [timeFrom, timeTo]
  );

  const fetchAll = useCallback(() => {
    const tp = timeParams();
    setLoading({ summary: true, bandwidth: true, topUrls: true, topRequests: true, breakdown: true, referrers: true });

    callAnalytics({ operation: "summary", ...tp }).then((d) => {
      setSummary(d as Summary);
      setLoading((p) => ({ ...p, summary: false }));
    });

    callAnalytics({ operation: "bandwidth_over_time", bucket, ...tp }).then((d) => {
      setBandwidth(d as BandwidthPoint[]);
      setLoading((p) => ({ ...p, bandwidth: false }));
    });

    callAnalytics({ operation: "top_urls", sortBy: urlSortBy, limit: 25, ...tp }).then((d) => {
      setTopUrls(d as TopUrl[]);
      setLoading((p) => ({ ...p, topUrls: false }));
    });

    callAnalytics({ operation: "top_requests", sortBy: reqSortBy, limit: 50, ...tp }).then((d) => {
      setTopRequests(d as TopRequest[]);
      setLoading((p) => ({ ...p, topRequests: false }));
    });

    callAnalytics({ operation: "breakdown", field: breakdownField, limit: 12, ...tp }).then((d) => {
      setBreakdownData(d as BreakdownItem[]);
      setLoading((p) => ({ ...p, breakdown: false }));
    });

    callAnalytics({ operation: "top_referrers", limit: 25, groupBy: refGroupBy, endpointFilter: refEndpointFilter, ...tp }).then((d) => {
      setReferrers(d as ReferrerItem[]);
      setLoading((p) => ({ ...p, referrers: false }));
    });
  }, [timeParams, bucket, urlSortBy, reqSortBy, breakdownField, refGroupBy, refEndpointFilter]);

  // initial load
  useEffect(() => {
    fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // re-fetch top URLs when sort changes
  useEffect(() => {
    const tp = timeParams();
    setLoading((p) => ({ ...p, topUrls: true }));
    callAnalytics({ operation: "top_urls", sortBy: urlSortBy, limit: 25, ...tp }).then((d) => {
      setTopUrls(d as TopUrl[]);
      setLoading((p) => ({ ...p, topUrls: false }));
    });
  }, [urlSortBy, timeParams]);

  // re-fetch top requests when sort changes
  useEffect(() => {
    const tp = timeParams();
    setLoading((p) => ({ ...p, topRequests: true }));
    callAnalytics({ operation: "top_requests", sortBy: reqSortBy, limit: 50, ...tp }).then((d) => {
      setTopRequests(d as TopRequest[]);
      setLoading((p) => ({ ...p, topRequests: false }));
    });
  }, [reqSortBy, timeParams]);

  // re-fetch breakdown when field changes
  useEffect(() => {
    const tp = timeParams();
    setLoading((p) => ({ ...p, breakdown: true }));
    callAnalytics({ operation: "breakdown", field: breakdownField, limit: 12, ...tp }).then((d) => {
      setBreakdownData(d as BreakdownItem[]);
      setLoading((p) => ({ ...p, breakdown: false }));
    });
  }, [breakdownField, timeParams]);

  // re-fetch bandwidth when bucket changes
  useEffect(() => {
    const tp = timeParams();
    setLoading((p) => ({ ...p, bandwidth: true }));
    callAnalytics({ operation: "bandwidth_over_time", bucket, ...tp }).then((d) => {
      setBandwidth(d as BandwidthPoint[]);
      setLoading((p) => ({ ...p, bandwidth: false }));
    });
  }, [bucket, timeParams]);

  // re-fetch referrers when filter/grouping changes
  useEffect(() => {
    const tp = timeParams();
    setLoading((p) => ({ ...p, referrers: true }));
    callAnalytics({ operation: "top_referrers", limit: 25, groupBy: refGroupBy, endpointFilter: refEndpointFilter, ...tp }).then((d) => {
      setReferrers(d as ReferrerItem[]);
      setLoading((p) => ({ ...p, referrers: false }));
    });
  }, [refGroupBy, refEndpointFilter, timeParams]);

  const anyLoading = Object.values(loading).some(Boolean);

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 font-mono">
      {/* header */}
      <header className="border-b border-neutral-800 px-6 py-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-4">
            <Link href="/" className="text-neutral-500 hover:text-neutral-300 text-xs transition-colors">
              ← Viewer
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-white">Analytics</h1>
              <p className="text-xs text-neutral-500">rose-logs.ndjson</p>
            </div>
          </div>

          {/* filters */}
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <div className="flex items-center gap-2">
              <label className="text-neutral-500">From</label>
              <input
                type="datetime-local"
                value={timeFrom}
                onChange={(e) => setTimeFrom(e.target.value)}
                className="bg-neutral-900 border border-neutral-700 rounded px-2 py-1 text-neutral-300 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div className="flex items-center gap-2">
              <label className="text-neutral-500">To</label>
              <input
                type="datetime-local"
                value={timeTo}
                onChange={(e) => setTimeTo(e.target.value)}
                className="bg-neutral-900 border border-neutral-700 rounded px-2 py-1 text-neutral-300 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <button
              onClick={fetchAll}
              disabled={anyLoading}
              className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded transition-colors cursor-pointer"
            >
              {anyLoading ? "Loading…" : "Apply"}
            </button>
            {(timeFrom || timeTo) && (
              <button
                onClick={() => { setTimeFrom(""); setTimeTo(""); }}
                className="px-3 py-1.5 border border-neutral-700 text-neutral-400 hover:text-neutral-200 rounded transition-colors cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="px-6 py-6 space-y-8 max-w-screen-2xl mx-auto">

        {/* summary cards */}
        {loading.summary ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="bg-neutral-900 border border-neutral-800 rounded-lg px-5 py-4 h-20 animate-pulse" />
            ))}
          </div>
        ) : summary && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard
              label="Total Requests"
              value={formatCount(summary.totalRequests)}
              sub={summary.timeRange.from ? `${new Date(summary.timeRange.from).toLocaleDateString()} – ${new Date(summary.timeRange.to!).toLocaleDateString()}` : undefined}
            />
            <StatCard
              label="Total Response BW"
              value={formatBytes(summary.totalResponseBytes)}
              sub={`avg ${formatBytes(summary.totalResponseBytes / summary.totalRequests)}/req`}
            />
            <StatCard
              label="Avg Duration"
              value={formatDuration(summary.avgDuration)}
              sub={`P99 ${formatDuration(summary.p99Duration)}`}
            />
            <StatCard
              label="Total Request BW"
              value={formatBytes(summary.totalRequestBytes)}
              sub={`avg ${formatBytes(summary.totalRequestBytes / summary.totalRequests)}/req`}
            />
          </div>
        )}

        {/* bandwidth over time */}
        <section className="bg-neutral-900 border border-neutral-800 rounded-lg p-5">
          <div className="flex items-start justify-between mb-4 gap-4 flex-wrap">
            <SectionHeader
              title="Bandwidth Over Time"
              description="Total response bytes or request count per time bucket"
            />
            <div className="flex items-center gap-2 text-xs flex-wrap">
              <div className="flex gap-1">
                {(["responseBytes", "requestCount"] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setBandwidthMetric(m)}
                    className={`px-2 py-1 rounded border transition-colors cursor-pointer ${
                      bandwidthMetric === m
                        ? "bg-indigo-600 border-indigo-500 text-white"
                        : "border-neutral-700 text-neutral-400 hover:border-neutral-500"
                    }`}
                  >
                    {m === "responseBytes" ? "Response BW" : "Request Count"}
                  </button>
                ))}
              </div>
              <div className="flex gap-1">
                {(["15min", "hour", "day"] as const).map((b) => (
                  <button
                    key={b}
                    onClick={() => setBucket(b)}
                    className={`px-2 py-1 rounded border transition-colors cursor-pointer ${
                      bucket === b
                        ? "bg-neutral-700 border-neutral-600 text-white"
                        : "border-neutral-800 text-neutral-500 hover:border-neutral-600"
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {loading.bandwidth ? <Loading label="Loading bandwidth data…" /> : (
            <BandwidthChart data={bandwidth} bucket={bucket} metric={bandwidthMetric} />
          )}
        </section>

        {/* breakdown + top URLs side-by-side */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* breakdown */}
          <section className="bg-neutral-900 border border-neutral-800 rounded-lg p-5">
            <div className="flex items-start justify-between mb-4 gap-2 flex-wrap">
              <SectionHeader title="Breakdown" description="Bytes by dimension" />
              <div className="flex gap-1 text-xs flex-wrap">
                {(["domain", "endpoint", "dataset", "method"] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setBreakdownField(f)}
                    className={`px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                      breakdownField === f
                        ? "bg-indigo-600 border-indigo-500 text-white"
                        : "border-neutral-700 text-neutral-400 hover:border-neutral-500"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
            {loading.breakdown ? <Loading label="Loading…" /> : (
              <>
                <BreakdownChart data={breakdownData} />
                <table className="w-full text-xs mt-4 border-collapse">
                  <thead>
                    <tr className="text-neutral-500 text-left border-b border-neutral-800">
                      <th className="py-1.5 font-medium">{breakdownField}</th>
                      <th className="py-1.5 text-right font-medium">Bytes</th>
                      <th className="py-1.5 text-right font-medium">Reqs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdownData.map((row, i) => (
                      <tr key={i} className="border-b border-neutral-800/50">
                        <td className="py-1.5 pr-2">
                          <span style={{ color: ENDPOINT_COLORS[i % ENDPOINT_COLORS.length] }}>
                            {row.label || "—"}
                          </span>
                        </td>
                        <td className="py-1.5 text-right text-neutral-300">{formatBytes(row.totalResponseBytes)}</td>
                        <td className="py-1.5 text-right text-neutral-400">{formatCount(row.requestCount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>

          {/* top URLs */}
          <section className="bg-neutral-900 border border-neutral-800 rounded-lg p-5 lg:col-span-2">
            <SectionHeader title="Top URL Paths by Bandwidth" description="Grouped by path (query strings stripped) · click to expand" />
            {loading.topUrls ? <Loading label="Loading top URLs…" /> : (
              <TopUrlsTable data={topUrls} sortBy={urlSortBy} onSortChange={setUrlSortBy} />
            )}
          </section>
        </div>

        {/* top referrers */}
        <section className="bg-neutral-900 border border-neutral-800 rounded-lg p-5">
          <div className="flex items-start justify-between mb-4 gap-4 flex-wrap">
            <div>
              <SectionHeader
                title="Top Referrers"
                description="Which pages or origins triggered the most bandwidth · 32% of requests carry a Referer header"
              />
            </div>
            <div className="flex items-center gap-2 text-xs flex-wrap">
              <span className="text-neutral-500">Filter endpoint:</span>
              {["", "files", "images", "query", "live"].map((ep) => (
                <button
                  key={ep}
                  onClick={() => setRefEndpointFilter(ep)}
                  className={`px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                    refEndpointFilter === ep
                      ? "bg-indigo-600 border-indigo-500 text-white"
                      : "border-neutral-700 text-neutral-400 hover:border-neutral-500"
                  }`}
                >
                  {ep || "all"}
                </button>
              ))}
              <span className="text-neutral-700">|</span>
              <span className="text-neutral-500">Group:</span>
              {(["path", "origin"] as const).map((g) => (
                <button
                  key={g}
                  onClick={() => setRefGroupBy(g)}
                  className={`px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                    refGroupBy === g
                      ? "bg-neutral-700 border-neutral-600 text-white"
                      : "border-neutral-800 text-neutral-500 hover:border-neutral-600"
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
          {loading.referrers ? <Loading label="Loading referrers…" /> : (
            <TopReferrersTable
              data={referrers}
              totalBytes={summary?.totalResponseBytes ?? 0}
            />
          )}
        </section>

        {/* largest individual requests */}
        <section className="bg-neutral-900 border border-neutral-800 rounded-lg p-5">
          <SectionHeader
            title="Largest Individual Requests"
            description="Top 50 single requests by size or duration · click to expand"
          />
          {loading.topRequests ? <Loading label="Loading top requests…" /> : (
            <TopRequestsTable data={topRequests} sortBy={reqSortBy} onSortChange={setReqSortBy} />
          )}
        </section>

      </div>
    </div>
  );
}
