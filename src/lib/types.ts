export interface Summary {
  totalRequests: number;
  totalResponseBytes: number;
  totalRequestBytes: number;
  avgDuration: number;
  p99Duration: number;
  timeRange: { from: string | null; to: string | null };
  statusBreakdown: Record<string, number>;
}

export interface BandwidthPoint {
  time: string;
  totalResponseBytes: number;
  totalRequestBytes: number;
  requestCount: number;
  avgDuration: number;
}

export interface TopUrl {
  urlPath: string;
  exampleUrl: string;
  totalResponseBytes: number;
  totalRequestBytes: number;
  requestCount: number;
  avgDuration: number;
  p99Duration: number;
  endpoint: string;
  domain: string;
  dataset: string;
}

export interface TopRequest {
  timestamp: string;
  method: string;
  status: number;
  url: string;
  responseSize: number;
  requestSize: number;
  duration: number;
  domain: string;
  endpoint: string;
  dataset: string;
  remoteIp: string;
  userAgent: string;
  tags: string;
}

export interface BreakdownItem {
  label: string;
  totalResponseBytes: number;
  totalRequestBytes: number;
  requestCount: number;
  avgDuration: number;
}

export interface ReferrerItem {
  referer: string;
  totalResponseBytes: number;
  totalRequestBytes: number;
  requestCount: number;
  avgDuration: number;
  endpointBreakdown: Record<string, number>;
}
