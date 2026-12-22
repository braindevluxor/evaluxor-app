import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { bloqueSql, schemaSql, sinComentarios } from './supabaseSql'

/**
 * accesos-vistas.sql: el veto del Líder por SECCIÓN del menú lateral.
 *
 *  1. La tabla nace con RLS y DOS dueños: el Líder escribe (nadie se
 *     habilita a sí mismo) y cada cual lee las suyas.
 *  2. `puede_ver_vista` es un COALESCE: sin fila manda el default (la regla
 *     del rol, que vive en la app) y con fila manda lo que diga el Líder,
 *     para arriba o para abajo.
 *  3. El veto llega a la base: las cuatro cerraduras con tabla detrás la
 *     llaman — eso se chequea por texto en el schema entero.
 *
 * El bloque corre DOS veces: el SQL Editor lo aplica entero y el test tiene
 * que probar que es idempotente.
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

  -- Como Supabase: todo autenticado nace con permiso de tabla; el trabajo de
  -- cerrarle la puerta a anon lo hace el revoke del propio bloque.
  do $$ begin
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
  end $$;

  -- Espejo mínimo de profiles: el bloque tiene la FK y es_lider() lo lee.
  create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    nombre text not null default '',
    rol text not null default 'SIN_ROL'
      check (rol in ('SIN_ROL','LIDER','EVALUADOR','GERENTE_S','GERENTE_C','GERENTE_TH','JUEZ','GERENTE_TI','TECNICO_TI','COOR_ACU','AUD_EX')),
    sucursal_id uuid,
    activo boolean not null default true
  );

  -- es_lider() vive en el bloque RAÍZ de schema.sql y el bloque la usa.
  create or replace function public.es_lider()
  returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = auth.uid() and p.rol = 'LIDER' and p.activo);
  $$;

  -- Espejo de items: este bloque redeclara su política items_lider con
  -- la quinta cerradura (puede_editar_items), así que la tabla tiene que
  -- existir y venir con RLS — si no, el insert pasaría aunque la política
  -- dijera que no.
  create table public.items (
    id uuid primary key default gen_random_uuid(),
    modulo_id uuid not null,
    tipo text not null default 'CHECKLIST',
    texto text not null default ''
  );
  alter table public.items enable row level security;
`

const LIDER = '00000000-0000-0000-0000-000000000a01'
const COOR = '00000000-0000-0000-0000-000000000a02'
const EVALUADOR = '00000000-0000-0000-0000-000000000a03'
const OTRO = '00000000-0000-0000-0000-000000000a04'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(DDL)
  await db.exec(
    `insert into auth.users (id) values
       ('${LIDER}'), ('${COOR}'), ('${EVALUADOR}'), ('${OTRO}')`
  )
  await db.exec(
    `insert into public.profiles (id, nombre, rol) values
       ('${LIDER}', 'Ana Líder', 'LIDER'),
       ('${COOR}', 'Carla Coordinadora', 'COOR_ACU'),
       ('${EVALUADOR}', 'Juan Evaluador', 'EVALUADOR'),
       ('${OTRO}', 'Otra Persona', 'EVALUADOR')`
  )
  // Primera corrida… y la segunda: el bloque tiene que ser idempotente.
  await db.exec(bloqueSql('accesos-vistas.sql'))
  await db.exec(bloqueSql('accesos-vistas.sql'))
})

afterAll(async () => {
  await db.close()
})

/** La sesión se hace pasar por este usuario: es lo que `auth.uid()` devuelve. */
async function como(usuario: string | null): Promise<void> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [usuario ?? ''])
}

/** Baja al rol `authenticated` para que el RLS se aplique de verdad. */
async function conRol(usuario: string, fn: () => Promise<void>): Promise<void> {
  await como(usuario)
  await db.exec('set role authenticated')
  try {
    await fn()
  } finally {
    await db.exec('reset role')
  }
}

/** Baja al rol `anon`: sin sesión no hay tabla. */
async function conAnon(fn: () => Promise<void>): Promise<void> {
  await como(null)
  await db.exec('set role anon')
  try {
    await fn()
  } finally {
    await db.exec('reset role')
  }
}

/** ¿Qué devuelve la cerradura para esta sesión, con ese default? */
async function puede(ver: string, defecto: boolean): Promise<boolean> {
  const r = await db.query<{ ok: boolean }>(
    `select public.puede_ver_vista($1, $2) as ok`,
    [ver, defecto]
  )
  return r.rows[0].ok
}

