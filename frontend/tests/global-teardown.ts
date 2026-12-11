import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FullConfig } from "@playwright/test";

export default function globalTeardown(config: FullConfig) {
  const database: unknown = config.metadata.generatedDatabase;
  if (
    typeof database === "string" &&
    path.dirname(database) === tmpdir() &&
    /^pm-playwright-[\da-f-]{36}\.sqlite3$/.test(path.basename(database))
  ) {
    rmSync(database, { force: true });
  }
}
