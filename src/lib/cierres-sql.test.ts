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

  -- Storage: el bloque declara el bucket cierres y sus dos políticas sobre
  -- storage.objects, así que las dos tablas del esquema tienen que existir.
  create schema if not exists storage;
  create table if not exists storage.buckets (id text primary key, name text, public boolean default false);
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text,
    name text
  );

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

  -- La quinta cerradura de los accesos («Ítems de los módulos») vive en el
  -- bloque de accesos-vistas, que va DESPUÉS en el archivo; acá se espeja
  -- para que la política de cierre_indicador se pueda crear. Trae la MISMA
  -- regla por defecto de allá —sin fila manda el rol— y en este espejo no
  -- hay filas, así que el corte de quién lee sigue siendo el de siempre.
  create or replace function public.puede_editar_items()
  returns boolean language sql stable security definer set search_path = public as $$
    select public.es_lider();
  $$;

  -- Espejos de lo que lee la RPC de promedios: el bloque no las crea (son
  -- del bloque raíz), pero la función las necesita para promediar.
  create table public.modulos (
    id uuid primary key default gen_random_uuid(),
    nombre text not null,
    activo boolean not null default true
  );

  create table public.items (
    id uuid primary key default gen_random_uuid(),
    modulo_id uuid not null references public.modulos(id) on delete cascade,
    tipo text not null,
    texto text not null,
    -- Las opciones del CHECKLIST: la RPC de promedios las lee para armar la
    -- proporción de puntos marcados.
    opciones jsonb not null default '[]'::jsonb,
    -- El orden dentro del módulo: es el de las COLUMNAS del desglose de un
    -- punto a nivel de módulo.
    orden int not null default 0,
    -- Peso del ítem para el puntaje ponderado del módulo. Existe en la tabla
    -- real y lo lee la función puntaje_de_modulo, que es la que calcula el
    -- total de un punto que apunta por modulos (array) — sin esta columna
    -- esa rama no se podía probar en pglite.
    puntaje numeric,
    activo boolean not null default true
  );

  create table public.evaluaciones (
    id uuid primary key default gen_random_uuid(),
    fecha date not null default current_date,
    estado text not null default 'CERRADA',
    sucursal_id uuid,
    departamento_id uuid,
    -- El puntaje que la app guardó al cerrar: es el que promedia un punto
    -- que apunta al MÓDULO ENTERO (item null).
    puntuacion numeric(5,2)
  );

  -- Espejo de sucursales: la RPC de promedios junta el nombre con la
  -- evaluación para armar el desglose por tienda.
  create table public.sucursales (
    id uuid primary key default gen_random_uuid(),
    nombre text not null,
    activa boolean not null default true
  );

  -- Espejos de las opciones marcadas por unidad: con item null el punto
  -- es el módulo entero y la RPC recorta las opciones de cada CHECKLIST
  -- a las de SU unidad (aplicarOpcionesSucursal).
  create table public.sucursal_opciones (
    sucursal_id uuid not null,
    item_id uuid not null,
    opcion_id text not null
  );
  create table public.departamento_opciones (
    departamento_id uuid not null,
    item_id uuid not null,
    opcion_id text not null
  );

  -- Qué departamento evalúa qué módulo: es el vínculo que usa un punto
  -- a nivel de módulo para encontrar SUS evaluaciones.
  create table public.departamento_modulos (
    departamento_id uuid not null,
    modulo_id uuid not null references public.modulos(id) on delete cascade,
    activa boolean not null default true
  );

  create table public.respuestas (
    id uuid primary key default gen_random_uuid(),
    evaluacion_id uuid not null references public.evaluaciones(id) on delete cascade,
    item_id uuid not null references public.items(id) on delete cascade,
    instancia_id uuid,
    valor jsonb not null default 'null'::jsonb
  );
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

  it('MODIFICAR un cerrado pide el comentario, recalcula la nota y deja historia', async () => {
    const idDe = async (clave: string): Promise<string> => {
      const r = await db.query<{ id: string }>(
        `select id from public.cierre_indicador where departamento = '${DEPTO}' and clave = '${clave}'`
      )
      return r.rows[0].id
    }
    const devoluciones = await idDe('devoluciones_25_dias')
    const motivo = 'Se corrigió el punto de devoluciones: el archivo venía incompleto.'
    /** Cada % va con SU comentario (así lo manda la pantalla). */
    const valor = (comentario: string) =>
      JSON.stringify([{ indicador_id: devoluciones, porcentaje: 100, comentario }])

    await conRol(EVALUADOR, async () => {
      // SIN COMENTARIO (o con uno corto) no se toca nada: cada % modificado
      // tiene que traer el SUYO.
      await expect(
        db.query(`select public.cierre_modificar_valores($1, $2, $3)`, [PERIODO, DEPTO, valor('corto')])
      ).rejects.toThrow(/comentario/i)

      const r = await db.query<{ r: { nota_anterior: number; nota_nueva: number; pagos: number } }>(
        `select public.cierre_modificar_valores($1, $2, $3) as r`,
        [PERIODO, DEPTO, valor(motivo)]
      )
      // La nota era 60 (tres puntos aprobados); devoluciones_25_dias pasa
      // de 50 a 100 —llega a su objetivo de 95— y suma su peso de 15.
      expect(r.rows[0].r).toMatchObject({ nota_anterior: 60, nota_nueva: 75, pagos: 3 })
    })

    // Los PAGOS PENDIENTES reciben la nota nueva con la MISMA regla de la
    // nota mínima que al cerrar (el de umbral 70 ya no queda en cero).
    const pagos = await db.query<{ nota: string; monto: string }>(
      `select nota::text as nota, monto::text as monto from public.bonos_pago
        where periodo = '${PERIODO}' and departamento = '${DEPTO}' order by monto_base`
    )
    expect(pagos.rows.map((p) => ({ nota: Number(p.nota), monto: Number(p.monto) }))).toEqual([
      { nota: 75, monto: 375 },
      { nota: 75, monto: 600 },
      { nota: 75, monto: 750 }
    ])

    // QUEDA LA HISTORIA: qué punto, de cuánto a cuánto, quién y por qué.
    const historial = await db.query<{
      comentario: string
      nota_anterior: string
      nota_nueva: string
      valores: { indicador_id: string; antes: number; despues: number }[]
      por: string
    }>(
      `select comentario, nota_anterior::text as nota_anterior, nota_nueva::text as nota_nueva,
              valores, modificado_por::text as por
         from public.cierre_cambio where cierre_id =
           (select id from public.cierre where periodo = '${PERIODO}' and departamento = '${DEPTO}')`
    )
    expect(historial.rows).toHaveLength(1)
    expect(historial.rows[0].comentario).toContain('devoluciones')
    expect(Number(historial.rows[0].nota_anterior)).toBe(60)
    expect(Number(historial.rows[0].nota_nueva)).toBe(75)
    expect(historial.rows[0].por).toBe(EVALUADOR)
    expect(historial.rows[0].valores).toEqual([{ indicador_id: devoluciones, antes: 50, despues: 100 }])

    // La cerradura SIGUE vigente: la GUC que abre el trigger vive sólo en
    // la transacción de la RPC, no se queda en la sesión.
    await conRol(EVALUADOR, async () => {
      await expect(
        db.query(`update public.cierre set nota = 100 where periodo = '${PERIODO}'`)
      ).rejects.toThrow(/cerrado/i)

      // Un cierre ABIERTO TAMBIÉN admite la modificación (con su
      // comentario), pero no se cierra ni toca pagos: eso recién pasa
      // con «Cerrar y aplicar al bono».
      const abierto = await db.query<{
        r: { nota_anterior: number | null; nota_nueva: number | null; pagos: number; estado: string }
      }>(
        `select public.cierre_modificar_valores($1, $2, $3) as r`,
        [
          '2026-12',
          DEPTO,
          JSON.stringify([
            {
              indicador_id: devoluciones,
              porcentaje: 100,
              comentario: 'Un comentario largo suficiente para pasar la guarda.'
            }
          ])
        ]
      )
      expect(abierto.rows[0].r).toMatchObject({
        nota_anterior: null,
        nota_nueva: null,
        pagos: 0,
        estado: 'ABIERTO'
      })

      // Y el pago de ese período sigue SIN nota: nadie lo tocó.
      const pago = await db.query<{ nota: string | null }>(
        `select nota::text as nota from public.bonos_pago
          where periodo = '2026-12' and departamento = '${DEPTO}'`
      )
      expect(pago.rows[0].nota).toBeNull()
    })
  })

  it('modificar un cerrado es de Líder y Evaluador: el Gerente TH y el anónimo no', async () => {
    const ind = await db.query<{ id: string }>(
      `select id from public.cierre_indicador where departamento = '${DEPTO}' limit 1`
    )
    const cuerpo = JSON.stringify([
      {
        indicador_id: ind.rows[0].id,
        porcentaje: 99,
        comentario: 'Un comentario largo suficiente para pasar la guarda.'
      }
    ])

    await conRol(GERENTE_TH, async () => {
      await expect(
        db.query(`select public.cierre_modificar_valores($1, $2, $3)`, [PERIODO, DEPTO, cuerpo])
      ).rejects.toThrow(/permiso/i)
    })
    await conAnon(async () => {
      await expect(
        db.query(`select public.cierre_modificar_valores($1, $2, $3)`, [PERIODO, DEPTO, cuerpo])
      ).rejects.toThrow(/permission denied/i)
    })
  })

  it('CADA % modificado queda con SU propio comentario: una fila por valor', async () => {
    const idDe = async (clave: string): Promise<string> => {
      const r = await db.query<{ id: string }>(
        `select id from public.cierre_indicador where departamento = '${DEPTO}' and clave = '${clave}'`
      )
      return r.rows[0].id
    }
    const devoluciones = await idDe('devoluciones_25_dias')
    const botes = await idDe('conciliacion_botes')
    const cambios = JSON.stringify([
      { indicador_id: devoluciones, porcentaje: 60, comentario: 'Se corrigió el archivo de devoluciones.' },
      { indicador_id: botes, porcentaje: 90, comentario: 'Faltaba una sucursal en el reporte de botes.' }
    ])

    await conRol(EVALUADOR, async () => {
      await db.query(`select public.cierre_modificar_valores($1, $2, $3)`, [PERIODO, DEPTO, cambios])
    })

    const filas = await db.query<{
      comentario: string
      valores: { indicador_id: string; antes: number; despues: number }[]
    }>(
      `select comentario, valores from public.cierre_cambio where cierre_id =
         (select id from public.cierre where periodo = '${PERIODO}' and departamento = '${DEPTO}')
         and comentario in ('Se corrigió el archivo de devoluciones.', 'Faltaba una sucursal en el reporte de botes.')`
    )
    // UNA FILA POR VALOR, cada una con SU comentario (el orden depende del
    // `now()` de la transacción, así que se compara por comentario).
    expect(filas.rows).toHaveLength(2)
    expect(filas.rows.map((f) => f.comentario).sort()).toEqual([
      'Faltaba una sucursal en el reporte de botes.',
      'Se corrigió el archivo de devoluciones.'
    ])
    const porComentario = Object.fromEntries(filas.rows.map((f) => [f.comentario, f.valores]))
    // Y cada fila trae SU cambio, sin el comentario adentro (ese va en su
    // columna).
    expect(porComentario['Se corrigió el archivo de devoluciones.']).toMatchObject([
      { indicador_id: devoluciones, despues: 60 }
    ])
    expect(porComentario['Faltaba una sucursal en el reporte de botes.']).toMatchObject([
      { indicador_id: botes, despues: 90 }
    ])
  })

  it('el MISMO % modificado otra vez reemplaza la fila vieja: un comentario por valor', async () => {
    const r = await db.query<{ id: string }>(
      `select id from public.cierre_indicador
        where departamento = '${DEPTO}' and clave = 'transferencias_abiertas'`
    )
    const id = r.rows[0].id
    const una = JSON.stringify([
      { indicador_id: id, porcentaje: 40, comentario: 'Primer comentario de prueba del corte.' }
    ])
    const otra = JSON.stringify([
      { indicador_id: id, porcentaje: 80, comentario: 'Segundo comentario: el que queda.' }
    ])

    await conRol(EVALUADOR, async () => {
      await db.query(`select public.cierre_modificar_valores($1, $2, $3)`, [PERIODO, DEPTO, una])
      await db.query(`select public.cierre_modificar_valores($1, $2, $3)`, [PERIODO, DEPTO, otra])
    })

    const filas = await db.query<{ comentario: string }>(
      `select comentario from public.cierre_cambio
        where cierre_id = (select id from public.cierre where periodo = '${PERIODO}' and departamento = '${DEPTO}')
          and valores @> jsonb_build_array(jsonb_build_object('indicador_id', '${id}'))`
    )
    // UNA SOLA FILA para ese valor, y es la del ÚLTIMO comentario.
    expect(filas.rows).toHaveLength(1)
    expect(filas.rows[0].comentario).toBe('Segundo comentario: el que queda.')
  })
})

