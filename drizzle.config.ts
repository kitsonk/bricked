import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./utils/db/schema.ts",
  out: "./drizzle",
});
