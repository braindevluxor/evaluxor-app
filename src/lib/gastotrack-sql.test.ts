import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { bloqueSql } from './supabaseSql'

/**
 * gastotrack.sql (GastoTrack — registro de gastos con LOGIN PROPIO), en un
 * Postgres de verdad.
 *
 * POR QUÉ EXISTE ESTE TEST
 * ------------------------
 * Ése es el único archivo donde vive cómo se entra y quién toca qué en
 * GastoTrack, y las reglas que sólo fallan cuando alguien consulta con el
 * rol equivocado:
 *
 *  1. EL LOGIN PROPIO: `gastotrack_login` emite token contra la tabla de
 *     sesiones, con el mismo contrato que `intento_login` — respuesta
 *     genérica si el usuario no existe, `restantes` y bloqueo a los 5.
 *     Nunca pasa por Supabase Auth, para no matar la sesión de EvaLuxor.
 *  2. LA SESIÓN SE CAE SOLA: token vencido ya no es nadie (`quien()` dice
 *     que no), y las vencidas se barren al hacer login.
 *  3. EL REGISTRO ESTÁ CERRADO: ni anon ni authenticated tocan
 *     `gastotrack_gasto` directo — sólo las RPC con token válido.
 *  4. LOS USUARIOS LOS ADMINISTRA EL LÍDER DESDE EVALUXOR: política
 *     `es_lider()` en la tabla, el hash fuera del alcance del cliente, y
 *     las funciones de alta/cambio de contraseña exigiendo `es_lider()`
 *     adentro (el Líder no necesita cuenta de GastoTrack).
 *
 * Acá se corre el bloque TAL COMO se pega al SQL Editor, dos veces (tiene
 * que ser idempotente), sobre un espejo mínimo de profiles y `es_lider()`.
 */

const DDL = `
  -- Roles de Supabase: sin ellos el "to anon/authenticated" de los grants
  -- y las políticas fallan.
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$;

  create extension if not exists pgcrypto;

  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;

  do $$ begin
    grant usage on schema public to anon, authenticated;
    -- Mismo default que Supabase: todo lo que se cree en public es usable
    -- por los dos roles; las POLÍTICAS son las que filtran qué se ve.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  end $$;

  -- Espejo mínimo de profiles: el bloque no lo toca, pero es_lider() lo lee.
  create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    nombre text not null default '',
    rol text not null default 'SIN_ROL',
    activo boolean not null default true
  );

  -- es_lider() vive en el bloque RAÍZ de schema.sql y este bloque la usa
  -- en sus políticas y en las funciones de administración.
  create or replace function public.es_lider()
  returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = auth.uid() and p.rol = 'LIDER' and p.activo);
  $$;
`

const LIDER = '00000000-0000-0000-0000-000000000e01'
const OTRA = '00000000-0000-0000-0000-000000000e02'

type Resp = {
  ok: boolean
  bloqueado?: boolean
  restantes?: number
  token?: string
  usuario?: string
  nombre?: string
  rol?: string
  departamento?: string
  expira?: string
  error?: string
  id?: string
  total?: number
  total_gastos?: number
  total_monto?: number
  total_monto_bs?: number
  por_departamento?: unknown[]
  filas?: Record<string, unknown>[]
  departamentos?: string[]
  sucursales?: string[]
  proveedores?: string[]
  metodos?: string[]
}

let db: PGlite

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } })
  await db.exec(DDL)
  await db.exec(`insert into auth.users (id) values ('${LIDER}'), ('${OTRA}')`)
  await db.exec(
    `insert into public.profiles (id, nombre, rol) values
       ('${LIDER}', 'Ana Líder', 'LIDER'),
       ('${OTRA}', 'Carlos Gerente', 'GERENTE_C')`
  )
  // Primera corrida… y la segunda: el bloque tiene que ser idempotente.
  await db.exec(bloqueSql('gastotrack.sql'))
  await db.exec(bloqueSql('gastotrack.sql'))

  // Un usuario de GastoTrack de arranque (el alta real es por RPC; esto es
  // setup, por eso corre con los permisos del dueño de las tablas).
  await db.query(
    `insert into public.gastotrack_usuario (usuario, nombre, password_hash, rol)
     values ('ana', 'Ana Coordinatora', crypt('secreta123', gen_salt('bf')), 'COORTH')`
  )
})

