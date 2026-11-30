import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

/**
 * EL SCHEMA ENTERO DE UNA CORRIDA
 * -------------------------------
 * Corre `supabase/schema.sql` tal cual se pega en el SQL Editor, para
 * localizar una sentencia que falla. Nace TEMPORAL (un arnés de debug del
 * otro equipo) y se quedó como la única red que cubre el archivo completo.
 *
 * Como en el SQL Editor de Supabase, ANTES va el entorno que esa plataforma
 * trae de fábrica y que el repo no crea en `schema.sql` (aquí sí vive en el
 * test, igual que el espejo de `acuerdos-sql.test.ts`): los roles, el
 * esquema `auth` con `auth.uid()` y las dos tablas de `storage` sobre las
 * que el esquema declara sus políticas.
 */
const ENTORNO_SUPABASE = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
  end $$;

  create schema if not exists auth;
  create table if not exists auth.users (
    id uuid primary key,
    email text,
    encrypted_password text,
    raw_user_meta_data jsonb,
    created_at timestamptz,
    deleted_at timestamptz
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create or replace function auth.role() returns text language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon')
  $$;

  create schema if not exists storage;
  create table if not exists storage.buckets (id text primary key, name text, public boolean default false);
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text,
    name text,
    owner uuid,
    created_at timestamptz,
    updated_at timestamptz,
    metadata jsonb
  );
  alter table storage.objects enable row level security;

  -- La publicación con la que Supabase publica las tablas a realtime.
  do $$ begin
    if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
      create publication supabase_realtime;
    end if;
  end $$;
`

describe('schema completo', () => {
  it('se puede pegar de una corrida', async () => {
    const sql = readFileSync(fileURLToPath(new URL('../../supabase/schema.sql', import.meta.url)), 'utf8')
    const db = new PGlite({ extensions: { pgcrypto } })
    try {
      await db.exec(ENTORNO_SUPABASE)
      await db.exec(sql)
      expect(true).toBe(true)
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : String(e)
      const consulta = (e as { query?: string }).query ?? ''
      throw new Error(`FALLÓ: ${mensaje}\n---\n${consulta.slice(0, 800)}`)
    } finally {
      await db.close()
    }
  }, 300_000)
})