describe('cierres-indicadores.sql · los promedios', () => {
  const MODULO = '00000000-0000-0000-0000-000000000d01'
  const ITEM = '00000000-0000-0000-0000-000000000d02'
  const EV_NOV_1 = '00000000-0000-0000-0000-000000000e01'
  const EV_NOV_2 = '00000000-0000-0000-0000-000000000e02'
  const EV_OCT = '00000000-0000-0000-0000-000000000e03'
  const EV_DIC = '00000000-0000-0000-0000-000000000e04'
  // La SEGUNDA evaluación de la misma tienda (el caso «Castaño»), y dos más
  // de esa tienda que NO tienen información del ítem.
  const EV_NOV_2DA = '00000000-0000-0000-0000-000000000e05'
  const EV_EN_BLANCO = '00000000-0000-0000-0000-000000000e06'
  const EV_NO_APLICA = '00000000-0000-0000-0000-000000000e07'
  const SUC_A = '00000000-0000-0000-0000-00000000f001'
  const SUC_B = '00000000-0000-0000-0000-00000000f002'
  // El ítem de «Gestión de botes»: CUMPLE/NO CUMPLE, no conciliación.
  const ITEM_BOTES = '00000000-0000-0000-0000-00000000f003'
  const NOMBRE_ITEM = 'Muestra de conciliación del inventario "No Perecedero"'
  // El SEGUNDO punto automático: la conciliación de devoluciones, del mismo
  // módulo y con el mismo tipo — su propio ítem, «Devoluciones».
  const ITEM_DEV = '00000000-0000-0000-0000-000000000d03'
  const NOMBRE_ITEM_DEV = 'Devoluciones'

  beforeAll(async () => {
    // El módulo y el ítem EXACTOS que nombra la semilla.
    await db.query(
      `insert into public.modulos (id, nombre) values ($1, 'Movimientos del Inventario en sucursal')`,
      [MODULO]
    )
    await db.query(
      `insert into public.items (id, modulo_id, tipo, texto) values ($1, $2, 'CONCILIACION', $3)`,
      [ITEM, MODULO, NOMBRE_ITEM]
    )
    await db.query(
      `insert into public.items (id, modulo_id, tipo, texto) values ($1, $2, 'CONCILIACION', $3)`,
      [ITEM_DEV, MODULO, NOMBRE_ITEM_DEV]
    )

    // Cinco evaluaciones de noviembre (las que entran) y una en octubre y
    // otra en diciembre, que se quedan afuera por fecha. De noviembre, DOS son
    // de la MISMA tienda —una con datos y otra que no— para probar que las
    // evaluaciones en blanco no cuentan, y una de cada tienda para el resto.
    await db.query(
      `insert into public.sucursales (id, nombre) values
         ($1, 'Luxor Central'), ($2, 'Luxor Norte')`,
      [SUC_A, SUC_B]
    )
    await db.query(
      `insert into public.evaluaciones (id, fecha, sucursal_id) values
         ($1, '2026-11-10', $3), ($2, '2026-11-20', $4), ($5, '2026-10-15', null), ($6, '2026-12-05', null),
         ($7, '2026-11-15', $3), ($8, '2026-11-18', $3), ($9, '2026-11-22', $3)`,
      [EV_NOV_1, EV_NOV_2, SUC_A, SUC_B, EV_OCT, EV_DIC, EV_NOV_2DA, EV_EN_BLANCO, EV_NO_APLICA]
    )

    // Noviembre 1 (Central): los DOS productos cuadran → 100%.
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor)
       values ($1, $2, '{"productos":[{"teorica":5,"fisica":5},{"teorica":3,"fisica":3}]}')`,
      [EV_NOV_1, ITEM]
    )
    // Noviembre 2 (Norte): uno cuadra y el otro está marcado «sin hablador» —
    // entra en el denominador y NO cuenta como Match → 1 de 2 = 50%.
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor)
       values ($1, $2, '{"productos":[{"teorica":5,"fisica":5},{"teorica":10,"fisica":null,"sinHablador":true}]}')`,
      [EV_NOV_2, ITEM]
    )
    // La 2ª de Central: uno cuadra y el otro no → 50%. Con datos, así que SÍ
    // entra en el promedio de la tienda: (100 + 50) / 2 = 75.
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor)
       values ($1, $2, '{"productos":[{"teorica":4,"fisica":4},{"teorica":6,"fisica":2}]}')`,
      [EV_NOV_2DA, ITEM]
    )
    // La 3ª de Central está EN BLANCO: productos sin números. No hay
    // porcentaje que promediar —si contara, arrastraría la tienda a 0.
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor)
       values ($1, $2, '{"productos":[{"sku":"P1","teorica":null,"fisica":null}]}')`,
      [EV_EN_BLANCO, ITEM]
    )
    // La 4ª de Central está marcada «No aplica»: tampoco aporta información.
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor)
       values ($1, $2, '{"informativo":true,"productos":[{"teorica":8,"fisica":8}]}')`,
      [EV_NO_APLICA, ITEM]
    )
    // Octubre y diciembre: ni siquiera se cargan, pero igual se insertan para
    // probar que la fecha es la que corta.
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor)
       values ($1, $2, '{"productos":[{"teorica":1,"fisica":9}]}'),
              ($3, $2, '{"productos":[{"teorica":1,"fisica":9}]}')`,
      [EV_OCT, ITEM, EV_DIC]
    )
    // DEVOLUCIONES (el segundo punto automático): Central deja 1 de 2 → 50 %,
    // Norte deja todo cuadrado → 100 %: el total es (50 + 100) / 2 = 75.
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor)
       values ($1, $2, '{"productos":[{"teorica":4,"fisica":4},{"teorica":2,"fisica":1}]}'),
              ($3, $2, '{"productos":[{"teorica":6,"fisica":6}]}')`,
      [EV_NOV_1, ITEM_DEV, EV_NOV_2]
    )
  })

  it('el total es el PROMEDIO DE LA LISTA de sucursales, no el de las evaluaciones', async () => {
    await conRol(EVALUADOR, async () => {
      const r = await db.query<{
        r: Record<string, { promedio: number | null; items: number; evaluaciones: number; sucursales: unknown[] }>
      }>(`select public.cierre_promedios($1, $2) as r`, [PERIODO, DEPTO])
      expect(r.rows[0].r.conciliacion_inventario).toEqual({
        // El PROMEDIO SIMPLE de la columna de abajo: (75 + 50) / 2 = 62,5.
        // (Si fuera el promedio de las evaluaciones individuales daría
        // (100 + 50 + 50) / 3 = 66,67 — no es ese número.)
        promedio: 62.5,
        items: 1,
        // Las evaluaciones CON INFORMACIÓN de todo el período: 2 de Central
        // (las otras dos están en blanco / «No aplica») + 1 de Norte.
        evaluaciones: 3,
        // De qué tipo es el ítem: manda el desglose de SKU.
        tipo_item: 'CONCILIACION',
        // Los SKU, en cambio, se SUMAN entre tiendas: 4 + 2 escaneados,
        // 3 + 1 conciliados, 1 faltante, 1 No Match (el «sin hablador»).
        sku: {
          escaneados: 6,
          conciliados: 4,
          faltantes: 1,
          sobrantes: 0,
          sinDatos: 0,
          noMatch: 1
        },
        // …y el mismo promedio, desarmado por tienda (el que despliega la
        // pantalla), de la que más concilió a la que menos.
        sucursales: [
          {
            id: SUC_A,
            sucursal: 'Luxor Central',
            promedio: 75,
            evaluaciones: 2,
            sku: { escaneados: 4, conciliados: 3, faltantes: 1, sobrantes: 0, sinDatos: 0, noMatch: 0 }
          },
          {
            id: SUC_B,
            sucursal: 'Luxor Norte',
            promedio: 50,
            evaluaciones: 1,
            sku: { escaneados: 2, conciliados: 1, faltantes: 0, sobrantes: 0, sinDatos: 0, noMatch: 1 }
          }
        ]
      })
    })
  })

  it('la conciliación de devoluciones es el SEGUNDO punto automático, con su propio ítem', async () => {
    await conRol(EVALUADOR, async () => {
      const r = await db.query<{
        r: Record<
          string,
          { promedio: number | null; items: number; evaluaciones: number; sku: Record<string, number>; sucursales: unknown[] }
        >
      }>(`select public.cierre_promedios($1, $2) as r`, [PERIODO, DEPTO])
      // La semilla apuntó modulo/item para ESTA clave: sin ese puntero la
      // clave ni aparecería en la respuesta (el loop sólo mira los
      // indicadores con módulo e ítem cargados).
      expect(r.rows[0].r.conciliacion_devoluciones).toEqual({
        promedio: 75,
        items: 1,
        // Las dos evaluaciones CON datos del ítem (las de noviembre): la de
        // Central con 1 de 2 cuadrado y la de Norte con todo cuadrado.
        evaluaciones: 2,
        tipo_item: 'CONCILIACION',
        sku: { escaneados: 3, conciliados: 2, faltantes: 1, sobrantes: 0, sinDatos: 0, noMatch: 0 },
        // El PROMEDIO DE LA LISTA: (50 + 100) / 2 = 75 — misma regla que el
        // punto de inventario, que sigue intacto con SU ítem. La lista viene
        // ordenada por promedio descendente (`order by ps.promedio desc`).
        sucursales: [
          {
            id: SUC_B,
            sucursal: 'Luxor Norte',
            promedio: 100,
            evaluaciones: 1,
            sku: { escaneados: 1, conciliados: 1, faltantes: 0, sobrantes: 0, sinDatos: 0, noMatch: 0 }
          },
          {
            id: SUC_A,
            sucursal: 'Luxor Central',
            promedio: 50,
            evaluaciones: 1,
            sku: { escaneados: 2, conciliados: 1, faltantes: 1, sobrantes: 0, sinDatos: 0, noMatch: 0 }
          }
        ]
      })
      // Los DOS puntos automáticos conviven en la misma corrida de la RPC.
      expect(r.rows[0].r.conciliacion_inventario.promedio).toBe(62.5)
    })
  })

  it('una evaluación sin información de la MISMA tienda no mueve nada', async () => {
    await conRol(EVALUADOR, async () => {
      const leer = async () => {
        const r = await db.query<{ r: Record<string, unknown> }>(
          `select public.cierre_promedios($1, $2) as r`,
          [PERIODO, DEPTO]
        )
        return r.rows[0].r.conciliacion_inventario
      }
      const antes = await leer()

      // OTRA evaluación de Central con el ítem en blanco: si contara como 0%,
      // la tienda bajaría de 75 y el total de 62,5 — y el listado diría
      // «3 evaluaciones» de Central en vez de 2 (el caso «Castaño»: dos
      // evaluaciones y sólo una con información).
      await db.query(
        `insert into public.evaluaciones (id, fecha, sucursal_id)
         values ('00000000-0000-0000-0000-000000000e08', '2026-11-25', $1)`,
        [SUC_A]
      )
      await db.query(
        `insert into public.respuestas (evaluacion_id, item_id, valor)
         values ('00000000-0000-0000-0000-000000000e08', $1, '{"productos":[{"sku":"P2"}]}')`,
        [ITEM]
      )

      expect(await leer()).toEqual(antes)
    })
  })

  it('si el módulo o el ítem no están en el catálogo no inventa un cero', async () => {
    await conRol(LIDER, async () => {
      await db.query(
        `insert into public.cierre_indicador (departamento, clave, nombre, fuente, peso, objetivo, orden, modulo, item)
         values ('Prueba', 'sin_item', 'Punto sin ítem', 'EVALUACION', 100, 95, 1, 'Módulo que no existe', 'Ítem que no existe')`
      )
    })
    await conRol(EVALUADOR, async () => {
      const r = await db.query<{ r: Record<string, { promedio: number | null; items: number; evaluaciones: number }> }>(
        `select public.cierre_promedios($1, 'Prueba') as r`,
        [PERIODO]
      )
      expect(r.rows[0].r.sin_item).toEqual({
        promedio: null,
        items: 0,
        evaluaciones: 0,
        tipo_item: null,
        sku: { escaneados: 0, conciliados: 0, faltantes: 0, sobrantes: 0, sinDatos: 0, noMatch: 0 },
        sucursales: []
      })
    })
  })

  it('Gestión de botes cuenta las EVALUACIONES donde el ítem cumple (CUMPLE/NO CUMPLE)', async () => {
    // El ítem es de tipo CUMPLE/NO CUMPLE, no de conciliación: N = las
    // evaluaciones con datos y el % = las que cumplen / N. La semilla ya
    // apuntó `conciliacion_botes` a este ítem, así que sólo hay que crearlo
    // y responderlo.
    await db.query(
      `insert into public.items (id, modulo_id, tipo, texto) values ($1, $2, 'CUMPLE_NO_CUMPLE', 'Botes registrados')`,
      [ITEM_BOTES, MODULO]
    )
    // De las cuatro evaluaciones de noviembre, DOS responden: una cumple y
    // la otra no. Las otras no tienen datos de este ítem y no cuentan en N.
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor) values
         ($1, $2, '{"value": true}'),
         ($3, $2, '{"value": false}')`,
      [EV_NOV_1, ITEM_BOTES, EV_NOV_2]
    )

    await conRol(EVALUADOR, async () => {
      const r = await db.query<{
        r: Record<
          string,
          {
            promedio: number | null
            items: number
            evaluaciones: number
            tipo_item: string | null
            sku: unknown
            sucursales: unknown[]
          }
        >
      }>(`select public.cierre_promedios($1, $2) as r`, [PERIODO, DEPTO])
      expect(r.rows[0].r.conciliacion_botes).toEqual({
        // (100 + 0) / 2 = 50: el PROMEDIO DE LA LISTA, la misma regla que el
        // resto de los puntos — pero acá el % es de EVALUACIONES donde cumple.
        promedio: 50,
        items: 1,
        evaluaciones: 2,
        tipo_item: 'CUMPLE_NO_CUMPLE',
        // Sin SKU que desglosar: la pantalla no pinta esas columnas.
        sku: null,
        sucursales: [
          { id: SUC_A, sucursal: 'Luxor Central', promedio: 100, evaluaciones: 1 },
          { id: SUC_B, sucursal: 'Luxor Norte', promedio: 0, evaluaciones: 1 }
        ]
      })
    })
  })

  it('un CHECKLIST promedia sus PUNTOS MARCADOS por evaluación', async () => {
    // «Exhibiciones» de Importados es el ítem IMPORTADOS del módulo
    // Operaciones de sucursal: un CHECKLIST con puntos en cada opción.
    const ITEM_CHK = '00000000-0000-0000-0000-00000000f005'
    const OPCIONES = '[{"id":"a","puntos":1},{"id":"b","puntos":1},{"id":"c","puntos":1}]'
    await db.query(
      `insert into public.items (id, modulo_id, tipo, texto, opciones)
       values ($1, $2, 'CHECKLIST', 'Exhibición de prueba', $3)`,
      [ITEM_CHK, MODULO, OPCIONES]
    )
    // Una evaluación marca 1 de 3 (33,33 %) y otra 2 de 3 (66,67 %).
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor) values
         ($1, $2, '{"selected":["a"]}'),
         ($3, $2, '{"selected":["a","b"]}')`,
      [EV_NOV_1, ITEM_CHK, EV_NOV_2]
    )
    await conRol(LIDER, async () => {
      await db.query(
        `insert into public.cierre_indicador
           (departamento, clave, nombre, fuente, peso, objetivo, orden, modulo, item)
         values ('Inventario', 'checklist_prueba', 'Checklist', 'EVALUACION', 1, 95, 11,
                 'Movimientos del Inventario en sucursal', 'Exhibición de prueba')`
      )
    })

    await conRol(EVALUADOR, async () => {
      const r = await db.query<{
        r: Record<
          string,
          {
            promedio: number | null
            items: number
            evaluaciones: number
            tipo_item: string | null
            sku: unknown
            sucursales: { sucursal: string; promedio: number }[]
          }
        >
      }>(`select public.cierre_promedios($1, $2) as r`, [PERIODO, DEPTO])
      expect(r.rows[0].r.checklist_prueba).toMatchObject({
        // (33,33 + 66,67) / 2 = 50: el PROMEDIO DE LA LISTA, como siempre.
        promedio: 50,
        items: 1,
        evaluaciones: 2,
        tipo_item: 'CHECKLIST',
        // Sin SKU que desglosar en un checklist.
        sku: null
      })
      // De la que más cumplió a la que menos.
      expect(r.rows[0].r.checklist_prueba.sucursales).toMatchObject([
        { sucursal: 'Luxor Norte', promedio: 66.67 },
        { sucursal: 'Luxor Central', promedio: 33.33 }
      ])
    })
  })

  it('el filtro de DEPARTAMENTO cuenta sólo los SKU de ese departamento', async () => {
    // La muestra No Perecedero trae SKU de varios departamentos y cada KPI
    // cuenta los suyos: `sku_departamento` los separa.
    const ITEM_FILTRO = '00000000-0000-0000-0000-00000000f004'
    await db.query(
      `insert into public.items (id, modulo_id, tipo, texto)
       values ($1, $2, 'CONCILIACION', 'Filtro por departamento')`,
      [ITEM_FILTRO, MODULO]
    )
    // Dos indicadores sobre el MISMO ítem: uno filtrando a IMPORTADOS y otro
    // sin filtro, para ver la diferencia con los mismos datos. OJO: el campo
    // `modulo` guarda el NOMBRE del módulo, no su id (así lo empareja la RPC).
    await conRol(LIDER, async () => {
      await db.query(
        `insert into public.cierre_indicador
           (departamento, clave, nombre, fuente, peso, objetivo, orden, modulo, item, sku_departamento)
         values ('Inventario', 'filtrada', 'Filtrada', 'EVALUACION', 1, 95, 9,
                 'Movimientos del Inventario en sucursal', 'Filtro por departamento', 'IMPORTADOS'),
                ('Inventario', 'sin_filtro', 'Sin filtro', 'EVALUACION', 1, 95, 10,
                 'Movimientos del Inventario en sucursal', 'Filtro por departamento', null)`
      )
    })
    // DOS SKU de IMPORTADOS que cuadran y uno de COSMETICOS que no.
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor)
       values ($1, $2,
 '{"productos":[{"teorica":4,"fisica":4,"departamento":"IMPORTADOS"},{"teorica":4,"fisica":4,"departamento":"IMPORTADOS"},{"teorica":4,"fisica":2,"departamento":"COSMETICOS"}]}')`,
      [EV_NOV_1, ITEM_FILTRO]
    )

    await conRol(EVALUADOR, async () => {
      const r = await db.query<{
        r: Record<string, { promedio: number | null; evaluaciones: number; sku: Record<string, number> }>
      }>(`select public.cierre_promedios($1, $2) as r`, [PERIODO, DEPTO])
      // Filtrado: sólo los 2 SKU de IMPORTADOS, los dos cuadran → 100 %.
      expect(r.rows[0].r.filtrada).toMatchObject({ promedio: 100, evaluaciones: 1 })
      expect(r.rows[0].r.filtrada.sku).toMatchObject({ escaneados: 2, conciliados: 2 })
      // Sin filtro: los 3 SKU (el de COSMETICOS no cuadra) → 2 de 3 = 66,67.
      expect(r.rows[0].r.sin_filtro).toMatchObject({ promedio: 66.67, evaluaciones: 1 })
      expect(r.rows[0].r.sin_filtro.sku).toMatchObject({ escaneados: 3, conciliados: 2 })
    })
  })

  it('el promedio es el mismo para cualquiera que lo pida (RLS de evaluaciones aparte)', async () => {
    // La RPC es `security definer`: el promedio es del PERÍODO y no de lo
    // que cada uno pueda ver, así que un Evaluador sin módulos asignados
    // promedia igual que el Líder. El que no cierra (Gerente TH) no entra.
    await conRol(GERENTE_TH, async () => {
      await expect(
        db.query(`select public.cierre_promedios($1, $2)`, [PERIODO, DEPTO])
      ).rejects.toThrow(/No tenés permiso/)
    })
    await conAnon(async () => {
      await expect(
        db.query(`select public.cierre_promedios($1, $2)`, [PERIODO, DEPTO])
      ).rejects.toThrow(/permission denied/i)
    })
  })

  it('un punto que apunta al MÓDULO ENTERO promedia `puntuacion` de SU departamento', async () => {
    /* «Evaluación del CENDIS» no es un ítem: es el módulo completo que
       contesta el departamento Importados. Apuntando a un ítem que nadie
       contesta, el punto se quedaba en 0 evaluaciones para siempre — el
       caso real: 71,88 % de la evaluación del 30/11. */
    const MOD_CENDIS = '00000000-0000-0000-0000-000000000a01'
    const DEPARTAMENTO = '00000000-0000-0000-0000-00000000d001'
    const EV_DEPTO = '00000000-0000-0000-0000-000000000e77'
    // Otra evaluación de OTRO departamento, con otra puntuacion: no cuenta.
    const EV_OTRO = '00000000-0000-0000-0000-000000000e78'

    await db.query(`insert into public.modulos (id, nombre) values ($1, 'Evaluación CENDIS Importados')`, [MOD_CENDIS])
    // Dos CHECKLIST con opciones con puntos, como los reales del módulo:
    // uno queda al 100 % y el otro al 50 % (1 de 2 puntos marcados).
    await db.query(
      `insert into public.items (id, modulo_id, tipo, texto, opciones, orden) values
         ($1, $2, 'CHECKLIST', 'SEGURIDAD Y SALUD LABORAL',
          '[{"id":"a","puntos":1}]'::jsonb, 1),
         ($3, $2, 'CHECKLIST', 'Proceso de despacho',
          '[{"id":"a","puntos":1},{"id":"b","puntos":1}]'::jsonb, 2)`,
      ['00000000-0000-0000-0000-000000000a02', MOD_CENDIS, '00000000-0000-0000-0000-000000000a03']
    )
    // El módulo sólo está asignado a ESTE departamento.
    await db.query(`insert into public.departamento_modulos (departamento_id, modulo_id) values ($1, $2)`, [
      DEPARTAMENTO,
      MOD_CENDIS
    ])
    await db.query(
      `insert into public.evaluaciones (id, fecha, departamento_id, puntuacion) values
         ($1, '2026-11-30', $2, 71.88),
         ($3, '2026-11-15', '00000000-0000-0000-0000-00000000d002', 10)`,
      [EV_DEPTO, DEPARTAMENTO, EV_OTRO]
    )
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor) values
         ($1, '00000000-0000-0000-0000-000000000a02', '{"selected":["a"]}'),
         ($1, '00000000-0000-0000-0000-000000000a03', '{"selected":["a"]}')`,
      [EV_DEPTO]
    )
    await conRol(LIDER, async () => {
      await db.query(
        `insert into public.cierre_indicador
           (departamento, clave, nombre, fuente, peso, objetivo, orden, modulo, item)
         values ($1, 'cendis_modulo', 'CENDIS', 'EVALUACION', 20, 95, 1, $2, null)`,
        [DEPTO, 'Evaluación CENDIS Importados']
      )
    })

    await conRol(EVALUADOR, async () => {
      const r = await db.query<{
        r: Record<
          string,
          {
            promedio: number | null
            evaluaciones: number
            items: number
            tipo_item: string | null
            columnas: string[]
            por_item: Record<string, number>
            sucursales: { sucursal: string; evaluaciones: number; por_item: Record<string, number> }[]
          }
        >
      }>(`select public.cierre_promedios($1, $2) as r`, [PERIODO, DEPTO])
      // SÓLO la del departamento dueño del módulo: 71,88, no el 10 del otro.
      expect(r.rows[0].r.cendis_modulo).toMatchObject({
        promedio: 71.88,
        evaluaciones: 1,
        items: 2,
        tipo_item: 'MODULO'
      })
      // Las COLUMNAS de la tabla son los ítems del módulo, en su orden, y
      // traen el % de cada uno — el desglose reemplaza al de SKU.
      expect(r.rows[0].r.cendis_modulo.columnas).toEqual([
        'SEGURIDAD Y SALUD LABORAL',
        'Proceso de despacho'
      ])
      expect(r.rows[0].r.cendis_modulo.por_item).toEqual({
        'SEGURIDAD Y SALUD LABORAL': 100,
        'Proceso de despacho': 50
      })
      expect(r.rows[0].r.cendis_modulo.sucursales).toMatchObject([
        {
          sucursal: 'Departamento centralizado',
          evaluaciones: 1,
          por_item: { 'SEGURIDAD Y SALUD LABORAL': 100, 'Proceso de despacho': 50 }
        }
      ])
    })
  })

  it('un punto que apunta a un ARRAY de módulos también desglosa POR ÍTEM', async () => {
    /* «Evaluación del CENDIS» de Almacén apunta por `modulos` (array), no
       por módulo + ítem. Esa rama calculaba el total con `puntaje_de_modulo`
       pero NO mandaba `columnas` ni `por_item`, así que el detalle salía sin
       ninguna columna — era la única forma de punto automático sin desglose.
       El caso real: 56,25 % con 75 / 37,5 / 0 en los tres ítems. */
    const MOD_ARRAY = '00000000-0000-0000-0000-000000000a21'
    const EV_ARRAY = '00000000-0000-0000-0000-000000000e79'
    const ITEM_A = '00000000-0000-0000-0000-000000000a22'
    const ITEM_B = '00000000-0000-0000-0000-000000000a23'
    const SUC_C = '00000000-0000-0000-0000-00000000f077'

    await db.query(`insert into public.modulos (id, nombre) values ($1, 'Módulo de array (prueba)')`, [MOD_ARRAY])
    // Dos CHECKLIST como los reales: uno queda al 100 % y otro al 50 %.
    await db.query(
      `insert into public.items (id, modulo_id, tipo, texto, opciones, orden) values
         ($1, $2, 'CHECKLIST', 'SEGURIDAD Y SALUD LABORAL',
          '[{"id":"a","puntos":1}]'::jsonb, 1),
         ($3, $2, 'CHECKLIST', 'Proceso de despacho',
          '[{"id":"a","puntos":1},{"id":"b","puntos":1}]'::jsonb, 2)`,
      [ITEM_A, MOD_ARRAY, ITEM_B]
    )
    await db.query(`insert into public.sucursales (id, nombre) values ($1, 'Sucursal de prueba')`, [SUC_C])
    await db.query(`insert into public.evaluaciones (id, fecha, sucursal_id) values ($1, '2026-11-30', $2)`, [
      EV_ARRAY,
      SUC_C
    ])
    await db.query(
      `insert into public.respuestas (evaluacion_id, item_id, valor) values
         ($1, $2, '{"selected":["a"]}'),
         ($1, $3, '{"selected":["a"]}')`,
      [EV_ARRAY, ITEM_A, ITEM_B]
    )
    await conRol(LIDER, async () => {
      await db.query(
        `insert into public.cierre_indicador
           (departamento, clave, nombre, fuente, peso, objetivo, orden, modulos)
         values ($1, 'cendis_array', 'CENDIS de array', 'EVALUACION', 20, 95, 99, $2)`,
        [DEPTO, ['Módulo de array (prueba)']]
      )
    })

    await conRol(EVALUADOR, async () => {
      const r = await db.query<{
        r: Record<
          string,
          {
            promedio: number | null
            evaluaciones: number
            tipo_item: string | null
            columnas: string[]
            por_item: Record<string, number>
            por_evaluacion: { sucursal: string; fecha: string; puntaje: number }[]
            sucursales: { sucursal: string; por_item: Record<string, number> }[]
          }
        >
      }>(`select public.cierre_promedios($1, $2) as r`, [PERIODO, DEPTO])

      const punto = r.rows[0].r.cendis_array
      // El total sigue saliendo de `puntaje_de_modulo` (1,5 de 2 = 75) y la
      // forma del punto sigue siendo de array…
      expect(punto).toMatchObject({ promedio: 75, evaluaciones: 1, tipo_item: 'MODULOS' })
      // …PERO ahora también trae las COLUMNAS de los ítems, en su orden…
      expect(punto.columnas).toEqual(['SEGURIDAD Y SALUD LABORAL', 'Proceso de despacho'])
      // …y el % de cada uno: 1 de 1 = 100, 1 de 2 = 50.
      expect(punto.por_item).toEqual({ 'SEGURIDAD Y SALUD LABORAL': 100, 'Proceso de despacho': 50 })
      // Y por fila, para que la tabla tenga de dónde pintar cada unidad.
      expect(punto.sucursales).toMatchObject([
        { sucursal: 'Sucursal de prueba', por_item: { 'SEGURIDAD Y SALUD LABORAL': 100, 'Proceso de despacho': 50 } }
      ])
      // LA FILA POR EVALUACIÓN: sucursal, fecha y el puntaje final — el
      // desglose que pide «Gestión operativa», que además es el único que
      // trae la FECHA (la lista por sucursal no la tiene).
      expect(punto.por_evaluacion).toEqual([
        { sucursal: 'Sucursal de prueba', fecha: '2026-11-30', puntaje: 75 }
      ])
    })
  })
})