afterAll(async () => {
  await db.close()
})

/** La sesión se hace pasar por este usuario: es lo que `auth.uid()` devuelve. */
async function como(usuario: string | null): Promise<void> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [usuario ?? ''])
}

/** Baja a un rol para que grants y RLS se apliquen de verdad. Siempre vuelve. */
async function conRol(usuario: string | null, rol: string, fn: () => Promise<void>): Promise<void> {
  await como(usuario)
  await db.exec(`set role ${rol}`)
  try {
    await fn()
  } finally {
    await db.exec('reset role')
  }
}

const conLider = (fn: () => Promise<void>) => conRol(LIDER, 'authenticated', fn)
const conOtro = (fn: () => Promise<void>) => conRol(OTRA, 'authenticated', fn)
const conAnon = (fn: () => Promise<void>) => conRol(null, 'anon', fn)

/** Login corriendo como `anon`, que es como lo llama la pantalla. */
async function login(usuario: string, password: string): Promise<Resp> {
  const r = await db.query<{ gastotrack_login: Resp }>(
    `select public.gastotrack_login($1, $2) as gastotrack_login`,
    [usuario, password]
  )
  return r.rows[0].gastotrack_login
}

async function quien(token: string): Promise<Resp> {
  const r = await db.query<{ gastotrack_quien: Resp }>(
    `select public.gastotrack_quien($1) as gastotrack_quien`,
    [token]
  )
  return r.rows[0].gastotrack_quien
}

describe('gastotrack.sql · login propio', () => {
  it('emite token de sesión con el contrato de intento_login, sin pasar por Supabase Auth', async () => {
    await conAnon(async () => {
      const r = await login('ana', 'secreta123')
      expect(r.ok).toBe(true)
      expect(r.usuario).toBe('ana')
      expect(r.rol).toBe('COORTH')
      expect(r.token).toBeTruthy()
      expect(r.token!.length).toBeGreaterThan(40)

      // La identidad es case-insensitive (como el usuario de EvaLuxor).
      const mayus = await login('ANA', 'secreta123')
      expect(mayus.ok).toBe(true)

      const q = await quien(r.token!)
      expect(q).toMatchObject({ ok: true, usuario: 'ana', rol: 'COORTH' })
    })
  })

  it('respuesta genérica si no existe, 4 restantes y bloqueo al 5º fallo', async () => {
    await db.query(
      `insert into public.gastotrack_usuario (usuario, password_hash)
       values ('bruno', crypt('otraclave', gen_salt('bf')))`
    )
    await conAnon(async () => {
      // No existe: misma forma que fallo normal, sin revelar que no hay cuenta.
      const fantasma = await login('nadie', 'cualquiera')
      expect(fantasma).toMatchObject({ ok: false, bloqueado: false, restantes: 5 })

      const uno = await login('bruno', 'mala')
      expect(uno).toMatchObject({ ok: false, bloqueado: false, restantes: 4 })
      await login('bruno', 'mala')
      await login('bruno', 'mala')
      await login('bruno', 'mala')
      const cinco = await login('bruno', 'mala')
      expect(cinco).toMatchObject({ ok: false, bloqueado: true, restantes: 0 })

      // Bloqueado: ni con la contraseña buena entra.
      const bloqueado = await login('bruno', 'otraclave')
      expect(bloqueado).toMatchObject({ ok: false, bloqueado: true })
    })
  })

  it('logout borra el token: quien() ya no lo reconoce', async () => {
    await conAnon(async () => {
      const r = await login('ana', 'secreta123')
      expect((await quien(r.token!)).ok).toBe(true)

      await db.query(`select public.gastotrack_salir($1)`, [r.token!])
      expect((await quien(r.token!)).ok).toBe(false)
    })
  })

  it('la sesión vence a los 7 días y las vencidas se barren al entrar', async () => {
    let token = ''
    let expiraMs = 0
    await conAnon(async () => {
      const r = await login('ana', 'secreta123')
      token = r.token!
      // Vence exactamente en 7 días (redondeado al segundo).
      expiraMs = new Date(r.expira!).getTime()
    })
    const dias = (expiraMs - Date.now()) / 86_400_000
    expect(dias).toBeGreaterThan(6.99)
    expect(dias).toBeLessThanOrEqual(7)

    // Se vence: ya no es nadie. El update y los conteos corren como dueño
    // de la tabla — anon no la toca ni para trucar fechas (para eso está
    // la revocación de arriba).
    await db.query(
      `update public.gastotrack_sesion set expira = now() - interval '1 minute' where token = $1`,
      [token]
    )
    await conAnon(async () => {
      expect((await quien(token)).ok).toBe(false)
    })

    // …y el barrido del próximo login se la lleva.
    const antes = await db.query<{ n: number }>(
      `select count(*)::int as n from public.gastotrack_sesion where expira < now()`
    )
    expect(antes.rows[0].n).toBeGreaterThan(0)
    await conAnon(async () => {
      await login('ana', 'secreta123')
    })
    const despues = await db.query<{ n: number }>(
      `select count(*)::int as n from public.gastotrack_sesion where expira < now()`
    )
    expect(despues.rows[0].n).toBe(0)
  })
})

