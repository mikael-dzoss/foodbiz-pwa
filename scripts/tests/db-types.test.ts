// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkDatabaseTypes,
  generateTypesFromMigrations,
  generateTypesFromSql,
  parseSqlSchema,
} from "../db-types.mjs";

const root = resolve(import.meta.dirname, "../..");

describe("database types generator and drift check (#119)", () => {
  it("parses all 9 tables and 9 enums from the initial schema migration", () => {
    const sql = readFileSync(
      resolve(root, "supabase/migrations/20260101000000_initial_schema.sql"),
      "utf8",
    );
    const schema = parseSqlSchema(sql);

    expect(Object.keys(schema.enums)).toEqual([
      "category_role",
      "business_member_role",
      "date_format",
      "order_status",
      "order_paid_status",
      "order_service_type",
      "order_channel",
      "order_payment_preference",
      "order_payment_method",
    ]);
    expect(schema.enums.order_paid_status).toEqual(["paid", "unpaid", "refunded"]);

    expect(Object.keys(schema.tables)).toEqual([
      "businesses",
      "business_members",
      "business_settings",
      "product_categories",
      "products",
      "guests",
      "orders",
      "order_items",
      "expenses",
    ]);

    const businessSettingsRel = schema.tables.business_settings.relationships.find(
      (r: { columns: string[] }) => r.columns[0] === "business_id",
    );
    expect(businessSettingsRel).toMatchObject({
      foreignKeyName: "business_settings_business_id_fkey",
      columns: ["business_id"],
      isOneToOne: true,
      referencedRelation: "businesses",
      referencedColumns: ["id"],
    });
  });

  it("keeps committed src/lib/supabase/database.types.ts in sync with supabase/migrations", () => {
    const result = checkDatabaseTypes({
      migrationsDir: resolve(root, "supabase/migrations"),
      typesPath: resolve(root, "src/lib/supabase/database.types.ts"),
    });
    expect(result.inSync).toBe(true);

    const committed = readFileSync(resolve(root, "src/lib/supabase/database.types.ts"), "utf8");
    expect(committed).toContain("refunded_at: string | null;");
    expect(committed).toContain("delivery_address: string | null;");
    expect(committed).toContain("status_history: Json;");
    expect(committed).toContain('order_paid_status: "paid" | "unpaid" | "refunded";');
  });

  it("detects schema drift when a migration adds or changes a column or enum", () => {
    const expected = generateTypesFromMigrations(resolve(root, "supabase/migrations"));
    const drifted = expected.replace("refunded_at: string | null;", "refunded_at: number | null;");

    const result = checkDatabaseTypes({
      migrationsDir: resolve(root, "supabase/migrations"),
      currentContent: drifted,
    });

    expect(result.inSync).toBe(false);
    expect(result.message).toMatch(/out of date|drift/i);
  });

  it("includes columns added with `alter table ... add column` in later migrations", () => {
    const output = generateTypesFromSql(`
      create table things (id uuid primary key default gen_random_uuid(), label text not null);
      alter table public.things add column if not exists idempotency_key uuid;
      alter table things add column weight integer not null default 0;
      alter table things enable row level security;
    `);

    expect(output).toContain("idempotency_key: string | null;");
    expect(output).toContain("idempotency_key?: string | null;");
    expect(output).toContain("weight: number;");
    expect(output).toContain("weight?: number;");
  });

  it("includes enum values added with `alter type ... add value` in later migrations", () => {
    const output = generateTypesFromSql(`
      create type order_payment_method as enum ('cash', 'revolut', 'wero');
      alter type public.order_payment_method add value if not exists 'card';
      alter type order_payment_method add value if not exists 'card';
    `);

    expect(output).toContain('order_payment_method: "cash" | "revolut" | "wero" | "card";');
  });

  it("generates typed RPC functions when public SQL functions are declared", () => {
    const output = generateTypesFromSql(`
      create type status_enum as enum ('ok', 'err');
      create table items (
        id uuid primary key default gen_random_uuid(),
        label text not null,
        tags text[] not null default '{}',
        meta jsonb
      );
      create or replace function public.lookup_item(p_id uuid, p_limit int default 10)
      returns table (item_id uuid, total bigint)
      language sql stable as $$
        select id, 1::bigint from items where id = p_id limit p_limit;
      $$;
    `);

    expect(output).toContain("lookup_item: {");
    expect(output).toContain("p_id: string;");
    expect(output).toContain("p_limit?: number;");
    expect(output).toContain("item_id: string;");
    expect(output).toContain("total: number;");
  });

  it("applies `alter table ... rename column` and `drop column`", () => {
    const { tables } = parseSqlSchema(`
      create table things (id uuid primary key, old_name text not null, gone integer);
      alter table public.things rename column old_name to new_name;
      alter table things drop column if exists gone;
    `);

    expect(tables.things.columns.map((c) => c.name)).toEqual(["id", "new_name"]);
  });

  it("applies `alter table ... rename to` and keeps the foreign key names consistent", () => {
    const { tables } = parseSqlSchema(`
      create table businesses (id uuid primary key);
      create table old_things (id uuid primary key, business_id uuid not null references businesses (id));
      alter table public.old_things rename to new_things;
    `);

    expect(tables.old_things).toBeUndefined();
    expect(tables.new_things.columns.map((c) => c.name)).toEqual(["id", "business_id"]);
    expect(tables.new_things.relationships.map((r) => r.referencedRelation)).toEqual([
      "businesses",
    ]);
    expect(
      tables.new_things.relationships.every((r) => !r.foreignKeyName.startsWith("old_things_")),
    ).toBe(true);
  });

  it("ignores alterations of unknown tables", () => {
    const { tables } = parseSqlSchema(`
      create table things (id uuid primary key);
      alter table ghosts rename column a to b;
      alter table ghosts drop column a;
      alter table ghosts rename to phantoms;
    `);

    expect(Object.keys(tables)).toEqual(["things"]);
  });

  it("drops functions removed by a later migration and keeps recreated ones", () => {
    const { functions } = parseSqlSchema(`
      create function public.gone_fn(p_id uuid) returns integer language sql as $$ select 1; $$;
      create function public.kept_fn(p_id uuid) returns integer language sql as $$ select 1; $$;
      create function public.swapped_fn(p_id uuid) returns integer language sql as $$ select 1; $$;
      drop function public.gone_fn(uuid);
      drop function if exists public.kept_fn(uuid);
      create or replace function public.kept_fn(p_id uuid, p_extra text) returns integer language sql as $$ select 2; $$;
      drop function public.swapped_fn(uuid);
      create function public.swapped_fn(p_id uuid) returns text language sql as $$ select 'x'; $$;
    `);

    expect(functions.gone_fn).toBeUndefined();
    expect(functions.kept_fn.args.map((a) => a.name)).toEqual(["p_id", "p_extra"]);
    expect(functions.swapped_fn.returns).toBe("string");
  });
});
