import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { bloqueSql } from './supabaseSql'

/**
 * acuerdos-comerciales.sql, ejecutado en un Postgres de verdad.
 *
 * POR QUÉ EXISTE ESTE TEST
 * ------------------------
 * El módulo se apoya en TRES permisos distintos y sólo la base los garantiza:
 *
 *  1. COOR_ACU crea y gestiona —catálogo, proveedores, espacios, acuerdos—
 *     y el AUD_EX registra cobros; el LÍDER SÓLO VE (así lo pidió el usuario
 *     y es lo que este test protege: que el Líder no escriba acá).
 *  2. Las formas: el solape de fechas no es un `check` (lo valida la
 *     pantalla) pero sí lo es `fecha_fin >= fecha_inicio`, el monto > 0 y
 *     la unicidad (sucursal, código) del espacio.
 *  3. Los catálogos nacen sembrados: diez tipos de espacio y las opciones
 *     del formulario.
 *
 * Acá se corre el bloque TAL CÓMO está en `supabase/schema.sql`, dos veces
 * (idempotente), sobre un espejo mínimo de las tablas que toca.
 */

const DDL = `
  -- Roles de Supabase: sin ellos el "to authenticated" de las políticas falla.
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$;

  -- Supabase: esquema auth con su uid() (session en Supabase, settings acá).
  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;

  do $$ begin
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
  end $$;

  -- Supabase: storage, que es donde viven las políticas de planos y comprobantes.
  create schema if not exists storage;
  create table if not exists storage.buckets (id text primary key, name text, public boolean default false);
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text,
    name text
  );

  -- Espejo mínimo de profiles e invitaciones: el bloque rehace su check
  -- de rol, así que las dos tablas tienen que existir con esa forma.
  create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    nombre text not null default '',
    usuario text not null default '',
    rol text not null default 'SIN_ROL'
      check (rol in ('SIN_ROL','LIDER','EVALUADOR','GERENTE_S','GERENTE_C','GERENTE_TH','JUEZ','GERENTE_TI','TECNICO_TI','COOR_ACU','AUD_EX')),
    sucursal_id uuid,
    activo boolean not null default true
  );

  create table public.invitaciones (
    id uuid primary key default gen_random_uuid(),
    email text not null,
    usuario text not null default '',
    rol text not null
      check (rol in ('LIDER','EVALUADOR','GERENTE_S','GERENTE_C','GERENTE_TH','JUEZ','GERENTE_TI','TECNICO_TI','COOR_ACU','AUD_EX')),
    sucursal_id uuid,
    token text not null unique default gen_random_uuid()::text,
    usado boolean not null default false
  );

  create table public.sucursales (
    id uuid primary key default gen_random_uuid(),
    nombre text not null,
    -- Las DOS columnas reales que usa la importación: shop_id es con lo que
    -- se casa la «Localización» del archivo y activa filtra la lista.
    shop_id text,
    activa boolean not null default true
  );

  -- La función puede_ver_vista vive en el bloque accesos-vistas.sql y este
  -- bloque la llama (el veto por persona de cada sección). Espejo mínimo:
  -- sin filas de acceso devuelve SIEMPRE el default, que es la regla del rol
  -- — que es exactamente lo que este test espera del módulo.
  create or replace function public.puede_ver_vista(p_vista text, p_defecto boolean default true)
  returns boolean language sql stable security definer set search_path = public as $$
    select p_defecto;
  $$;
`

const LIDER = '00000000-0000-0000-0000-000000000a01'
const COOR = '00000000-0000-0000-0000-000000000a02'
const AUD = '00000000-0000-0000-0000-000000000a03'
const EVALUADOR = '00000000-0000-0000-0000-000000000a04'
const SUCURSAL = '00000000-0000-0000-0000-000000000a05'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(DDL)
  await db.exec(
    `insert into auth.users (id) values ('${LIDER}'), ('${COOR}'), ('${AUD}'), ('${EVALUADOR}')`
  )
  await db.exec(
    `insert into public.sucursales (id, nombre, shop_id) values ('${SUCURSAL}', 'Luxor Central', '9')`
  )
  await db.exec(
    `insert into public.profiles (id, nombre, rol, sucursal_id) values
       ('${LIDER}', 'Ana Líder', 'LIDER', null),
       ('${COOR}', 'Caro Coordinadora', 'COOR_ACU', null),
       ('${AUD}', 'Alvaro Auditor', 'AUD_EX', null),
       ('${EVALUADOR}', 'Eva Evaluador', 'EVALUADOR', '${SUCURSAL}')`
  )
  // Primera corrida… y la segunda: el bloque tiene que ser idempotente.
  await db.exec(bloqueSql('acuerdos-comerciales.sql'))
  await db.exec(bloqueSql('acuerdos-comerciales.sql'))
})

