import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { bloqueSql } from './supabaseSql'

/**
 * VISITAS · EL BLOQUE `visitas.sql`
 *
 * El espejo mínimo: los ayudantes que el bloque llama (`profiles`,
 * `auth.uid` y la clave foránea de `sucursales`) con la MISMA forma que
 * los reales — así se prueba la cerradura entera: el CHECK de la
 * justificación, el RLS con roles de verdad y el sello de `updated_at`.
 */
const DDL = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$;
  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  do $$ begin
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  end $$;

  create table if not exists public.profiles (
    id uuid primary key,
    rol text not null,
    activo boolean not null default true
  );

  -- La sucursal es sólo la CLAVE FORÁNEA del plan (el nombre viaja
  -- denormalizado), así que el espejo necesita sólo eso.
  create table if not exists public.sucursales (id uuid primary key);
`

const LIDER = '00000000-0000-0000-0000-0000000000aa'
const GERENTE_S = '00000000-0000-0000-0000-0000000000bb'
const EVALUADOR = '00000000-0000-0000-0000-0000000000cc'
const DEVELOPER = '00000000-0000-0000-0000-0000000000dd'
const SUCURSAL = '11111111-1111-1111-1111-111111111111'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(DDL)
  // Dos corridas seguidas: el bloque tiene que seguir limpio (idempotente).
  await db.exec(bloqueSql('visitas.sql'))
  await db.exec(bloqueSql('visitas.sql'))

  await db.query(`insert into auth.users (id) values ($1), ($2), ($3), ($4)`, [
    LIDER,
    GERENTE_S,
    EVALUADOR,
    DEVELOPER
  ])
  await db.query(
    `insert into public.profiles (id, rol) values ($1, 'LIDER'), ($2, 'GERENTE_S'), ($3, 'EVALUADOR'), ($4, 'DEVELOPER')`,
    [LIDER, GERENTE_S, EVALUADOR, DEVELOPER]
  )
  await db.query(`insert into public.sucursales (id) values ($1)`, [SUCURSAL])
})

afterAll(async () => {
  await db.close()
})

async function contar(sql: string): Promise<number> {
  const r = await db.query<{ n: string | number }>(sql)
  return Number(r.rows[0].n)
}

/** Setea el usuario (la claim que lee `auth.uid()`), de SESIÓN. */
async function como(usuario: string | null): Promise<void> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [usuario])
}

/**
 * Baja al rol `authenticated` para que el RLS se aplique de verdad: como
 * dueño de las tablas el Postgres del espejo bypasea cualquier política.
 */
async function conRol(usuario: string, fn: () => Promise<void>): Promise<void> {
  await como(usuario)
  await db.exec('set role authenticated')
  try {
    await fn()
  } finally {
    await db.exec('reset role')
  }
}

describe('visitas.sql · la tabla y sus checks', () => {
  it('un día sin motivo se guarda tal cual', async () => {
    await db.query(
      `insert into public.visita_plan (fecha, sucursal_id, sucursal_nombre)
       values ('2026-12-01', $1, 'Norte')`,
      [SUCURSAL]
    )
    expect(await contar(`select count(*) as n from public.visita_plan`)).toBe(1)
    await db.query(`delete from public.visita_plan`)
  })

  it('CON motivo, el detalle es obligatorio — y el motivo sale de la lista', async () => {
    // Motivo sin detalle: no sirve justificar sin contar qué pasó.
    await expect(
      db.query(
        `insert into public.visita_plan (fecha, motivo)
         values ('2026-12-02', 'Incumplimiento de transporte')`
      )
    ).rejects.toThrow(/visita_plan_justificado/)

    // Con los dos: pasa.
    await db.query(
      `insert into public.visita_plan (fecha, motivo, detalle)
       values ('2026-12-03', 'Incumplimiento de transporte', 'La camioneta estaba en taller')`
    )

    // Un motivo que no está en la lista: el check del dominio lo rechaza.
    await expect(
      db.query(
        `insert into public.visita_plan (fecha, motivo, detalle)
         values ('2026-12-04', 'Se me olvidó', 'x')`
      )
    ).rejects.toThrow(/visita_plan_motivo_check/)

    await db.query(`delete from public.visita_plan`)
  })

  it('el sello de `updated_at` lo pone el trigger, no la pantalla', async () => {
    await db.query(`insert into public.visita_plan (fecha) values ('2026-12-05')`)
    await db.query(
      `update public.visita_plan set updated_at = '2020-01-01T00:00:00Z' where fecha = '2026-12-05'`
    )
    const r = await db.query<{ updated_at: string }>(
      `select updated_at from public.visita_plan where fecha = '2026-12-05'`
    )
    expect(new Date(r.rows[0].updated_at).getFullYear()).toBeGreaterThan(2021)
    await db.query(`delete from public.visita_plan`)
  })
})

describe('visitas.sql · la cerradura', () => {
  it('la planifican los MISMOS roles que ven el historial', async () => {
    for (const usuario of [LIDER, GERENTE_S, EVALUADOR]) {
      await conRol(usuario, async () => {
        await db.query(
          `insert into public.visita_plan (fecha, sucursal_nombre) values ('2026-12-06', 'Sur')`
        )
        expect(await contar(`select count(*) as n from public.visita_plan`)).toBeGreaterThanOrEqual(1)
        await db.query(`delete from public.visita_plan`)
      })
    }
  })

  it('un Desarrollador no ve ni toca el plan: RLS desde la base', async () => {
    await conRol(DEVELOPER, async () => {
      expect(await contar(`select count(*) as n from public.visita_plan`)).toBe(0)
      await expect(
        db.query(`insert into public.visita_plan (fecha) values ('2026-12-07')`)
      ).rejects.toThrow(/row-level security/i)
    })
  })

  it('anon no llega a la tabla', async () => {
    await como(null)
    await db.exec('set role anon')
    try {
      await expect(db.query(`select * from public.visita_plan`)).rejects.toThrow(
        /permission denied for table/i
      )
    } finally {
      await db.exec('reset role')
    }
  })
})