describe('gastotrack.sql · el registro está cerrado', () => {
  it('ni anon ni authenticated tocan la tabla directo: sólo las RPC con token', async () => {
    await conAnon(async () => {
      await expect(db.query(`select id from public.gastotrack_gasto`)).rejects.toThrow(
        /permission denied/i
      )
    })
    await conOtro(async () => {
      await expect(db.query(`select id from public.gastotrack_gasto`)).rejects.toThrow(
        /permission denied/i
      )
    })
    await conAnon(async () => {
      await expect(
        db.query(`insert into public.gastotrack_gasto (fecha) values ('2026-01-01')`)
      ).rejects.toThrow(/permission denied/i)
    })
  })

  it('las RPC exigen token válido: sin él no hay listado ni guardado', async () => {
    await conAnon(async () => {
      const sinToken = await db.query<{ gastotrack_listar_gastos: Resp }>(
        `select public.gastotrack_listar_gastos(null) as gastotrack_listar_gastos`
      )
      expect(sinToken.rows[0].gastotrack_listar_gastos).toMatchObject({ ok: false, error: 'sesion' })

      const basura = await db.query<{ gastotrack_guardar_gasto: Resp }>(
        `select public.gastotrack_guardar_gasto('token-basura', '{"fecha": "2026-01-01"}'::jsonb) as gastotrack_guardar_gasto`
      )
      expect(basura.rows[0].gastotrack_guardar_gasto).toMatchObject({ ok: false, error: 'sesion' })
    })
  })
})

