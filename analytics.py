#!/usr/bin/env python3
"""
Dask-powered analytics for Sanity ndjson logs.
Reads params from stdin as JSON, writes results to stdout as JSON.

Supported operations:
  bandwidth_over_time  - total response bytes grouped by time bucket
  top_urls             - URLs ranked by total bandwidth or request count
  top_requests         - largest individual requests
  breakdown            - counts/bytes grouped by a field (domain, endpoint, dataset, method, status)
  summary              - high-level totals for the filtered window
"""

import sys
import json
import math
from datetime import datetime, timezone

import dask.bag as db
import dask.dataframe as dd
import pandas as pd


LOG_FILE = "rose-logs.ndjson"


def parse_line(line: str):
    try:
        r = json.loads(line)
        body = r.get("body", {})
        attrs = r.get("attributes", {}).get("sanity", {})
        return {
            "timestamp": r.get("timestamp", ""),
            "method": body.get("method", ""),
            "status": body.get("status", 0),
            "url": body.get("url", ""),
            "requestSize": body.get("requestSize", 0) or 0,
            "responseSize": body.get("responseSize", 0) or 0,
            "duration": body.get("duration", 0) or 0,
            "remoteIp": body.get("remoteIp", ""),
            "userAgent": body.get("userAgent", ""),
            "referer": body.get("referer", ""),
            "domain": attrs.get("domain", ""),
            "endpoint": attrs.get("endpoint", ""),
            "dataset": attrs.get("dataset", ""),
            "tags": ",".join(attrs.get("tags", [])),
            "studioRequest": attrs.get("studioRequest", False),
        }
    except Exception:
        return None


def load_df(time_from: str | None, time_to: str | None) -> pd.DataFrame:
    bag = db.read_text(LOG_FILE).map(parse_line).filter(lambda x: x is not None)
    df: pd.DataFrame = bag.to_dataframe().compute()

    df["timestamp"] = pd.to_datetime(df["timestamp"], utc=True, errors="coerce")
    df = df.dropna(subset=["timestamp"])
    df["requestSize"] = pd.to_numeric(df["requestSize"], errors="coerce").fillna(0).astype(int)
    df["responseSize"] = pd.to_numeric(df["responseSize"], errors="coerce").fillna(0).astype(int)
    df["duration"] = pd.to_numeric(df["duration"], errors="coerce").fillna(0)

    if time_from:
        df = df[df["timestamp"] >= pd.Timestamp(time_from, tz="UTC")]
    if time_to:
        df = df[df["timestamp"] <= pd.Timestamp(time_to, tz="UTC")]

    return df


