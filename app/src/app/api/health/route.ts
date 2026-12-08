import { NextResponse, type NextRequest } from "next/server"
import { configWarnings } from "@backend/config.ts"
import { healthReport } from "@backend/pipeline.ts"
import { queueStats } from "@backend/queue.ts"

// GET /api/health -> what this instance is actually running. Used to verify a
// deployment from the outside without a browser: adapters, limits, queue.
export async function GET(req: NextRequest) {
  return NextResponse.json(
    {
      ...healthReport(),
      queue: queueStats(),
      warnings: configWarnings(),
      // Reading the request keeps this route dynamic, so the report always
      // describes the running instance rather than the build machine.
      host: req.headers.get("host") ?? null,
    },
    { headers: { "cache-control": "no-store" } },
  )
}