afterAll(async () => {
  await db.close()
})

/** La sesión se hace pasar por este usuario: es lo que `auth.uid()` devuelve. */
async function como(usuario: string | null): Promise<void> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [usuario ?? ''])
}

/**
 * Baja al rol `authenticated` para que el RLS se aplique de verdad y corre
 * `fn` en esa sesión. La conexión de pglite es `postgres`, que es el DUEÑO
 * de las tablas y bypasea RLS. Siempre vuelve al rol original.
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

async function contar(sql: string): Promise<number> {
  const r = await db.query(sql)
  return Number((r.rows[0] as { n: string | number }).n)
}

describe('acuerdos-comerciales.sql · los catálogos nacen sembrados', () => {
  it('trece tipos de espacio y las seis opciones del formulario', async () => {
    // Los diez de la pantalla más los TRES que trae el archivo de
    // importación (Redes sociales, Espacios adicionales y Encarte).
    expect(await contar(`select count(*)::int as n from public.acuerdo_tipo_espacio`)).toBe(13)
    expect(
      await contar(`select count(*)::int as n from public.acuerdo_catalogo where clase = 'FRECUENCIA'`)
    ).toBe(4)
    expect(
      await contar(`select count(*)::int as n from public.acuerdo_catalogo where clase = 'TIPO_PAGO'`)
    ).toBe(2)
  })

  it('una opción repetida no entra (unicidad de clase + valor)', async () => {
    await expect(
      db.query(`insert into public.acuerdo_catalogo (clase, valor) values ('FRECUENCIA', 'Mensual')`)
    ).rejects.toThrow(/duplicate|unique/i)
  })
})

describe('acuerdos-comerciales.sql · quién escribe qué', () => {
  let espacio = ''
  let acuerdo = ''

  it('el Coordinador crea proveedor, espacio y acuerdo', async () => {
    await conRol(COOR, async () => {
      await db.query(
        `insert into public.acuerdo_proveedor (nombre, contacto, color)
         values ('Publicidad Norte', '0414-123', '#0b2545')`
      )
      const suc = await db.query<{ id: string }>(`select id from public.sucursales limit 1`)
      const tipo = await db.query<{ id: string }>(`select id from public.acuerdo_tipo_espacio limit 1`)
      const proveedor = await db.query<{ id: string }>(`select id from public.acuerdo_proveedor limit 1`)

      await db.query(
        `insert into public.acuerdo_espacio (sucursal_id, tipo_id, codigo, detalle, x, y)
         values ($1, $2, 'G-03', 'Entrada, a la derecha', 12.5, 40)`,
        [suc.rows[0].id, tipo.rows[0].id]
      )
      const esp = await db.query<{ id: string }>(`select id from public.acuerdo_espacio limit 1`)
      espacio = esp.rows[0].id

      await db.query(
        `insert into public.acuerdo_comercial (espacio_id, proveedor_id, fecha_inicio, fecha_fin, monto_usd, frecuencia, tipo_pago)
         values ($1, $2, '2026-01-01', '2026-12-31', 120, 'Mensual', 'Nota de crédito')`,
        [espacio, proveedor.rows[0].id]
      )
      const acu = await db.query<{ id: string }>(`select id from public.acuerdo_comercial limit 1`)
      acuerdo = acu.rows[0].id
    })

    // El Auditor no crea acuerdos: eso es del Coordinador.
    await conRol(AUD, async () => {
      await expect(
        db.query(
          `insert into public.acuerdo_comercial (espacio_id, proveedor_id, fecha_inicio, fecha_fin, monto_usd, frecuencia, tipo_pago)
           values ($1, (select id from public.acuerdo_proveedor limit 1), '2026-01-01', '2026-06-30', 50, 'Mensual', 'Factura')`,
          [espacio]
        )
      ).rejects.toThrow(/row-level security/i)
    })

    // Y el Coordinador no registra cobros: eso es del Auditor.
    await conRol(COOR, async () => {
      await expect(
        db.query(
          `insert into public.acuerdo_cobro (acuerdo_id, fecha, monto) values ($1, '2026-01-15', 120)`,
          [acuerdo]
        )
      ).rejects.toThrow(/row-level security/i)
    })
  })

  it('el Auditor registra el cobro y el Coordinador lo ve', async () => {
    await conRol(AUD, async () => {
      await db.query(
        `insert into public.acuerdo_cobro (acuerdo_id, fecha, monto)
         select id, '2026-01-15', 120 from public.acuerdo_comercial limit 1`
      )
    })
    await conRol(COOR, async () => {
      expect(await contar(`select count(*)::int as n from public.acuerdo_cobro`)).toBe(1)
    })
  })

  it('el LÍDER sólo ve: no escribe ni acuerdos ni cobros', async () => {    await conRol(LIDER, async () => {
      expect(await contar(`select count(*)::int as n from public.acuerdo_comercial`)).toBe(1)
      expect(await contar(`select count(*)::int as n from public.acuerdo_espacio`)).toBe(1)

      await expect(
        db.query(`insert into public.acuerdo_proveedor (nombre) values ('El que no debe')`)
      ).rejects.toThrow(/row-level security/i)

      // UPDATE sin error pero SIN filas: la política lo deja afuera.
      const r = await db.query(
        `update public.acuerdo_comercial set monto_usd = 999 where id = $1 returning id`,
        [acuerdo]
      )
      expect(r.rows).toHaveLength(0)
    })

    // El evaluador ni ve las cifras.
    await conRol(EVALUADOR, async () => {
      expect(await contar(`select count(*)::int as n from public.acuerdo_comercial`)).toBe(0)
      expect(await contar(`select count(*)::int as n from public.acuerdo_proveedor`)).toBe(0)
    })
  })

  it('el Coordinador ELIMINA el acuerdo y sus cobros se van en cascada', async () => {
    // El cobro lo registró el Auditor; el borrado lo hace el Coordinador.
    await conRol(COOR, async () => {
      const r = await db.query(`delete from public.acuerdo_comercial where id = $1 returning id`, [acuerdo])
      expect(r.rows).toHaveLength(1)
    })

    // Se fue él y —por el `on delete cascade`— también su cobro.
    expect(await contar(`select count(*)::int as n from public.acuerdo_comercial`)).toBe(0)
    expect(await contar(`select count(*)::int as n from public.acuerdo_cobro`)).toBe(0)

    // El Auditor ya no tiene nada que cobrar, pero sigue pudiendo leer.
    await conRol(AUD, async () => {
      expect(await contar(`select count(*)::int as n from public.acuerdo_comercial`)).toBe(0)
    })

    // Ningún otro rol puede borrar: la política sigue siendo del Coordinador.
    await conRol(LIDER, async () => {
      const r = await db.query(`delete from public.acuerdo_comercial`)
      expect(r.rows).toHaveLength(0)
    })
  })
})

describe('acuerdos-comerciales.sql · la forma', () => {
  it('la fecha final no puede ser anterior a la inicial, ni el monto en cero', async () => {
    await expect(
      db.query(
        `insert into public.acuerdo_comercial (espacio_id, proveedor_id, fecha_inicio, fecha_fin, monto_usd, frecuencia, tipo_pago)
         values ((select id from public.acuerdo_espacio limit 1), (select id from public.acuerdo_proveedor limit 1),
                 '2026-05-01', '2026-04-01', 10, 'Mensual', 'Factura')`
      )
    ).rejects.toThrow(/acuerdo_fechas_chk|check/i)

    await expect(
      db.query(
        `insert into public.acuerdo_comercial (espacio_id, proveedor_id, fecha_inicio, fecha_fin, monto_usd, frecuencia, tipo_pago)
         values ((select id from public.acuerdo_espacio limit 1), (select id from public.acuerdo_proveedor limit 1),
                 '2026-05-01', '2026-06-01', 0, 'Mensual', 'Factura')`
      )
    ).rejects.toThrow(/monto_usd|check/i)
  })

  it('un espacio no se repite en la misma sucursal (código único)', async () => {
    await expect(
      db.query(
        `insert into public.acuerdo_espacio (sucursal_id, tipo_id, codigo, x, y)
         select sucursal_id, tipo_id, 'G-03', 50, 50 from public.acuerdo_espacio limit 1`
      )
    ).rejects.toThrow(/duplicate|unique/i)
  })

  it('las posiciones están dentro del plano (0 a 100)', async () => {
    await expect(
      db.query(
        `insert into public.acuerdo_espacio (sucursal_id, tipo_id, codigo, x, y)
         select sucursal_id, tipo_id, 'FUERA', 150, 50 from public.acuerdo_espacio limit 1`
      )
    ).rejects.toThrow(/acuerdo_espacio_x_check|check/i)
  })

  it('la forma es punto, cuadro o círculo (y el tamaño, dentro del plano)', async () => {    await expect(
      db.query(
        `insert into public.acuerdo_espacio (sucursal_id, tipo_id, codigo, x, y, forma)
         select sucursal_id, tipo_id, 'FORMA-RARA', 10, 10, 'triangulo' from public.acuerdo_espacio limit 1`
      )
    ).rejects.toThrow(/acuerdo_espacio_forma_chk|check/i)

    await expect(
      db.query(
        `insert into public.acuerdo_espacio (sucursal_id, tipo_id, codigo, x, y, forma, ancho, alto)
         select sucursal_id, tipo_id, 'ANCHO-GORDO', 10, 10, 'rectangulo', 150, 10 from public.acuerdo_espacio limit 1`
      )
    ).rejects.toThrow(/acuerdo_espacio_ancho_chk|check/i)

    // Un punto dibujado a mano queda con tamaño cero, y eso está permitido.
    await db.query(
      `insert into public.acuerdo_espacio (sucursal_id, tipo_id, codigo, x, y, forma, ancho, alto)
       select sucursal_id, tipo_id, 'PUNTO-OK', 10, 10, 'punto', 0, 0 from public.acuerdo_espacio limit 1`
    )
  })
})

describe('acuerdos-comerciales.sql · los días de corte', () => {
  it('la columna guarda enteros de 1 a 31 y afuera de ese rango no entra', async () => {
    const cols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'acuerdo_comercial'`
    )
    expect(cols.rows.map((c) => c.column_name)).toContain('dias_corte')

    await conRol(COOR, async () => {
      // Un corte válido se guarda tal cual.
      const creado = await db.query<{ id: string }>(
        `insert into public.acuerdo_comercial (espacio_id, proveedor_id, fecha_inicio, fecha_fin, monto_usd, frecuencia, dias_corte, tipo_pago)
         values ((select id from public.acuerdo_espacio limit 1), (select id from public.acuerdo_proveedor limit 1),
                 '2026-06-01', '2026-08-31', 90, 'Trimestral', array[15, 25]::smallint[], 'Factura')
         returning id`
      )
      const guardado = await db.query<{ dias_corte: number[] | null }>(
        `select dias_corte from public.acuerdo_comercial where id = $1`,
        [creado.rows[0].id]
      )
      expect(guardado.rows[0].dias_corte).toEqual([15, 25])

      // 60 no es día de ningún mes: lo rechaza la forma (acuerdo_corte_chk).
      await expect(
        db.query(
          `insert into public.acuerdo_comercial (espacio_id, proveedor_id, fecha_inicio, fecha_fin, monto_usd, frecuencia, dias_corte, tipo_pago)
           values ((select id from public.acuerdo_espacio limit 1), (select id from public.acuerdo_proveedor limit 1),
                   '2026-09-01', '2026-11-30', 90, 'Trimestral', array[60]::smallint[], 'Factura')`
        )
      ).rejects.toThrow(/acuerdo_corte_chk|check/i)

      // Y sin columna (acuerdo viejo) todo sigue funcionando: es `null`.
      const sinCorte = await db.query<{ id: string }>(
        `insert into public.acuerdo_comercial (espacio_id, proveedor_id, fecha_inicio, fecha_fin, monto_usd, frecuencia, tipo_pago)
         values ((select id from public.acuerdo_espacio limit 1), (select id from public.acuerdo_proveedor limit 1),
                 '2026-12-01', '2026-12-31', 45, 'Mensual', 'Factura')
         returning id`
      )
      const viejo = await db.query<{ dias_corte: number[] | null }>(
        `select dias_corte from public.acuerdo_comercial where id = $1`,
        [sinCorte.rows[0].id]
      )
      expect(viejo.rows[0].dias_corte).toBeNull()

      // Limpio: los demás describes cuentan acuerdos como hasta ahora.
      await db.query(
        `delete from public.acuerdo_comercial where id in ($1, $2)`,
        [creado.rows[0].id, sinCorte.rows[0].id]
      )
    })
  })
})

describe('acuerdos-comerciales.sql · el contrato adjunto', () => {
  it('la tabla guarda la ruta del contrato, vacía si no hay', async () => {
    const cols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'acuerdo_comercial'`
    )
    expect(cols.rows.map((c) => c.column_name)).toContain('contrato')

    // Se crea sin contrato y después se le puede adjuntar uno.
    const creado = await db.query<{ id: string }>(
      `insert into public.acuerdo_comercial (espacio_id, proveedor_id, fecha_inicio, fecha_fin, monto_usd, frecuencia, tipo_pago)
       values ((select id from public.acuerdo_espacio limit 1), (select id from public.acuerdo_proveedor limit 1),
               '2026-03-01', '2026-08-31', 75, 'Trimestral', 'Factura')
       returning id`
    )
    const id = creado.rows[0].id
    const inicial = await db.query<{ contrato: string | null }>(
      `select contrato from public.acuerdo_comercial where id = $1`,
      [id]
    )
    expect(inicial.rows[0].contrato).toBeNull()

    await db.query(
      `update public.acuerdo_comercial set contrato = 'contratos/' || $1::text || '/contrato.pdf' where id = $1`,
      [id]
    )
    const conArchivo = await db.query<{ contrato: string }>(
      `select contrato from public.acuerdo_comercial where id = $1`,
      [id]
    )
    expect(conArchivo.rows[0].contrato).toBe(`contratos/${id}/contrato.pdf`)
  })

  it('la carpeta contratos/ es del Coordinador en las tres políticas de subida', async () => {
    // `qual` y `with_check` vienen ya como texto en `pg_policies`.
    const filas = await db.query<{ policyname: string; cuerpo: string }>(
      `select policyname,
              coalesce(qual, '') || coalesce(with_check, '') as cuerpo
         from pg_policies
        where schemaname = 'storage' and tablename = 'objects'
          and policyname in ('acuerdos_subida', 'acuerdos_gestion', 'acuerdos_borrado')`
    )
    expect(filas.rows).toHaveLength(3)
    for (const f of filas.rows) {
      expect(f.cuerpo, f.policyname).toContain("'contratos'")
      expect(f.cuerpo, f.policyname).toContain('es_coordinador_acu()')
      // Los comprobantes siguen siendo del Auditor.
      expect(f.cuerpo, f.policyname).toContain("'comprobantes'")
      expect(f.cuerpo, f.policyname).toContain('es_aud_ex()')
    }
  })
})

describe('acuerdos-comerciales.sql · el bucket', () => {
  it('nace privado y con sus cuatro políticas', async () => {
    expect(
      await contar(`select case when b."public" then 1 else 0 end as n from storage.buckets b where b.id = 'acuerdos'`)
    ).toBe(0)

    const filas = await db.query<{ policyname: string }>(
      `select policyname from pg_policies
        where schemaname = 'storage' and tablename = 'objects' and policyname like 'acuerdos%'`
    )
    expect(filas.rows.map((f) => f.policyname).sort()).toEqual([
      'acuerdos_borrado',
      'acuerdos_gestion',
      'acuerdos_subida',
      'acuerdos_ver'
    ])
  })
})

/**
 * LA IMPORTACIÓN DEL ARCHIVO DE ESPACIOS Y POSICIONES
 *
 * Dos piezas que sólo la base garantiza: que la lista de sucursales traiga
 * el NÚMERO con el que se casa la «Localización» del archivo, y que la
 * importación sea del Coordinador —el mismo permiso que la RLS— y no toque
 * la POSICIÓN de un espacio que ya existía.
 *
 * Va al final del archivo a propósito: agrega filas a `acuerdo_espacio` y
 * los tests de arriba cuentan las que hay.
 */
