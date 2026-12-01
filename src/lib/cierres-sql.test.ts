import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { bloqueSql } from './supabaseSql'

/**
 * cierres-indicadores.sql, ejecutado en un Postgres de verdad.
 *
 * POR QUÉ EXISTE ESTE TEST
 * ------------------------
 * Un cierre es plata: su nota se escribe en `bonos_pago` y una vez cerrado
 * no se puede tocar. Acá se comprueban las cuatro cosas que lo hacen
 * confiable:
 *
 *  1. RLS: cargan y cierran LÍDER y EVALUADOR; un GERENTE_TH no escribe y
 *    `anon` ni llega. El CATÁLOGO de pesos lo edita sólo el Líder.
 *  2. La regla: nota = suma de los PESOS de los puntos aprobados (declarado
 *    ≥ objetivo), con los seis de Inventario precargados sumando 100.
 *  3. El cierre ESCRIBE en los pagos pendientes de ese período y
 *    departamento, con la misma regla de la nota mínima que usa la app.
 *  4. UN CERRADO NO SE TOCA: el trigger rechaza cambios en la cabecera y en
 *    los valores, y la RPC no se puede volver a correr.
 *
 * El bloque corre DOS veces: el SQL Editor lo aplica entero y tiene que ser
 * idempotente.
 */

const DDL = `
  -- Roles de Supabase: sin ellos el "to authenticated" de las políticas falla.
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
  end $$;

  -- Espejo mínimo de profiles: la tabla nueva tiene la FK y las dos
  -- cerraduras del bloque la leen.
  create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    nombre text not null default '',
    rol text not null default 'SIN_ROL'
      check (rol in ('SIN_ROL','LIDER','EVALUADOR','GERENTE_S','GERENTE_C','GERENTE_TH','JUEZ','GERENTE_TI','TECNICO_TI','COOR_ACU','AUD_EX')),
    sucursal_id uuid,
    activo boolean not null default true
  );

  -- Espejo de bonos_pago: sólo las columnas que la RPC toca y lee. Sin FK a
  -- bonos_cargo — acá sólo importa el renglón del pago.
  create table public.bonos_pago (
    id uuid primary key default gen_random_uuid(),
    periodo text not null,
    sucursal_id uuid not null default gen_random_uuid(),
    nacionalidad text not null default 'V',
    dni bigint not null default 1,
    nombre text not null default 'Persona',
    cargo text not null default 'Cargo',
    departamento text,
    monto_base numeric not null check (monto_base >= 0),
    nota_minima numeric not null default 70 check (nota_minima >= 0 and nota_minima <= 100),
    nota numeric check (nota is null or (nota >= 0 and nota <= 100)),
    monto numeric not null default 0 check (monto >= 0),
    estado text not null default 'PENDIENTE' check (estado in ('PENDIENTE', 'PAGADO')),
    updated_at timestamptz not null default now()
  );

  -- es_lider() y es_evaluador() viven en el bloque RAÍZ de schema.sql y el
  -- bloque las usa en sus políticas.
  create or replace function public.es_lider()
  returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = auth.uid() and p.rol = 'LIDER' and p.activo);
  $$;

  create or replace function public.es_evaluador()
  returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = auth.uid() and p.rol = 'EVALUADOR' and p.activo);
  $$;
`

const LIDER = '00000000-0000-0000-0000-000000000c01'
const EVALUADOR = '00000000-0000-0000-0000-000000000c02'
const GERENTE_TH = '00000000-0000-0000-0000-000000000c03'
const PERIODO = '2026-11'
const DEPTO = 'Inventario'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(DDL)
  await db.exec(
    `insert into auth.users (id) values ('${LIDER}'), ('${EVALUADOR}'), ('${GERENTE_TH}')`
  )
  await db.exec(
    `insert into public.profiles (id, nombre, rol) values
       ('${LIDER}', 'Ana Líder', 'LIDER'),
       ('${EVALUADOR}', 'Juan Evaluador', 'EVALUADOR'),
       ('${GERENTE_TH}', 'Tomás Talento Humano', 'GERENTE_TH')`
  )
  // Primera corrida… y la segunda: el bloque tiene que ser idempotente.
  await db.exec(bloqueSql('cierres-indicadores.sql'))
  await db.exec(bloqueSql('cierres-indicadores.sql'))
})

afterAll(async () => {
  await db.close()
})

async function como(usuario: string | null): Promise<void> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [usuario ?? ''])
}

async function conRol(usuario: string, fn: () => Promise<void>): Promise<void> {
  await como(usuario)
  await db.exec('set role authenticated')
  try {
    await fn()
  } finally {
    await db.exec('reset role')
  }
}

async function conAnon(fn: () => Promise<void>): Promise<void> {
  await como(null)
  await db.exec('set role anon')
  try {
    await fn()
  } finally {
    await db.exec('reset role')
  }
}