describe('gastotrack.sql · alta, listado, filtros y borrado', () => {
  let token = ''

  beforeAll(async () => {
    await conAnon(async () => {
      const r = await login('ana', 'secreta123')
      token = r.token!
    })
  })

  async function guardar(gasto: Record<string, unknown>, id: string | null = null): Promise<Resp> {
    const r = await db.query<{ gastotrack_guardar_gasto: Resp }>(
      `select public.gastotrack_guardar_gasto($1, $2::jsonb, $3) as gastotrack_guardar_gasto`,
      [token, JSON.stringify(gasto), id]
    )
    return r.rows[0].gastotrack_guardar_gasto
  }

  async function listar(filtros: Record<string, unknown> = {}): Promise<Resp> {
    const r = await db.query<{ gastotrack_listar_gastos: Resp }>(
      `select public.gastotrack_listar_gastos($1, $2, $3, $4::date, $5::date, $6, $7) as gastotrack_listar_gastos`,
      [
        token,
        (filtros.departamento as string) ?? null,
        (filtros.sucursal as string) ?? null,
        (filtros.desde as string) ?? null,
        (filtros.hasta as string) ?? null,
        (filtros.busqueda as string) ?? null,
        (filtros.proveedor as string) ?? null,
      ]
    )
    return r.rows[0].gastotrack_listar_gastos
  }

  it('guarda con fecha obligatoria y sello de quién lo hizo', async () => {
    const sinFecha = await guardar({ concepto: 'Sin fecha' })
    expect(sinFecha).toMatchObject({ ok: false, error: 'fecha' })

    const r = await guardar({
      fecha: '2026-12-01',
      departamento: 'NOMINA',
      sucursal: 'GUACARA',
      concepto: 'Papelería del mes',
      proveedor: 'Papelería Luxor, C.A.',
      monto_bs: 1500,
      total: 35.5,
      metodo_pago: 'Bolívares (Bs.)',
    })
    expect(r.ok).toBe(true)
    expect(r.id).toBeTruthy()

    const listado = await listar()
    expect(listado.ok).toBe(true)
    expect(listado.total).toBe(1)
    expect(listado.filas![0]).toMatchObject({
      departamento: 'NOMINA',
      sucursal: 'GUACARA',
      concepto: 'Papelería del mes',
      // El proveedor va y viene en la fila: es columna aparte de la
      // razón social (que es la que PAGA).
      proveedor: 'Papelería Luxor, C.A.',
      creado_por: 'ana',
      actualizado_por: 'ana',
    })
  })

  it('filtra por departamento, sucursal, proveedor, rango de fechas y búsqueda', async () => {
    await guardar({
      fecha: '2026-12-05',
      departamento: 'TRANSPORTE',
      sucursal: 'EL BOSQUE',
      concepto: 'Combustible',
      observaciones: 'Ruta matutina',
    })

    expect((await listar({ departamento: 'NOMINA' })).total).toBe(1)
    expect((await listar({ departamento: 'TRANSPORTE' })).total).toBe(1)
    expect((await listar({ sucursal: 'EL BOSQUE' })).total).toBe(1)
    // El proveedor es un filtro propio (y además entra en la búsqueda
    // libre, como la razón social).
    expect((await listar({ proveedor: 'Papelería Luxor, C.A.' })).total).toBe(1)
    expect((await listar({ proveedor: 'Nadie' })).total).toBe(0)
    expect((await listar({ busqueda: 'Luxor, C.A.' })).total).toBe(1)
    expect((await listar({ busqueda: 'Combustible' })).total).toBe(1)
    expect((await listar({ busqueda: 'guacara' })).total).toBe(1) // ilike sobre sucursal…
    expect((await listar({ busqueda: 'matutina' })).total).toBe(1) // …y sobre observaciones
    expect((await listar({ desde: '2026-12-04' })).total).toBe(1)
    expect((await listar({ hasta: '2026-12-04' })).total).toBe(1)
    expect((await listar({ desde: '2027-01-01' })).total).toBe(0)
  })

  it('los catálogos de los filtros salen de los datos, ordenados', async () => {
    const r = await db.query<{ gastotrack_catalogos: Resp }>(
      `select public.gastotrack_catalogos($1) as gastotrack_catalogos`,
      [token]
    )
    const cat = r.rows[0].gastotrack_catalogos
    expect(cat.ok).toBe(true)
    expect(cat.departamentos).toEqual(['NOMINA', 'TRANSPORTE'])
    expect(cat.sucursales).toEqual(['EL BOSQUE', 'GUACARA'])
    expect(cat.proveedores).toEqual(['Papelería Luxor, C.A.'])
    expect(cat.metodos).toEqual(['Bolívares (Bs.)'])
  })

  it('edita y borra; el doble borrado y el id ajeno dicen no_existe', async () => {
    const listado = await listar({ busqueda: 'Combustible' })
    const id = listado.filas![0].id as string

    const editado = await guardar({ fecha: '2026-12-05', concepto: 'Combustible (corregido)' }, id)
    expect(editado.ok).toBe(true)

    const trasEditar = await listar({ busqueda: 'corregido' })
    expect(trasEditar.total).toBe(1)
    expect(trasEditar.filas![0]).toMatchObject({ concepto: 'Combustible (corregido)', actualizado_por: 'ana' })

    const borrado = await db.query<{ gastotrack_borrar_gasto: Resp }>(
      `select public.gastotrack_borrar_gasto($1, $2::uuid) as gastotrack_borrar_gasto`,
      [token, id]
    )
    expect(borrado.rows[0].gastotrack_borrar_gasto.ok).toBe(true)

    const otraVez = await db.query<{ gastotrack_borrar_gasto: Resp }>(
      `select public.gastotrack_borrar_gasto($1, $2::uuid) as gastotrack_borrar_gasto`,
      [token, id]
    )
    expect(otraVez.rows[0].gastotrack_borrar_gasto).toMatchObject({ ok: false, error: 'no_existe' })

    expect((await listar()).total).toBe(1)
  })
})

