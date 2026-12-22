import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { bloqueSql } from './supabaseSql'

/**
 * VISITAS · EL BLOQUE `visitas.sql`
 *
 * El espejo mínimo: los ayudantes que el bloque llama (`profiles`,
 * `auth.uid` y las claves foráneas de `sucursales`) con la MISMA forma
 * que los reales — así se prueba la cerradura entera: el CHECK de la
 * justificación, el RLS con roles de verdad, el sello de `updated_at` y
 * LA MIGRACIÓN de la versión vieja (UNA sucursal por día) a la nueva
 * (VARIAS sucursales, cada una con su evaluador).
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

  create table if not exists public.sucursales (id uuid primary key);

  -- La tabla VIEJA (UNA sucursal por día), tal como existía ANTES del
  -- bloque: así la MIGRACIÓN tiene algo que mover. El create table if
  -- not exists del bloque no la toca.
  create table if not exists public.visita_plan (
    fecha date primary key,
    sucursal_id uuid references public.sucursales(id) on delete set null,
    sucursal_nombre text not null default '',
    motivo text check (motivo is null or motivo in (
      'Visite otra sucursal',
      'Incumplimiento de transporte',
      'Sin transporte disponible',
      'Imprevisto / emergencia',
      'Otro'
    )),
    detalle text not null default '',
    registrado_por uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint visita_plan_justificado check (motivo is null or length(trim(detalle)) > 0)
  );

  -- La tabla VIEJA de las sucursales del día (UN solo evaluador), tal
  -- como existía ANTES del bloque: así las MIGRACIONES tienen algo que
  -- mover. El create table if not exists del bloque no la toca.
  create table if not exists public.visita_plan_sucursal (
    fecha date not null references public.visita_plan(fecha) on delete cascade,
    sucursal_id uuid not null references public.sucursales(id) on delete cascade,
    sucursal_nombre text not null default '',
    evaluador uuid references public.profiles(id) on delete set null,
    evaluador_nombre text not null default '',
    primary key (fecha, sucursal_id)
  );
`

const LIDER = '00000000-0000-0000-0000-0000000000aa'
const GERENTE_S = '00000000-0000-0000-0000-0000000000bb'
const EVALUADOR = '00000000-0000-0000-0000-0000000000cc'
const DEVELOPER = '00000000-0000-0000-0000-0000000000dd'
const SUCURSAL = '11111111-1111-1111-1111-111111111111'
const OTRA = '22222222-2222-2222-2222-222222222222'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(DDL)
  await db.query(`insert into public.sucursales (id) values ($1), ($2)`, [SUCURSAL, OTRA])

  // LAS PERSONAS PRIMERO: la fila vieja referencia con FK al evaluador.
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

  // Una fila de la VERSIÓN VIEJA, para probar que la migración la pasa.
  await db.query(
    `insert into public.visita_plan (fecha, sucursal_id, sucursal_nombre)
     values ('2026-12-01', $1, 'Norte')`,
    [SUCURSAL]
  )
  // …y SU sucursal con UN solo evaluador, que era el modelo anterior.
  await db.query(
    `insert into public.visita_plan_sucursal
       (fecha, sucursal_id, sucursal_nombre, evaluador, evaluador_nombre)
     values ('2026-12-01', $1, 'Norte', $2, 'Ana Pérez')`,
    [SUCURSAL, EVALUADOR]
  )

  // Dos corridas seguidas: el bloque tiene que seguir limpio (idempotente).
  await db.exec(bloqueSql('visitas.sql'))
  await db.exec(bloqueSql('visitas.sql'))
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

describe('visitas.sql · la migración de la versión vieja', () => {
  it('pasa la sucursal a la tabla nueva y CAE las columnas viejas', async () => {
    // La fila vieja quedó en la tabla de sucursales del día, con su nombre…
    const movida = await db.query<{ sucursal_nombre: string }>(
      `select sucursal_nombre from public.visita_plan_sucursal where fecha = '2026-12-01'`
    )
    expect(movida.rows).toHaveLength(1)
    expect(movida.rows[0].sucursal_nombre).toBe('Norte')
    // …y las columnas viejas YA NO EXISTEN.
    expect(
      await contar(
        `select count(*) as n from information_schema.columns
          where table_name = 'visita_plan' and column_name = 'sucursal_id'`
      )
    ).toBe(0)

    // EL EVALUADOR ÚNICO pasó a ser el PRIMERO de la lista…
    const evaluada = await db.query<{ evaluadores: string[]; evaluadores_nombres: string[] }>(
      `select evaluadores, evaluadores_nombres
         from public.visita_plan_sucursal where fecha = '2026-12-01'`
    )
    expect(evaluada.rows[0].evaluadores).toEqual([EVALUADOR])
    expect(evaluada.rows[0].evaluadores_nombres).toEqual(['Ana Pérez'])
    // …y sus columnas también se cayeron.
    expect(
      await contar(
        `select count(*) as n from information_schema.columns
          where table_name = 'visita_plan_sucursal' and column_name = 'evaluador'`
      )
    ).toBe(0)
  })
})

describe('visitas.sql · la tabla y sus checks', () => {
  it('un día sin motivo se guarda tal cual', async () => {
    await db.query(`insert into public.visita_plan (fecha) values ('2026-12-03')`)
    expect(await contar(`select count(*) as n from public.visita_plan where fecha = '2026-12-03'`)).toBe(1)
    await db.query(`delete from public.visita_plan where fecha = '2026-12-03'`)
  })

  it('CON motivo, el detalle es obligatorio — y el motivo sale de la lista', async () => {
    // Motivo sin detalle: no sirve justificar sin contar qué pasó.
    await expect(
      db.query(
        `insert into public.visita_plan (fecha, motivo)
         values ('2026-12-04', 'Incumplimiento de transporte')`
      )
    ).rejects.toThrow(/visita_plan_justificado/)

    // Con los dos: pasa.
    await db.query(
      `insert into public.visita_plan (fecha, motivo, detalle)
       values ('2026-12-05', 'Incumplimiento de transporte', 'La camioneta estaba en taller')`
    )

    // Un motivo que no está en la lista: el check del dominio lo rechaza.
    await expect(
      db.query(
        `insert into public.visita_plan (fecha, motivo, detalle)
         values ('2026-12-06', 'Se me olvidó', 'x')`
      )
    ).rejects.toThrow(/visita_plan_motivo_check/)

    await db.query(`delete from public.visita_plan`)
  })

  it('UN DÍA puede llevar VARIAS sucursales y VARIOS evaluadores', async () => {
    await db.query(`insert into public.visita_plan (fecha) values ('2026-12-07')`)
    await db.query(
      `insert into public.visita_plan_sucursal
         (fecha, sucursal_id, sucursal_nombre, evaluadores, evaluadores_nombres)
       values ('2026-12-07', $1, 'IPSFA', $2::uuid[], $3::text[])`,
      [SUCURSAL, [EVALUADOR, LIDER], ['Ana Pérez', 'Samir V.']]
    )
    // Dos evaluadores en la MISMA sucursal (el arreglo los guarda a los
    // dos, con sus nombres en el mismo orden).
    expect(
      await contar(
        `select array_length(evaluadores, 1) as n
           from public.visita_plan_sucursal
          where fecha = '2026-12-07' and sucursal_id = '${SUCURSAL}'`
      )
    ).toBe(2)
    expect(
      await contar(
        `select count(*) as n from public.visita_plan_sucursal
          where evaluadores_nombres[1] = 'Ana Pérez'`
      )
    ).toBe(1)
    // La misma fecha con OTRA sucursal: dos renglones (la clave es
    // (fecha, sucursal), no la fecha sola).
    await db.query(
      `insert into public.visita_plan_sucursal (fecha, sucursal_id, sucursal_nombre)
       values ('2026-12-07', $1, 'Santa Rita')`,
      [OTRA]
    )
    expect(
      await contar(`select count(*) as n from public.visita_plan_sucursal where fecha = '2026-12-07'`)
    ).toBe(2)

    // La misma sucursal DOS veces el mismo día: la clave lo impide.
    await expect(
      db.query(
        `insert into public.visita_plan_sucursal (fecha, sucursal_id, sucursal_nombre)
         values ('2026-12-07', $1, 'Otra vez')`,
        [SUCURSAL]
      )
    ).rejects.toThrow()

    // Al borrar el DÍA, sus sucursales se van en cascada.
    await db.query(`delete from public.visita_plan where fecha = '2026-12-07'`)
    expect(
      await contar(`select count(*) as n from public.visita_plan_sucursal where fecha = '2026-12-07'`)
    ).toBe(0)
  })

  it('el sello de `updated_at` lo pone el trigger, no la pantalla', async () => {
    await db.query(`insert into public.visita_plan (fecha) values ('2026-12-08')`)
    await db.query(
      `update public.visita_plan set updated_at = '2020-01-01T00:00:00Z' where fecha = '2026-12-08'`
    )
    const r = await db.query<{ updated_at: string }>(
      `select updated_at from public.visita_plan where fecha = '2026-12-08'`
    )
    expect(new Date(r.rows[0].updated_at).getFullYear()).toBeGreaterThan(2021)
    await db.query(`delete from public.visita_plan`)
  })
})

describe('visitas.sql · la cerradura', () => {
  it('la planifican los MISMOS roles que ven el historial', async () => {
    for (const usuario of [LIDER, GERENTE_S, EVALUADOR]) {
      await conRol(usuario, async () => {
        await db.query(`insert into public.visita_plan (fecha) values ('2026-12-09')`)
        expect(
          await contar(`select count(*) as n from public.visita_plan where fecha = '2026-12-09'`)
        ).toBe(1)
        await db.query(`delete from public.visita_plan where fecha = '2026-12-09'`)
      })
    }
  })

  it('un Desarrollador no ve ni toca el plan ni sus sucursales', async () => {
    // El día existe (lo creó el dueño de la tabla), pero él no lo ve.
    await db.query(`insert into public.visita_plan (fecha) values ('2026-12-10')`)
    await db.query(
      `insert into public.visita_plan_sucursal (fecha, sucursal_id, sucursal_nombre)
       values ('2026-12-10', $1, 'Túcases')`,
      [SUCURSAL]
    )
    await conRol(DEVELOPER, async () => {
      expect(await contar(`select count(*) as n from public.visita_plan`)).toBe(0)
      expect(await contar(`select count(*) as n from public.visita_plan_sucursal`)).toBe(0)
      await expect(
        db.query(`insert into public.visita_plan (fecha) values ('2026-12-11')`)
      ).rejects.toThrow(/row-level security/i)
      await expect(
        db.query(
          `insert into public.visita_plan_sucursal (fecha, sucursal_id, sucursal_nombre)
           values ('2026-12-10', $1, 'Otra')`,
          [OTRA]
        )
      ).rejects.toThrow(/row-level security/i)
    })
    await db.query(`delete from public.visita_plan where fecha = '2026-12-10'`)
  })

  it('anon no llega a ninguna de las dos tablas', async () => {
    await como(null)
    await db.exec('set role anon')
    try {
      await expect(db.query(`select * from public.visita_plan`)).rejects.toThrow(
        /permission denied for table/i
      )
      await expect(db.query(`select * from public.visita_plan_sucursal`)).rejects.toThrow(
        /permission denied for table/i
      )
    } finally {
      await db.exec('reset role')
    }
  })
})
