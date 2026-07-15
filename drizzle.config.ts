import { defineConfig } from "drizzle-kit";

// Generate SQL migrations from db/schema.ts:  npx drizzle-kit generate
// Apply to a Neon/Postgres database:          npx drizzle-kit migrate
export default defineConfig({
  schema: "./db/schema.ts",
  out: "./db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://localhost:5432/meridian",
  },
  verbose: true,
  strict: true,
});