describe('gastotrack.sql · los usuarios los administra el Líder desde EvaLuxor', () => {
  it('el hash de la contraseña no sale por la API, ni para el Líder', async () => {
    await conLider(async () => {
      const r = await db.query(`select id, usuario, nombre, rol, departamento from public.gastotrack_usuario`)
      expect(r.rows.length).toBeGreaterThanOrEqual(1)

      await expect(
        db.query(`select password_hash from public.gastotrack_usuario`)
      ).rejects.toThrow(/permission denied/i)
    })
  })

  it('la tabla se ve sólo con la política del Líder: el resto no ve ni inserta', async () => {
    await conOtro(async () => {
      const r = await db.query(`select id from public.gastotrack_usuario`)
      expect(r.rows).toHaveLength(0)
      await expect(
        db.query(
          `insert into public.gastotrack_usuario (usuario, password_hash)
           values ('intruso', 'x')`
        )
      ).rejects.toThrow(/row-level security/i)
    })
    await conAnon(async () => {
      await expect(db.query(`select id from public.gastotrack_usuario`)).rejects.toThrow(
        /permission denied/i
      )
    })
  })

  it('el alta va por la RPC: exige Líder, contraseña de 6 y usuario único', async () => {
    // Sólo para authenticated: anon no tiene de qué.
    await conAnon(async () => {
      await expect(
        db.query(`select public.gastotrack_admin_crear_usuario('x', 'X', 'clave123')`)
      ).rejects.toThrow(/permission denied/i)
    })

    await conOtro(async () => {
      const r = await db.query<{ gastotrack_admin_crear_usuario: Resp }>(
        `select public.gastotrack_admin_crear_usuario('carlos', 'Carlos', 'clave123') as gastotrack_admin_crear_usuario`
      )
      expect(r.rows[0].gastotrack_admin_crear_usuario).toMatchObject({ ok: false, error: 'permiso' })
    })

    await conLider(async () => {
      const corta = await db.query<{ gastotrack_admin_crear_usuario: Resp }>(
        `select public.gastotrack_admin_crear_usuario('carlos', 'Carlos', '123') as gastotrack_admin_crear_usuario`
      )
      expect(corta.rows[0].gastotrack_admin_crear_usuario).toMatchObject({ ok: false, error: 'password_corta' })

      const ok = await db.query<{ gastotrack_admin_crear_usuario: Resp }>(
        `select public.gastotrack_admin_crear_usuario('carlos', 'Carlos Pérez', 'clave123', 'ADMIN') as gastotrack_admin_crear_usuario`
      )
      expect(ok.rows[0].gastotrack_admin_crear_usuario.ok).toBe(true)

      // Dos «Carlos» distintos no pueden convivir (el lower() es único).
      const dup = await db.query<{ gastotrack_admin_crear_usuario: Resp }>(
        `select public.gastotrack_admin_crear_usuario('CARLOS', 'Otro', 'clave123') as gastotrack_admin_crear_usuario`
      )
      expect(dup.rows[0].gastotrack_admin_crear_usuario).toMatchObject({ ok: false, error: 'existe' })
    })

    // Y el usuario nuevo entra con lo que le dio el Líder.
    await conAnon(async () => {
      const r = await login('carlos', 'clave123')
      expect(r.ok).toBe(true)
      expect(r.rol).toBe('ADMIN')
    })
  })

  it('cambiar la contraseña desde EvaLuxor desbloquea al usuario', async () => {
    // Bloqueado (como lo deja el 5º fallo)…
    await db.query(
      `update public.gastotrack_usuario set bloqueado = true, intentos_fallidos = 5 where usuario = 'carlos'`
    )
    await conAnon(async () => {
      expect((await login('carlos', 'clave123')).bloqueado).toBe(true)
    })

    // …y el Líder lo devuelve a la vida con contraseña nueva.
    const id = (
      await db.query<{ id: string }>(`select id from public.gastotrack_usuario where usuario = 'carlos'`)
    ).rows[0].id
    await conLider(async () => {
      const r = await db.query<{ gastotrack_admin_cambiar_password: Resp }>(
        `select public.gastotrack_admin_cambiar_password($1, 'nuevaclave') as gastotrack_admin_cambiar_password`,
        [id]
      )
      expect(r.rows[0].gastotrack_admin_cambiar_password.ok).toBe(true)
    })
    await conAnon(async () => {
      expect((await login('carlos', 'nuevaclave')).ok).toBe(true)
      // La vieja ya no sirve.
      expect((await login('carlos', 'clave123')).ok).toBe(false)
    })
  })
})