describe('acuerdos-comerciales.sql · la importación del archivo', () => {
  /** Las filas ya casadas, tal cual las manda la pantalla. */
  function filas(tipo: string) {
    return [
      {
        sucursal_id: SUCURSAL,
        tipo_id: tipo,
        codigo: 'LV1 Línea de caja',
        detalle: 'Cabezal LV1',
        x: 10,
        y: 20,
        categoria: 'SILVER',
        clase: 'FÍSICO'
      },
      {
        sucursal_id: SUCURSAL,
        tipo_id: tipo,
        codigo: 'IP1 Línea de Caja',
        detalle: 'Cabezal IP1',
        x: 30,
        y: 40,
        categoria: 'GOLD',
        clase: 'FÍSICO'
      }
    ]
  }

  async function tipoDe(nombre: string): Promise<string> {
    const r = await db.query<{ id: string }>(
      `select id from public.acuerdo_tipo_espacio where nombre = $1`,
      [nombre]
    )
    return r.rows[0].id
  }

  async function importar(quien: string, cuerpo: unknown): Promise<{ insertados: number; actualizados: number }> {
    let resultado = { insertados: 0, actualizados: 0 }
    await conRol(quien, async () => {
      const r = await db.query<{ v: { insertados: number; actualizados: number } }>(
        `select public.importar_espacios_acuerdos($1::jsonb) as v`,
        [JSON.stringify(cuerpo)]
      )
      resultado = r.rows[0].v
    })
    return resultado
  }

  it('la lista de sucursales trae el NÚMERO de tienda con que se casa el archivo', async () => {
    const r = await db.query<{ v: { id: string; nombre: string; shop_id: string }[] }>(
      `select public.ver_sucursales_acuerdos() as v`
    )
    expect(r.rows[0].v).toEqual([{ id: SUCURSAL, nombre: 'Luxor Central', shop_id: '9' }])
  })

  it('el Coordinador importa: inserta los nuevos y NO mueve la posición de los que ya estaban', async () => {
    const tipo = await tipoDe('Cabezal')
    expect(await importar(COOR, filas(tipo))).toEqual({ insertados: 2, actualizados: 0 })

    // Alguien acomodó ese espacio a mano sobre el plano…
    await db.query(`update public.acuerdo_espacio set x = 99, y = 99 where codigo = 'LV1 Línea de caja'`)

    // …y llega una re-importación con otros datos y OTRA posición.
    const otraVez = filas(tipo).map((f) =>
      f.codigo === 'LV1 Línea de caja' ? { ...f, detalle: 'Cabezal LV1 (v2)', x: 1, y: 1 } : f
    )
    expect(await importar(COOR, otraVez)).toEqual({ insertados: 0, actualizados: 2 })

    const fila = await db.query<{ x: number; y: number; detalle: string; categoria: string }>(
      `select x::float8 as x, y::float8 as y, detalle, categoria
         from public.acuerdo_espacio where codigo = 'LV1 Línea de caja'`
    )
    // Los datos del archivo SÍ se actualizaron; la posición, no.
    expect(fila.rows[0]).toEqual({ x: 99, y: 99, detalle: 'Cabezal LV1 (v2)', categoria: 'SILVER' })
  })

  it('el LÍDER no importa: es el MISMO permiso que la RLS de la tabla', async () => {
    const tipo = await tipoDe('Cabezal')
    await expect(importar(LIDER, filas(tipo))).rejects.toThrow(/Coordinador/i)
  })

  it('una sucursal que ya no existe corta la importación entera, sin escribir nada', async () => {
    const tipo = await tipoDe('Cabezal')
    const antes = await contar(`select count(*)::int as n from public.acuerdo_espacio`)
    const malas = [{ ...filas(tipo)[0], sucursal_id: '00000000-0000-0000-0000-0000000000ff' }]
    await expect(importar(COOR, malas)).rejects.toThrow(/sucursal que ya no existe/i)
    expect(await contar(`select count(*)::int as n from public.acuerdo_espacio`)).toBe(antes)
  })

  it('la extracción del plano trae la FORMA: nace como cuadro y un re-importar lo realinea', async () => {
    const tipo = await tipoDe('Cabezal')
    // Tal cual lo manda la extracción: la esquina del cuadro ya convertida
    // a CENTRO (el criterio con el que el plano dibuja), con su tamaño.
    const cuadro = {
      sucursal_id: SUCURSAL,
      tipo_id: tipo,
      codigo: 'G-01',
      detalle: '',
      x: 33,
      y: 43,
      forma: 'rectangulo',
      ancho: 6,
      alto: 6,
      categoria: null,
      clase: null
    }
    const geometry = async () => {
      const r = await db.query<{ forma: string; ancho: number; alto: number; x: number; y: number }>(
        `select forma, ancho::float8 as ancho, alto::float8 as alto, x::float8 as x, y::float8 as y
           from public.acuerdo_espacio where codigo = 'G-01'`
      )
      return r.rows[0]
    }

    // Si no entrara con la forma, el plano lo pintaría como un punto de
    // 2 % y los 184 cuadros del salón se apilarían unos sobre otros.
    expect(await importar(COOR, [cuadro])).toEqual({ insertados: 1, actualizados: 0 })
    expect(await geometry()).toEqual({ forma: 'rectangulo', ancho: 6, alto: 6, x: 33, y: 43 })

    // Re-importar con OTRA geometría la actualiza: es lo que corrige a los
    // que habían nacido como puntos.
    expect(await importar(COOR, [{ ...cuadro, x: 50, y: 60, ancho: 10, alto: 4 }])).toEqual({
      insertados: 0,
      actualizados: 1
    })
    expect(await geometry()).toEqual({ forma: 'rectangulo', ancho: 10, alto: 4, x: 50, y: 60 })

    // …y el archivo del sistema origen, que NO trae forma, deja la
    // geometría como está (ése es el contrato de la re-importación).
    expect(
      await importar(COOR, [{ ...cuadro, forma: undefined, ancho: undefined, alto: undefined, detalle: 'v2' }])
    ).toEqual({ insertados: 0, actualizados: 1 })
    expect(await geometry()).toEqual({ forma: 'rectangulo', ancho: 10, alto: 4, x: 50, y: 60 })
    expect((await db.query<{ detalle: string }>(`select detalle from public.acuerdo_espacio where codigo = 'G-01'`))
      .rows[0].detalle).toBe('v2')
  })
})

