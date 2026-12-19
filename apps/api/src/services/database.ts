import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(currentDirectory, "../../prisma/schema.prisma");

export interface DatabaseStatus {
  configured: boolean;
  provider: "postgresql";
  host: string | null;
  database: string | null;
  schemaPath: string;
  message: string;
}

export function getDatabaseStatus(): DatabaseStatus {
  const rawUrl = process.env.DATABASE_URL?.trim();

  if (!rawUrl) {
    return {
      configured: false,
      provider: "postgresql",
      host: null,
      database: null,
      schemaPath: SCHEMA_PATH,
      message:
        "DATABASE_URL is not set yet. Add a PostgreSQL URL (Neon, Supabase, or local Docker) to your root .env file to enable database persistence.",
    };
  }

  try {
    const parsed = new URL(rawUrl);
    const database = parsed.pathname.replace(/^\/+/, "") || null;
    // Never return username, password, or full connection string.
    return {
      configured: true,
      provider: "postgresql",
      host: parsed.hostname || null,
      database,
      schemaPath: SCHEMA_PATH,
      message: `PostgreSQL URL configured (${parsed.hostname}${
        database ? `/${database}` : ""
      }). Run Prisma migration to apply schema.`,
    };
  } catch {
    return {
      configured: false,
      provider: "postgresql",
      host: null,
      database: null,
      schemaPath: SCHEMA_PATH,
      message: "DATABASE_URL is set, but it is not a valid PostgreSQL URL.",
    };
  }
}
