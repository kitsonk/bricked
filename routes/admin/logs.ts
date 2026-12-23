import type { APIContext } from "astro";
import { and, desc, eq, inArray, lt, or } from "drizzle-orm";
import type { LogLevel } from "@logtape/logtape";
import type { PageResult } from "@/routes/pageResult.ts";
import { db } from "@/utils/db.ts";
import { logRecords } from "@/utils/db/schema.ts";

const PAGE_SIZE = 20;
const ALL_LEVELS: LogLevel[] = ["trace", "debug", "info", "warning", "error", "fatal"];

export const LOG_LEVELS = ALL_LEVELS;

export type SerializedLogEntry = {
  timestamp: number;
  level: string;
  category: string[];
  message: string;
};

export type LogsData = {
  entries: SerializedLogEntry[];
  nextCursor: string | null;
  currentCursor: string | null;
  history: string[];
  levels: LogLevel[];
};

function decodeLogCursor(cursor?: string): { timestamp: number; sequence: number } | null {
  if (!cursor) return null;
  const match = /^(\d+):(\d+)$/.exec(cursor);
  if (!match) return null;
  return { timestamp: Number(match[1]), sequence: Number(match[2]) };
}

export async function loadLogs({ url }: APIContext): Promise<PageResult<LogsData>> {
  const cursor = url.searchParams.get("cursor") ?? undefined;
  const history = url.searchParams.getAll("history");
  const selectedLevels = url.searchParams.getAll("level") as LogLevel[];
  const levels = selectedLevels.length > 0 ? selectedLevels : [...ALL_LEVELS];

  const conditions = [];
  if (levels.length < ALL_LEVELS.length) conditions.push(inArray(logRecords.level, levels));
  const decoded = decodeLogCursor(cursor);
  if (decoded) {
    conditions.push(
      or(
        lt(logRecords.timestamp, decoded.timestamp),
        and(eq(logRecords.timestamp, decoded.timestamp), lt(logRecords.sequence, decoded.sequence)),
      ),
    );
  }

  const rows = db()
    .select({
      timestamp: logRecords.timestamp,
      sequence: logRecords.sequence,
      level: logRecords.level,
      category: logRecords.category,
      message: logRecords.message,
    })
    .from(logRecords)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(logRecords.timestamp), desc(logRecords.sequence))
    .limit(PAGE_SIZE)
    .all();

  const entries: SerializedLogEntry[] = rows.map((row) => ({
    timestamp: row.timestamp,
    level: row.level,
    category: [...row.category],
    message: row.message,
  }));

  let nextCursor: string | null = null;
  if (rows.length === PAGE_SIZE) {
    const last = rows[rows.length - 1];
    nextCursor = `${last.timestamp}:${last.sequence}`;
  }

  return { kind: "data", data: { entries, nextCursor, currentCursor: cursor ?? null, history, levels } };
}

export function pageUrl(cursor: string | null, history: string[], levels: LogLevel[]): string {
  const params = new URLSearchParams();
  if (cursor) params.set("cursor", cursor);
  for (const h of history) params.append("history", h);
  for (const l of levels) params.append("level", l);
  const qs = params.toString();
  return qs ? `/admin/logs?${qs}` : "/admin/logs";
}

export function formatTimestamp(ts: number): string {
  return new Date(ts)
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d+Z$/, " UTC");
}

export function levelBadgeClass(level: string): string {
  switch (level) {
    case "debug":
      return "badge-ghost";
    case "info":
      return "badge-info";
    case "warning":
      return "badge-warning";
    case "error":
      return "badge-error";
    case "fatal":
      return "badge-error badge-outline font-bold";
    default:
      return "badge-neutral";
  }
}
