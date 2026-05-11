import { NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import path from "path";

export async function POST(request: NextRequest) {
  const body = await request.json();

  const result = await runPython(body);
  return NextResponse.json(result);
}

function runPython(params: object): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const script = path.join(process.cwd(), "analytics.py");
    const proc = spawn("python3", [script], { cwd: process.cwd() });

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk) => { stdout += chunk; });
    proc.stderr.on("data", (chunk) => { stderr += chunk; });

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`analytics.py exited ${code}: ${stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error(`Failed to parse analytics output: ${stdout.slice(0, 200)}`));
      }
    });

    proc.stdin.write(JSON.stringify(params));
    proc.stdin.end();
  });
}