/** Crea el cierre del período y le carga los porcentajes dados por clave. */
async function declarar(valores: Record<string, number>): Promise<void> {
  await conRol(EVALUADOR, async () => {
    await db.query(
      `insert into public.cierre (periodo, departamento, created_by)
       values ($1, $2, $3)
       on conflict (periodo, departamento) do nothing`,
      [PERIODO, DEPTO, EVALUADOR]
    )
    for (const [clave, porcentaje] of Object.entries(valores)) {
      await db.query(
        `insert into public.cierre_valor (cierre_id, indicador_id, porcentaje)
         select c.id, i.id, $3
           from public.cierre c
           join public.cierre_indicador i on i.departamento = c.departamento and i.clave = $2
          where c.periodo = $1 and c.departamento = $4
         on conflict (cierre_id, indicador_id) do update set porcentaje = excluded.porcentaje`,
        [PERIODO, clave, porcentaje, DEPTO]
      )
    }
  })
}

/** Los seis de Inventario: pesos que suman 100 y objetivos de partida. */
describe('cierres-indicadores.sql · el catálogo', () => {
  it('trae los seis de Inventario con sus pesos sumando 100', async () => {
    const r = await db.query<{ n: string; pesos: string }>(
      `select count(*)::int as n, coalesce(sum(peso), 0)::text as pesos
         from public.cierre_indicador where departamento = 'Inventario'`
    )
    expect(Number(r.rows[0].n)).toBe(6)
    expect(Number(r.rows[0].pesos)).toBe(100)

    // La fuente distingue lo que sale de una evaluación de lo importado.
    const fuentes = await db.query<{ fuente: string; n: string }>(
      `select fuente, count(*)::int as n from public.cierre_indicador
        where departamento = 'Inventario' group by fuente order by fuente`
    )
    expect(fuentes.rows.map((f) => ({ fuente: f.fuente, n: Number(f.n) }))).toEqual([
      { fuente: 'CSV', n: 3 },
      { fuente: 'EVALUACION', n: 3 }
    ])
  })

  it('la segunda corrida no duplica nada (el bloque es idempotente)', async () => {
    // Ya corrió dos veces en el beforeAll: si no lo fuera, el count de arriba
    // daría 12 y el unique (departamento, clave) habría tirado el archivo.
    const n = await db.query<{ n: string }>(
      `select count(*)::int as n from public.cierre_indicador where departamento = 'Inventario'`
    )
    expect(Number(n.rows[0].n)).toBe(6)
  })
})

describe('cierres-indicadores.sql · RLS', () => {
  it('cargan y cierran Líder y Evaluador; el Gerente TH no escribe', async () => {
    await conRol(EVALUADOR, async () => {
      await db.query(
        `insert into public.cierre (periodo, departamento, created_by)
         values ($1, $2, $3)`,
        ['2026-10', DEPTO, EVALUADOR]
      )
    })
    await conRol(GERENTE_TH, async () => {
      await expect(
        db.query(
          `insert into public.cierre (periodo, departamento) values ('2026-09', '${DEPTO}')`
        )
      ).rejects.toThrow(/row-level security/i)
      // Ni siquiera lee el corte: la política de lectura es de los dos roles.
      const n = await db.query<{ n: string }>(
        `select count(*)::int as n from public.cierre`
      )
      expect(Number(n.rows[0].n)).toBe(0)
    })
    await conAnon(async () => {
      await expect(db.query(`select id from public.cierre`)).rejects.toThrow(/permission denied/i)
    })
  })

  it('el catálogo de pesos lo edita sólo el Líder', async () => {
    await conRol(EVALUADOR, async () => {
      await expect(
        db.query(`update public.cierre_indicador set peso = 99 where clave = 'saldos_negativos'`)
      ).resolves.toBeDefined() // sin fila visible: no toca nada
    })
    const peso = await db.query<{ peso: string }>(
      `select peso::text as peso from public.cierre_indicador where clave = 'saldos_negativos'`
    )
    expect(Number(peso.rows[0].peso)).toBe(15)

    await conRol(LIDER, async () => {
      await db.query(`update public.cierre_indicador set peso = 15 where clave = 'saldos_negativos'`)
    })
  })
})

