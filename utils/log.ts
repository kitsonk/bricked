import { configure, getConsoleSink, getLogger } from "@logtape/logtape";
import type { Sink } from "@logtape/logtape";
import { desc, lte } from "drizzle-orm";
import { db } from "@/utils/db.ts";
import { logRecords } from "@/utils/db/schema.ts";

const logger = getLogger("bricked");

const LOG_RECORD_LIMIT = 5000;

export function pruneLogRecords(limit = LOG_RECORD_LIMIT): void {
  const cutoff = db()
    .select({ sequence: logRecords.sequence })
    .from(logRecords)
    .orderBy(desc(logRecords.sequence))
    .limit(1)
    .offset(limit)
    .get();
  if (cutoff) db().delete(logRecords).where(lte(logRecords.sequence, cutoff.sequence)).run();
}

const lowestLevel = (process.env.LOG_LEVEL ?? "debug") as "debug" | "info" | "warning" | "error" | "fatal";

// Vite re-evaluates this module on every HMR update. Without this guard Logtape is
// reconfigured and the two process listeners are stacked on every save.
const LOGTAPE = Symbol.for("bricked.logtape");
const logtapeGlobals = globalThis as Record<symbol, boolean>;
const firstLoad = !logtapeGlobals[LOGTAPE];
if (firstLoad) logtapeGlobals[LOGTAPE] = true;

const sqlLogSink: Sink = (record) => {
  try {
    db()
      .insert(logRecords)
      .values({
        timestamp: record.timestamp,
        level: record.level,
        category: [...record.category],
        message: record.message.map(String).join(""),
      })
      .run();
    pruneLogRecords();
  } catch (error) {
    console.error("[log] SQL log sink failed", error, record.message.map(String).join(""));
  }
};

if (firstLoad) {
  process.on("unhandledRejection", (reason) => {
    logger.error("Unhandled rejection\n{error}", {
      error: reason instanceof Error ? reason.stack : "[Unknown Error]",
    });
  });

  process.on("uncaughtException", (err) => {
    logger.error("Unhandled error\n{error}", {
      error: err instanceof Error ? err.stack : "[Unknown Error]",
    });
  });

  await configure({
    sinks: { console: getConsoleSink(), sql: sqlLogSink },
    loggers: [
      { category: "bricked", lowestLevel, sinks: ["console", "sql"] },
      // Log meta information at a lower level to avoid spamming the console.
      { category: ["logtape", "meta"], lowestLevel: "warning", sinks: ["console"] },
    ],
  });
}

export { getLogger };
