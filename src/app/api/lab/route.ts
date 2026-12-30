import { NextRequest, NextResponse } from "next/server";
import { BACKEND_URL, getInternalBackendHeaders } from "@/lib/backend";
import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("mode") || "impulse";
  const symbols = searchParams.get("symbols") || "VAKBN,ISCTR,GARAN,AKBNK,YKBNK,THYAO,ASELS,TUPRS";
  const interval = searchParams.get("interval") || "1h";
  const suite = searchParams.get("suite") || "pu30";
  const viopOnly = searchParams.get("viop_only") || "false";
  if (mode === "pytest" && process.env.VERCEL) {
    return NextResponse.json({ status: "error", detail: "Testler Test Merkezi / CI ortamında çalıştırılır. Yayınlanmış raporu görüntüleyin." }, { status: 409 });
  }
  if (!["catalog", "impulse", "pytest", "journal", "council", "longshort", "nu70lab"].includes(mode) ||
      (mode === "pytest" && !["resilience", "pu30", "mtf", "viop", "compatibility", "all"].includes(suite))) {
    return NextResponse.json({ status: "error", detail: "Geçersiz Lab modu veya test paketi." }, { status: 400 });
  }

  // 1. Önce çalışan Python FastAPI motoruna (/api/lab) bağlanmayı dene
  try {
    const qs = new URLSearchParams({ mode, symbols, interval, suite, viop_only: viopOnly }).toString();
    const res = await fetch(`${BACKEND_URL}/api/lab?${qs}`, {
      headers: await getInternalBackendHeaders(),
      cache: "no-store",
      signal: AbortSignal.timeout(
        mode === "pytest" || (mode === "journal" && suite === "scan") ? 180000 : 110000
      ),
    });
    const text = await res.text();
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      const timedOut = /TIMEOUT/i.test(text);
      return NextResponse.json(
        {
          status: timedOut ? "timeout" : "backend_error",
          detail: `${timedOut ? "Lab motoru süre sınırını aştı" : "Lab motoru geçersiz yanıt döndürdü"} (HTTP ${res.status}): ${text.trim().split("\n")[0].slice(0, 120)}`,
        },
        { status: res.ok ? 502 : res.status }
      );
    }
    if (res.ok) {
      const cacheControl = res.headers.get("cache-control");
      return NextResponse.json(
        mode === "catalog"
          ? { ...parsed, execution_mode: process.env.VERCEL ? "report" : "local" }
          : parsed,
        cacheControl ? { headers: { "Cache-Control": cacheControl } } : undefined
      );
    }
    return NextResponse.json(parsed, { status: res.status });
  } catch (error) {
    if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) {
      return NextResponse.json({ status: "error", detail: "Lab süre sınırına ulaştı; çalışma otomatik tekrarlanmadı." }, { status: 504 });
    }
    // FastAPI sunucusu kapalıysa doğrudan yerel .venv Python motoru üzerinden çalıştır
  }

  // Vercel ortamında yerel .venv bulunmaz; spawn ENOENT yerine temiz 503 döndür
  if (process.env.VERCEL) {
    return NextResponse.json(
      { status: "backend_unavailable", detail: "Python analiz motoruna ulaşılamadı." },
      { status: 503 }
    );
  }

  // 2. Fallback: Doğrudan yerel Python (.venv) üzerinden çalıştır
  try {
    const rootDir = process.cwd();
    const pyExe = process.platform === "win32"
      ? path.join(rootDir, ".venv", "Scripts", "python.exe")
      : path.join(rootDir, ".venv", "bin", "python");

    const inlineCode = `
import json, sys
from python_bot.signal_api import run_lab_suite
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
res = run_lab_suite(mode=${JSON.stringify(mode)}, symbols=${JSON.stringify(symbols)}, interval=${JSON.stringify(interval)}, suite=${JSON.stringify(suite)}, viop_only=${JSON.stringify(viopOnly)})
print(json.dumps(res, ensure_ascii=False))
`;
    const { stdout } = await execFileAsync(pyExe, ["-c", inlineCode], {
      cwd: rootDir,
      timeout: 90000,
      maxBuffer: 10 * 1024 * 1024,
    });
    const lines = stdout.trim().split(/\r?\n/);
    const lastJsonLine = lines[lines.length - 1];
    const data = JSON.parse(lastJsonLine);
    return NextResponse.json(mode === "catalog" ? { ...data, execution_mode: "local" } : data);
  } catch (err: any) {
    return NextResponse.json(
      { status: "error", detail: err?.message || "Lab çalıştırılamadı" },
      { status: 500 }
    );
  }
}