describe('cierres-indicadores.sql · el cierre', () => {
  it('la nota es la suma de los PESOS de los puntos aprobados', async () => {
    // Aprueban los tres primeros (25 + 15 + 20) y no los otros tres.
    await declarar({
      conciliacion_inventario: 100,
      saldos_negativos: 100,
      conciliacion_devoluciones: 100,
      devoluciones_25_dias: 50,
      conciliacion_botes: 50,
      transferencias_abiertas: 50
    })

    await conRol(EVALUADOR, async () => {
      await db.query(
        `insert into public.bonos_pago (periodo, departamento, monto_base, nota_minima)
         values ($1, $2, 1000, 50), ($1, $2, 500, 50), ($1, $2, 800, 70)`,
        [PERIODO, DEPTO]
      )
      const r = await db.query<{ r: { nota: number; pagos: number } }>(
        `select public.cerrar_indicadores($1, $2) as r`,
        [PERIODO, DEPTO]
      )
      expect(r.rows[0].r).toMatchObject({ nota: 60, pagos: 3 })
    })

    // La cabecera queda cerrada con su nota…
    const cierre = await db.query<{ estado: string; nota: string; cerrado_por: string }>(
      `select estado, nota::text as nota, cerrado_por::text as cerrado_por
         from public.cierre where periodo = '${PERIODO}' and departamento = '${DEPTO}'`
    )
    expect(cierre.rows[0].estado).toBe('CERRADO')
    expect(Number(cierre.rows[0].nota)).toBe(60)
    expect(cierre.rows[0].cerrado_por).toBe(EVALUADOR)

    // …y los pagos la reciben con la MISMA regla de la nota mínima: el que
    // tiene umbral 70 queda en cero, igual que en la pantalla de Bonos.
    const pagos = await db.query<{ monto_base: string; nota_minima: string; nota: string; monto: string }>(
      `select monto_base::text, nota_minima::text, nota::text, monto::text from public.bonos_pago
        where periodo = '${PERIODO}' and departamento = '${DEPTO}'`
    )
    const filas = pagos.rows
      .map((p) => ({
        base: Number(p.monto_base),
        minima: Number(p.nota_minima),
        nota: Number(p.nota),
        monto: Number(p.monto)
      }))
      .sort((a, b) => a.base - b.base)
    expect(filas).toEqual([
      { base: 500, minima: 50, nota: 60, monto: 300 },
      { base: 800, minima: 70, nota: 60, monto: 0 },
      { base: 1000, minima: 50, nota: 60, monto: 600 }
    ])
  })

  it('un UN CERRADO NO SE TOCA: ni la cabecera ni sus valores', async () => {
    await conRol(EVALUADOR, async () => {
      await expect(
        db.query(`update public.cierre set nota = 100 where periodo = '${PERIODO}'`)
      ).rejects.toThrow(/cerrado/i)
      await expect(
        db.query(
          `delete from public.cierre_valor where cierre_id =
             (select id from public.cierre where periodo = '${PERIODO}')`
        )
      ).rejects.toThrow(/cerrado/i)
      await expect(
        db.query(
          `update public.cierre_valor set porcentaje = 100 where cierre_id =
             (select id from public.cierre where periodo = '${PERIODO}')`
        )
      ).rejects.toThrow(/cerrado/i)
    })

    // Y la RPC no se vuelve a correr.
    await conRol(EVALUADOR, async () => {
      await expect(
        db.query(`select public.cerrar_indicadores($1, $2)`, [PERIODO, DEPTO])
      ).rejects.toThrow(/ya está cerrado/i)
    })
  })

  it('no cierra si falta un indicador o si no hay pagos', async () => {
    // Un período SIN declarar y SIN pagos.
    await conRol(EVALUADOR, async () => {
      await db.query(
        `insert into public.cierre (periodo, departamento, created_by)
         values ('2026-12', $1, $2) on conflict do nothing`,
        [DEPTO, EVALUADOR]
      )
      await expect(
        db.query(`select public.cerrar_indicadores('2026-12', $1)`, [DEPTO])
      ).rejects.toThrow(/pagos de bono pendientes/i)

      // Con pagos pero sin declarar, el aviso es por los indicadores.
      await db.query(
        `insert into public.bonos_pago (periodo, departamento, monto_base)
         values ('2026-12', $1, 1000)`,
        [DEPTO]
      )
      await expect(
        db.query(`select public.cerrar_indicadores('2026-12', $1)`, [DEPTO])
      ).rejects.toThrow(/indicador\(es\) por declarar/i)
    })
  })

  it('la pantalla pregunta cuántos pagos recibirían la nota, antes de cerrar', async () => {
    await conRol(EVALUADOR, async () => {
      const r = await db.query<{ n: number }>(
        `select public.cierre_pagos_pendientes($1, $2) as n`,
        [PERIODO, DEPTO]
      )
      // Los tres del primer test siguen PENDIENTE: el cierre pone la nota y
      // el monto, pero no los marca como pagados.
      expect(Number(r.rows[0].n)).toBe(3)
    })
    await conAnon(async () => {
      await expect(
        db.query(`select public.cierre_pagos_pendientes($1, $2)`, [PERIODO, DEPTO])
      ).rejects.toThrow(/permission denied/i)
    })
  })
})
