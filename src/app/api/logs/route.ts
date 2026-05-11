import { NextRequest, NextResponse } from "next/server";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";

const LOG_FILE = path.join(process.cwd(), "rose-logs.ndjson");

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const limit = Math.min(parseInt(searchParams.get("limit") ?? "50", 10), 500);

  const lines: unknown[] = [];

  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(LOG_FILE, { encoding: "utf8" });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    rl.on("line", (line) => {
      if (!line.trim()) return;
      if (lines.length >= limit) {
        rl.close();
        stream.destroy();
        return;
      }
      try {
        lines.push(JSON.parse(line));
      } catch {
        // skip malformed lines
      }
    });

    rl.on("close", resolve);
    rl.on("error", reject);
    stream.on("error", reject);
  });

  return NextResponse.json({ lines, total: lines.length });
}