describe('accesos-vistas.sql · la tabla', () => {
  it('nace con RLS y dos políticas: leer (el suyo o el del Líder) y escribir (sólo Líder)', async () => {
    const rls = await db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class
        where oid = 'public.usuario_vista'::regclass`
    )
    expect(rls.rows[0].relrowsecurity).toBe(true)

    const filas = await db.query<{ policyname: string; cmd: string; roles: string[] }>(
      `select policyname, cmd, roles from pg_policies
        where schemaname = 'public' and tablename = 'usuario_vista'`
    )
    const vistos = filas.rows.map((f) => `${f.policyname}:${f.cmd.toLowerCase()}`).sort()
    expect(vistos).toEqual(['usuario_vista_gestion:all', 'usuario_vista_select:select'])
    for (const f of filas.rows) expect(f.roles).toEqual(['authenticated'])
  })

  it('anon no llega: ni tiene el grant ni la política lo deja', async () => {
    const anon = await db.query<{ n: string }>(
      `select case when has_table_privilege('anon', 'public.usuario_vista', 'select') then 1 else 0 end as n`
    )
    expect(Number(anon.rows[0].n)).toBe(0)

    await conAnon(async () => {
      await expect(db.query(`select usuario_id from public.usuario_vista`)).rejects.toThrow(
        /permission denied/i
      )
    })
  })
})

describe('accesos-vistas.sql · la cerradura', () => {
  it('sin fila manda el default: es la regla del rol que le pasa quien llama', async () => {
    await conRol(EVALUADOR, async () => {
      expect(await puede('acuerdos', true)).toBe(true)
      expect(await puede('acuerdos', false)).toBe(false)
      // Sin fila, la que manda es la que vino de afuera, no el true por defecto.
      expect(await puede('compensacion', false)).toBe(false)
    })
  })

  it('con fila manda el Líder, para abajo (veto) y para arriba (habilita)', async () => {
    // El Líder le saca Acuerdos al Coordinador…
    await conRol(LIDER, async () => {
      await db.query(
        `insert into public.usuario_vista (usuario_id, vista, permitido, updated_by)
         values ($1, 'acuerdos', false, $1)`,
        [COOR]
      )
      // …y le habilita Compensación al Evaluador, que su rol NO da.
      await db.query(
        `insert into public.usuario_vista (usuario_id, vista, permitido, updated_by)
         values ($1, 'compensacion', true, $1)`,
        [EVALUADOR]
      )
    })

    await conRol(COOR, async () => {
      // Veto: el rol diría que sí, la fila dice que no.
      expect(await puede('acuerdos', true)).toBe(false)
      // La sección que no tocó sigue en su default.
      expect(await puede('resultados', true)).toBe(true)
    })

    await conRol(EVALUADOR, async () => {
      // Habilitación: el rol diría que no, la fila dice que sí.
      expect(await puede('compensacion', false)).toBe(true)
    })
  })

  it('nadie se habilita a sí mismo: escribir es sólo del Líder', async () => {
    await conRol(EVALUADOR, async () => {
      await expect(
        db.query(
          `insert into public.usuario_vista (usuario_id, vista, permitido)
           values ('${EVALUADOR}', 'acuerdos', true)`
        )
      ).rejects.toThrow(/row-level security/i)

      // Ni siquiera las suyas: la de lectura no da escritura.
      await expect(
        db.query(
          `update public.usuario_vista set permitido = true where usuario_id = '${EVALUADOR}'`
        )
      ).resolves.toBeDefined() // sin fila visible: no toca nada
    })
    const filas = await db.query<{ n: string }>(
      `select count(*)::int as n from public.usuario_vista where usuario_id = '${EVALUADOR}' and vista = 'acuerdos'`
    )
    expect(Number(filas.rows[0].n)).toBe(0)
  })

  it('el Líder escribe las de cualquiera y lee todas; el usuario, sólo las suyas', async () => {
    await conRol(LIDER, async () => {
      const n = await db.query<{ n: string }>(
        `select count(*)::int as n from public.usuario_vista`
      )
      expect(Number(n.rows[0].n)).toBe(2)
    })

    await conRol(EVALUADOR, async () => {
      const n = await db.query<{ n: string }>(
        `select count(*)::int as n from public.usuario_vista`
      )
      // La suya (Compensación) y no la del Coordinador.
      expect(Number(n.rows[0].n)).toBe(1)
    })

    await conRol(OTRO, async () => {
      const n = await db.query<{ n: string }>(
        `select count(*)::int as n from public.usuario_vista`
      )
      expect(Number(n.rows[0].n)).toBe(0)
    })
  })
})

describe('accesos-vistas.sql · el veto llega a la base', () => {
  it('las CINCO cerraduras con tabla detrás llaman a la misma función', () => {
    const sql = sinComentarios(schemaSql())
    // Comercial, Compensación, Gran Cosecha, Menú de la sucursal e Ítems:
    // cada una envuelve SU regla de rol en el coalesce, para que el veto
    // mande sobre el rol y no al revés.
    for (const [funcion, clave] of [
      ['puede_ver_acuerdos', 'acuerdos'],
      ['puede_bonos', 'compensacion'],
      ['puede_gran_cosecha', 'gran_cosecha'],
      ['es_encargado_menu', 'menu_sucursal'],
      ['puede_editar_items', 'config_items']
    ] as const) {
      const cuerpo = sql.slice(
        sql.indexOf(`create or replace function public.${funcion}`),
        sql.indexOf('$$;', sql.indexOf(`create or replace function public.${funcion}`))
      )
      expect(cuerpo, funcion).toContain('public.puede_ver_vista(')
      expect(cuerpo, funcion).toContain(`'${clave}'`)
    }
  })

  it('la función es security definer con search_path fijo y sólo con sesión', async () => {
    const n = await db.query<{ n: string }>(
      `select case when exists (
         select 1 from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = 'puede_ver_vista'
            and p.prosecdef
            and p.proconfig::text like '%search_path%'
       ) then 1 else 0 end as n`
    )
    expect(Number(n.rows[0].n)).toBe(1)

    const anon = await db.query<{ n: string }>(
      `select case when has_function_privilege('anon', 'public.puede_ver_vista(text, boolean)', 'execute') then 1 else 0 end as n`
    )
    expect(Number(anon.rows[0].n)).toBe(0)

    const sesion = await db.query<{ n: string }>(
      `select case when has_function_privilege('authenticated', 'public.puede_ver_vista(text, boolean)', 'execute') then 1 else 0 end as n`
    )
    expect(Number(sesion.rows[0].n)).toBe(1)
  })
})

/**
 * «Ítems de los módulos»: la QUINTA cerradura de este bloque y la única que,
 * además de abrir menú y ruta, ABRE LA TABLA. Las otras sólo vetan; ésta es
 * la que permite dejarle editar los puntos de un módulo a alguien que no es
 * Líder, que era el rol entero o nada.
 */
describe('accesos-vistas.sql · «Ítems de los módulos», la que además escribe', () => {
  /** La cerradura nueva, con la sesión que corresponda (la pone `conRol`). */
  async function puedeEditarItems(): Promise<boolean> {
    const r = await db.query<{ ok: boolean }>(`select public.puede_editar_items() as ok`)
    return r.rows[0].ok
  }

  it('la clave entra en el check de la columna: la válida se guarda, la inventada no', async () => {
    await conRol(LIDER, async () => {
      await db.query(
        `insert into public.usuario_vista (usuario_id, vista, permitido, updated_by)
         values ($1, 'config_items', true, $1)`,
        [OTRO]
      )
      // Si el check no la tuviera, el guardado fallaría recién al tocarlo
      // desde la pantalla de Usuarios.
      await expect(
        db.query(
          `insert into public.usuario_vista (usuario_id, vista, permitido)
           values ($1, 'una_clave_inventada', true)`,
          [LIDER]
        )
      ).rejects.toThrow(/check constraint/i)
    })
  })

  it('sin fila manda el rol; con fila, lo que haya decidido el Líder', async () => {
    await conRol(LIDER, async () => {
      // El rol da y nadie le puso fila.
      expect(await puedeEditarItems()).toBe(true)
    })
    await conRol(EVALUADOR, async () => {
      // El rol no da y no tiene fila: no edita.
      expect(await puedeEditarItems()).toBe(false)
    })
    await conRol(OTRO, async () => {
      // Mismo rol (EVALUADOR) pero con la fila que le puso el Líder.
      expect(await puedeEditarItems()).toBe(true)
    })
  })

  it('la política de `items` quedó con la cerradura nueva', async () => {
    const filas = await db.query<{ qual: string; with_check: string; roles: string[] }>(
      `select qual, with_check, roles from pg_policies
        where schemaname = 'public' and tablename = 'items' and policyname = 'items_lider'`
    )
    expect(filas.rows).toHaveLength(1)
    expect(filas.rows[0].qual).toContain('puede_editar_items()')
    expect(filas.rows[0].with_check).toContain('puede_editar_items()')
    // Igual que las demás de este bloque: sólo con sesión.
    expect(filas.rows[0].roles).toEqual(['authenticated'])
  })

  it('sólo escribe en `items` quien tenga la excepción (o sea el Líder)', async () => {
    const insert = `insert into public.items (id, modulo_id, texto) values (gen_random_uuid(), gen_random_uuid(), 'Punto')`

    // Sin rol y sin fila: la RLS lo corta — es el caso de Jovanny.
    await conRol(EVALUADOR, async () => {
      await expect(db.query(insert)).rejects.toThrow(/row-level security/i)
    })

    // Con la fila que le puso el Líder: escribe.
    await conRol(OTRO, async () => {
      await expect(db.query(insert)).resolves.toBeDefined()
    })

    // El Líder, sin fila: manda el rol de siempre.
    await conRol(LIDER, async () => {
      await expect(db.query(insert)).resolves.toBeDefined()
    })

    // …y el veto le alcanza al Líder también: la fila manda para abajo.
    await conRol(LIDER, async () => {
      await db.query(
        `insert into public.usuario_vista (usuario_id, vista, permitido, updated_by)
         values ($1, 'config_items', false, $1)`,
        [LIDER]
      )
    })
    await conRol(LIDER, async () => {
      await expect(db.query(insert)).rejects.toThrow(/row-level security/i)
    })
  })
})