describe('gastotrack.sql · el departamento del usuario corta lo que ve', () => {
  let tokenAna = ''
  let tokenNomina = ''
  let idTransporte = ''

  /** Corre una RPC como anon y devuelve su respuesta (los argumentos van posicionales, en orden de firma). */
  async function rpc(nombre: string, args: Record<string, unknown>): Promise<Resp> {
    const call = await db.query<{ r: Resp }>(
      `select public.${nombre}(${Object.keys(args)
        .map((_, i) => `$${i + 1}`)
        .join(', ')}) as r`,
      Object.values(args)
    )
    return call.rows[0].r
  }

  beforeAll(async () => {
    // El alta del coordinador de NOMINA, como la hace el Líder desde EvaLuxor.
    await conLider(async () => {
      const r = await db.query<{ gastotrack_admin_crear_usuario: Resp }>(
        `select public.gastotrack_admin_crear_usuario('nomina', 'Rosa NOMINA', 'clave123', 'COORTH', 'NOMINA') as gastotrack_admin_crear_usuario`
      )
      expect(r.rows[0].gastotrack_admin_crear_usuario.ok).toBe(true)
    })
    await conAnon(async () => {
      tokenAna = (await login('ana', 'secreta123')).token!
      tokenNomina = (await login('nomina', 'clave123')).token!
    })
    // Un gasto de OTRO departamento, creado por Ana (que no tiene recorte).
    await conAnon(async () => {
      const r = await db.query<{ gastotrack_guardar_gasto: Resp }>(
        `select public.gastotrack_guardar_gasto($1, $2::jsonb) as gastotrack_guardar_gasto`,
        [
          tokenAna,
          JSON.stringify({
            fecha: '2026-12-10',
            departamento: 'TRANSPORTE',
            sucursal: 'GUACARA',
            concepto: 'Pasaje de bus',
            total: 10,
          }),
        ]
      )
      expect(r.rows[0].gastotrack_guardar_gasto.ok).toBe(true)
      idTransporte = r.rows[0].gastotrack_guardar_gasto.id!
    })
  })

  it('la sesión trae el departamento del usuario', async () => {
    await conAnon(async () => {
      expect((await quien(tokenNomina))).toMatchObject({ ok: true, usuario: 'nomina', departamento: 'NOMINA' })
      expect((await quien(tokenAna))).toMatchObject({ ok: true, departamento: '' })
    })
  })

  it('el listado sólo ve su departamento, aunque pida otro', async () => {
    await conAnon(async () => {
      const libre = await rpc('gastotrack_listar_gastos', { p_token: tokenAna })
      expect(libre.ok).toBe(true)
      expect(libre.filas!.some((f) => f.departamento === 'TRANSPORTE')).toBe(true)

      const suyo = await rpc('gastotrack_listar_gastos', { p_token: tokenNomina })
      expect(suyo.ok).toBe(true)
      expect(suyo.filas!.length).toBeGreaterThan(0)
      expect(suyo.filas!.every((f) => f.departamento === 'NOMINA')).toBe(true)

      // Pide un departamento ajeno: la intersección queda vacía.
      const ajeno = await rpc('gastotrack_listar_gastos', { p_token: tokenNomina, p_departamento: 'TRANSPORTE' })
      expect(ajeno).toMatchObject({ ok: true, total: 0 })
    })
  })

  it('los catálogos de los filtros sólo ofrecen lo que puede ver', async () => {
    await conAnon(async () => {
      const cat = await rpc('gastotrack_catalogos', { p_token: tokenNomina })
      expect(cat.ok).toBe(true)
      // Existe un gasto de TRANSPORTE en la base, pero ella no lo ofrece
      // ni como departamento ni como fila: el catálogo es de lo visible.
      expect(cat.departamentos).toEqual(['NOMINA'])

      const deAna = await rpc('gastotrack_catalogos', { p_token: tokenAna })
      expect(deAna.departamentos).toContain('TRANSPORTE')
    })
  })

  it('la alta se fuerza a SU departamento y las filas ajenas no se tocan', async () => {
    let idAlta = ''
    await conAnon(async () => {
      // Manda TRANSPORTE en el payload: la RPC lo pisa con lo suyo.
      const alta = await rpc('gastotrack_guardar_gasto', {
        p_token: tokenNomina,
        p_gasto: { fecha: '2026-12-11', departamento: 'TRANSPORTE', concepto: 'Papelería', total: 5 },
      })
      expect(alta.ok).toBe(true)
      idAlta = alta.id!

      // La fila de Ana no es suya: borrarla responde no_existe…
      const ajeno = await rpc('gastotrack_borrar_gasto', { p_token: tokenNomina, p_id: idTransporte })
      expect(ajeno).toMatchObject({ ok: false, error: 'no_existe' })
    })

    // Las comprobaciones contra la tabla corren como DUEÑO (anon no la toca).
    const suyo = await db.query<{ departamento: string }>(
      `select departamento from public.gastotrack_gasto where id = $1`,
      [idAlta]
    )
    expect(suyo.rows[0].departamento).toBe('NOMINA')

    const sigue = await db.query(`select id from public.gastotrack_gasto where id = $1`, [idTransporte])
    expect(sigue.rows).toHaveLength(1)
  })

  it('el dashboard se recorta igual que el listado', async () => {
    let gastosNomina = 0
    let gastosAna = 0
    await conAnon(async () => {
      const suyo = await rpc('gastotrack_dashboard', { p_token: tokenNomina })
      expect(suyo.ok).toBe(true)
      expect(suyo.departamento).toBe('NOMINA')
      expect(Array.isArray(suyo.por_departamento)).toBe(true)
      // Las DOS monedas: USD (TOTAL) y bolívares (MONTO BS.).
      expect(typeof suyo.total_monto).toBe('number')
      expect(typeof suyo.total_monto_bs).toBe('number')
      gastosNomina = suyo.total_gastos!

      const libre = await rpc('gastotrack_dashboard', { p_token: tokenAna })
      expect(libre.ok).toBe(true)
      expect(libre.departamento).toBe('')
      gastosAna = libre.total_gastos!

      // Con RANGO DE FECHAS: recorta TODOS los agregados — un rango que
      // no cobre nada da 0, y diciembre de 2026 (donde están todas las
      // filas de este test) da lo mismo que el total sin filtro.
      const vacio = await rpc('gastotrack_dashboard', { p_token: tokenAna, p_desde: '2030-01-01' })
      expect(vacio).toMatchObject({ ok: true, total_gastos: 0 })
      const rango = await rpc('gastotrack_dashboard', {
        p_token: tokenAna,
        p_desde: '2026-12-01',
        p_hasta: '2030-12-31',
      })
      expect(rango.ok).toBe(true)
      expect(rango.total_gastos).toBe(gastosAna)
    })

    // Los mismos números, contados por el dueño de la tabla.
    const nominaEnBase = await db.query<{ n: number }>(
      `select count(*)::int as n from public.gastotrack_gasto where departamento = 'NOMINA'`
    )
    expect(gastosNomina).toBe(nominaEnBase.rows[0].n)
    const todoEnBase = await db.query<{ n: number }>(
      `select count(*)::int as n from public.gastotrack_gasto`
    )
    expect(gastosAna).toBe(todoEnBase.rows[0].n)
  })

  it('el filtro de departamento del tablero es de a varios y sólo corre sin corte', async () => {
    let gastosNomina = 0
    let gastosDos = 0
    await conAnon(async () => {
      // Ana (sin corte) pide UNO: todos los agregados salen de ese
      // departamento y el tablero lo devuelve como activo. Los argumentos
      // van posicionales «en orden de firma» (ver `rpc` de arriba), por
      // eso los dos primeros viajan en null.
      const deNomina = await rpc('gastotrack_dashboard', {
        p_token: tokenAna,
        p_desde: null,
        p_hasta: null,
        p_departamentos: ['NOMINA'],
      })
      expect(deNomina.ok).toBe(true)
      expect(deNomina.departamento).toBe('NOMINA')
      gastosNomina = deNomina.total_gastos!

      // SELECCIÓN MÚLTIPLE: la suma de los dos y la lista unida, que es
      // lo que pinta la tarjeta del tablero.
      const dos = await rpc('gastotrack_dashboard', {
        p_token: tokenAna,
        p_desde: null,
        p_hasta: null,
        p_departamentos: ['NOMINA', 'TRANSPORTE'],
      })
      expect(dos.ok).toBe(true)
      expect(dos.departamento).toBe('NOMINA, TRANSPORTE')
      gastosDos = dos.total_gastos!

      // Quien TIENE corte pide otro departamento: manda su corte — el
      // pedido ajeno no ensancha lo que puede ver.
      const ajeno = await rpc('gastotrack_dashboard', {
        p_token: tokenNomina,
        p_desde: null,
        p_hasta: null,
        p_departamentos: ['TRANSPORTE'],
      })
      expect(ajeno.ok).toBe(true)
      expect(ajeno.departamento).toBe('NOMINA')

      // Sin pedido sigue igual: histórico completo del que no tiene corte.
      const todos = await rpc('gastotrack_dashboard', { p_token: tokenAna })
      expect(todos.departamento).toBe('')
    })

    // Los conteos, como DUEÑO (anon no toca la tabla).
    const nominaEnBase = await db.query<{ n: number }>(
      `select count(*)::int as n from public.gastotrack_gasto where departamento = 'NOMINA'`
    )
    expect(gastosNomina).toBe(nominaEnBase.rows[0].n)
    const conjunto = await db.query<{ n: number }>(
      `select count(*)::int as n from public.gastotrack_gasto where departamento in ('NOMINA', 'TRANSPORTE')`
    )
    expect(gastosDos).toBe(conjunto.rows[0].n)
  })

  it('los departamentos del selector del alta los da sólo el Líder', async () => {
    await conLider(async () => {
      const r = await db.query<{ gastotrack_admin_departamentos: Resp }>(
        `select public.gastotrack_admin_departamentos() as gastotrack_admin_departamentos`
      )
      const cat = r.rows[0].gastotrack_admin_departamentos
      expect(cat.ok).toBe(true)
      expect(cat.departamentos).toContain('NOMINA')
      expect(cat.departamentos).toContain('TRANSPORTE')
    })
    await conOtro(async () => {
      const r = await db.query<{ gastotrack_admin_departamentos: Resp }>(
        `select public.gastotrack_admin_departamentos() as gastotrack_admin_departamentos`
      )
      expect(r.rows[0].gastotrack_admin_departamentos).toMatchObject({ ok: false, error: 'permiso' })
    })
    await conAnon(async () => {
      await expect(
        db.query(`select public.gastotrack_admin_departamentos()`)
      ).rejects.toThrow(/permission denied/i)
    })
  })
})
