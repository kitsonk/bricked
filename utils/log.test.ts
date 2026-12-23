import { desc } from "drizzle-orm";
import { expect, test } from "vitest";
import { db } from "@/utils/db.ts";
import { logRecords } from "@/utils/db/schema.ts";
import { pruneLogRecords } from "@/utils/log.ts";

test("log sink: pruning keeps only the newest rows", () => {
  const stamp = Date.now();
  const prefix = `prune-test-${stamp}`;
  db()
    .insert(logRecords)
    .values(
      [0, 1, 2].map((i) => ({
        timestamp: stamp + i,
        level: "info",
        category: ["test"],
        message: `${prefix}-${i}`,
      })),
    )
    .run();

  pruneLogRecords(2);

  const rows = db().select({ message: logRecords.message }).from(logRecords).orderBy(desc(logRecords.sequence)).all();
  expect(rows.map((row) => row.message)).toEqual([`${prefix}-2`, `${prefix}-1`]);
});