/**
 * LOS ESPACIOS SIN UBICAR
 *
 * «Limpiar puntos» deja la posición en NULL: el espacio sigue existiendo
 * —con su tipo, sus datos y sus acuerdos— pero el plano no lo pinta hasta
 * que se lo vuelve a acomodar. Este test protege las DOS partes del
 * contrato: que la columna admita NULL y que el chequeo 0..100 siga
 * vigente para el que sí trae posición.
 */
describe('acuerdos-comerciales.sql · los espacios sin ubicar', () => {
  async function tipoDe(nombre: string): Promise<string> {
    const r = await db.query<{ id: string }>(`select id from public.acuerdo_tipo_espacio where nombre = $1`, [
      nombre
    ])
    return r.rows[0].id
  }

  it('la posición admite NULL, y la regla 0..100 sigue cortando al que trae número', async () => {
    const tipo = await tipoDe('Cabezal')
    await conRol(COOR, async () => {
      await db.query(
        `insert into public.acuerdo_espacio (sucursal_id, tipo_id, codigo, x, y)
         values ($1, $2, 'SIN-UBICAR', null, null)`,
        [SUCURSAL, tipo]
      )
      await expect(
        db.query(
          `insert into public.acuerdo_espacio (sucursal_id, tipo_id, codigo, x, y)
           values ($1, $2, 'FUERA-DEL-PLANO', 120, 50)`,
          [SUCURSAL, tipo]
        )
      ).rejects.toThrow(/check|violat/i)
    })

    expect(await contar(`select count(*)::int as n from public.acuerdo_espacio where x is null`)).toBe(1)
    // El espacio quedó en la lista (se lista sin filtrar por posición).
    expect(
      await contar(`select count(*)::int as n from public.acuerdo_espacio where codigo = 'SIN-UBICAR'`)
    ).toBe(1)
  })

  it('limpiar la posición no borra el espacio', async () => {
    // El MISMO update que hace la app (sólo esa sucursal, sólo los que
    // tenían posición): la fila y su tipo siguen ahí.
    const antes = await contar(`select count(*)::int as n from public.acuerdo_espacio`)
    await db.query(
      `update public.acuerdo_espacio set x = null, y = null where sucursal_id = $1 and x is not null`,
      [SUCURSAL]
    )
    expect(await contar(`select count(*)::int as n from public.acuerdo_espacio`)).toBe(antes)
    expect(await contar(`select count(*)::int as n from public.acuerdo_espacio where x is null`)).toBeGreaterThan(0)
  })
})