def bucket_label(ts: pd.Timestamp, bucket: str) -> str:
    if bucket == "hour":
        return ts.strftime("%Y-%m-%dT%H:00:00Z")
    if bucket == "day":
        return ts.strftime("%Y-%m-%dT00:00:00Z")
    # 15-min
    m = (ts.minute // 15) * 15
    return ts.strftime(f"%Y-%m-%dT%H:{m:02d}:00Z")


def bandwidth_over_time(df: pd.DataFrame, params: dict) -> list:
    bucket = params.get("bucket", "hour")  # 15min | hour | day
    freq = {"15min": "15min", "hour": "h", "day": "D"}.get(bucket, "h")

    df2 = df.set_index("timestamp").sort_index()
    agg = df2.resample(freq).agg(
        totalResponseBytes=("responseSize", "sum"),
        totalRequestBytes=("requestSize", "sum"),
        requestCount=("url", "count"),
        avgDuration=("duration", "mean"),
    ).reset_index()

    result = []
    for _, row in agg.iterrows():
        result.append({
            "time": row["timestamp"].isoformat(),
            "totalResponseBytes": int(row["totalResponseBytes"]),
            "totalRequestBytes": int(row["totalRequestBytes"]),
            "requestCount": int(row["requestCount"]),
            "avgDuration": round(float(row["avgDuration"]), 2) if not math.isnan(row["avgDuration"]) else 0,
        })
    return result


def top_urls(df: pd.DataFrame, params: dict) -> list:
    limit = int(params.get("limit", 25))
    sort_by = params.get("sortBy", "responseSize")  # responseSize | count | requestSize | duration

    # Strip query strings for grouping unless caller wants full URLs
    group_col = "urlPath"
    df = df.copy()
    df[group_col] = df["url"].str.split("?").str[0]

    agg = df.groupby(group_col).agg(
        totalResponseBytes=("responseSize", "sum"),
        totalRequestBytes=("requestSize", "sum"),
        requestCount=("url", "count"),
        avgDuration=("duration", "mean"),
        p99Duration=("duration", lambda x: float(x.quantile(0.99))),
        exampleUrl=("url", "first"),
        endpoint=("endpoint", "first"),
        domain=("domain", "first"),
        dataset=("dataset", "first"),
    ).reset_index()

    sort_map = {
        "responseSize": "totalResponseBytes",
        "requestSize": "totalRequestBytes",
        "count": "requestCount",
        "duration": "avgDuration",
    }
    agg = agg.sort_values(sort_map.get(sort_by, "totalResponseBytes"), ascending=False).head(limit)

    result = []
    for _, row in agg.iterrows():
        result.append({
            "urlPath": row[group_col],
            "exampleUrl": row["exampleUrl"],
            "totalResponseBytes": int(row["totalResponseBytes"]),
            "totalRequestBytes": int(row["totalRequestBytes"]),
            "requestCount": int(row["requestCount"]),
            "avgDuration": round(float(row["avgDuration"]), 2) if not math.isnan(row["avgDuration"]) else 0,
            "p99Duration": round(float(row["p99Duration"]), 2) if not math.isnan(row["p99Duration"]) else 0,
            "endpoint": row["endpoint"],
            "domain": row["domain"],
            "dataset": row["dataset"],
        })
    return result


def top_requests(df: pd.DataFrame, params: dict) -> list:
    limit = int(params.get("limit", 50))
    sort_by = params.get("sortBy", "responseSize")  # responseSize | requestSize | duration

    sort_col = {
        "responseSize": "responseSize",
        "requestSize": "requestSize",
        "duration": "duration",
    }.get(sort_by, "responseSize")

    top = df.nlargest(limit, sort_col)

    result = []
    for _, row in top.iterrows():
        result.append({
            "timestamp": row["timestamp"].isoformat(),
            "method": row["method"],
            "status": int(row["status"]),
            "url": row["url"],
            "responseSize": int(row["responseSize"]),
            "requestSize": int(row["requestSize"]),
            "duration": round(float(row["duration"]), 2),
            "domain": row["domain"],
            "endpoint": row["endpoint"],
            "dataset": row["dataset"],
            "remoteIp": row["remoteIp"],
            "userAgent": row["userAgent"],
            "tags": row["tags"],
        })
    return result


def breakdown(df: pd.DataFrame, params: dict) -> list:
    field = params.get("field", "endpoint")  # domain | endpoint | dataset | method | status
    limit = int(params.get("limit", 20))

    agg = df.groupby(field).agg(
        totalResponseBytes=("responseSize", "sum"),
        totalRequestBytes=("requestSize", "sum"),
        requestCount=("url", "count"),
        avgDuration=("duration", "mean"),
    ).reset_index().sort_values("totalResponseBytes", ascending=False).head(limit)

    result = []
    for _, row in agg.iterrows():
        result.append({
            "label": str(row[field]),
            "totalResponseBytes": int(row["totalResponseBytes"]),
            "totalRequestBytes": int(row["totalRequestBytes"]),
            "requestCount": int(row["requestCount"]),
            "avgDuration": round(float(row["avgDuration"]), 2) if not math.isnan(row["avgDuration"]) else 0,
        })
    return result


def top_referrers(df: pd.DataFrame, params: dict) -> list:
    from urllib.parse import urlparse

    limit = int(params.get("limit", 25))
    # endpoint filter: "files" | "images" | "query" | "" (all)
    endpoint_filter = params.get("endpointFilter", "")
    group_by = params.get("groupBy", "path")  # "path" | "origin"

    sub = df[df["referer"].str.len() > 0].copy()
    if endpoint_filter:
        sub = sub[sub["endpoint"] == endpoint_filter]

    def extract(ref: str) -> str:
        try:
            p = urlparse(ref)
            if group_by == "origin":
                return p.scheme + "://" + p.netloc
            return p.netloc + (p.path.rstrip("/") or "/")
        except Exception:
            return ref

    sub["refererKey"] = sub["referer"].apply(extract)

    agg = sub.groupby("refererKey").agg(
        totalResponseBytes=("responseSize", "sum"),
        totalRequestBytes=("requestSize", "sum"),
        requestCount=("url", "count"),
        avgDuration=("duration", "mean"),
        endpointBreakdown=("endpoint", lambda x: x.value_counts().to_dict()),
    ).reset_index().sort_values("totalResponseBytes", ascending=False).head(limit)

    result = []
    for _, row in agg.iterrows():
        result.append({
            "referer": row["refererKey"],
            "totalResponseBytes": int(row["totalResponseBytes"]),
            "totalRequestBytes": int(row["totalRequestBytes"]),
            "requestCount": int(row["requestCount"]),
            "avgDuration": round(float(row["avgDuration"]), 2) if not math.isnan(row["avgDuration"]) else 0,
            "endpointBreakdown": {str(k): int(v) for k, v in row["endpointBreakdown"].items()},
        })
    return result


def summary(df: pd.DataFrame, _params: dict) -> dict:
    return {
        "totalRequests": int(len(df)),
        "totalResponseBytes": int(df["responseSize"].sum()),
        "totalRequestBytes": int(df["requestSize"].sum()),
        "avgDuration": round(float(df["duration"].mean()), 2) if len(df) > 0 else 0,
        "p99Duration": round(float(df["duration"].quantile(0.99)), 2) if len(df) > 0 else 0,
        "timeRange": {
            "from": df["timestamp"].min().isoformat() if len(df) > 0 else None,
            "to": df["timestamp"].max().isoformat() if len(df) > 0 else None,
        },
        "statusBreakdown": df.groupby("status").size().to_dict(),
    }


def main():
    params = json.loads(sys.stdin.read())
    operation = params.get("operation", "summary")
    time_from = params.get("timeFrom")
    time_to = params.get("timeTo")

    df = load_df(time_from, time_to)

    ops = {
        "bandwidth_over_time": bandwidth_over_time,
        "top_urls": top_urls,
        "top_requests": top_requests,
        "breakdown": breakdown,
        "top_referrers": top_referrers,
        "summary": summary,
    }

    fn = ops.get(operation)
    if fn is None:
        print(json.dumps({"error": f"Unknown operation: {operation}"}))
        sys.exit(1)

    result = fn(df, params)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
