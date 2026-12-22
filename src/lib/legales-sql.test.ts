import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { bloqueSql } from './supabaseSql'

/**
 * LEGALES · EL BLOQUE `legales.sql`
 *
 * El espejo mínimo: los ayudantes que el bloque llama (`profiles`,
 * `puede_ver_vista`, `puede_bonos`) con la MISMA forma que los reales — así
 * se puede probar la cerradura entera: los checks de la tabla, el RLS con
 * roles de verdad y el veto por persona de la vista nueva.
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
    -- Supabase lo trae de fábrica: sin esto el nextval del DEFAULT de
    -- codigo truena ANTES de que el RLS siquiera evalúe la inserción.
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  end $$;

  -- Supabase: storage, que es donde viven las políticas de los adjuntos.
  create schema if not exists storage;
  create table if not exists storage.buckets (id text primary key, name text, public boolean default false);
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text,
    name text
  );
  alter table storage.objects enable row level security;
  do $$ begin
    grant usage on schema storage to anon, authenticated;
  end $$;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  grant select on storage.buckets to anon, authenticated;

  create table if not exists public.profiles (
    id uuid primary key,
    rol text not null,
    activo boolean not null default true
  );

  -- La lista VIEJA de vistas (nueve): el bloque de Legales es el que le
  -- tiene que sumar 'legales'.
  create table if not exists public.usuario_vista (
    usuario_id uuid references public.profiles (id) on delete cascade,
    vista text not null check (vista in (
      'resultados', 'gran_cosecha', 'soporte', 'acuerdos',
      'gestion', 'compensacion', 'menu_sucursal', 'cierres',
      'config_items'
    )),
    permitido boolean not null
  );

  -- Copia literal de accesos-vistas.sql: la fila del Líder manda, sin fila
  -- manda el default del rol que llama.
  create or replace function public.puede_ver_vista(p_vista text, p_defecto boolean default true)
  returns boolean language sql stable security definer set search_path = public as $$
    select coalesce(
      (select v.permitido
         from public.usuario_vista v
        where v.usuario_id = auth.uid() and v.vista = p_vista),
      p_defecto
    );
  $$;

  -- Copia literal de bonos.sql: la cerradura de Compensación con su veto.
  create or replace function public.puede_bonos()
  returns boolean language sql stable security definer set search_path = public as $$
    select public.puede_ver_vista('compensacion', exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.rol in ('LIDER', 'GERENTE_TH') and p.activo
    ));
  $$;

  -- La nómina espejo, con la MISMA forma del bloque nomina-trabajadores.sql.
  create table if not exists public.trabajadores_nomina (
    sucursal_id uuid not null,
    nacionalidad text not null default 'V',
    dni bigint not null,
    datos jsonb not null,
    actualizado_en timestamptz not null default now(),
    created_at timestamptz not null default now(),
    primary key (sucursal_id, nacionalidad, dni)
  );
`

const LIDER = '00000000-0000-0000-0000-0000000000aa'
const GERENTE_TH = '00000000-0000-0000-0000-0000000000bb'
const EVALUADOR = '00000000-0000-0000-0000-0000000000cc'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(DDL)
  // Dos corridas seguidas: el bloque tiene que seguir limpio (idempotente).
  await db.exec(bloqueSql('legales.sql'))
  await db.exec(bloqueSql('legales.sql'))

  await db.query(
    `insert into auth.users (id) values ($1), ($2), ($3)`,
    [LIDER, GERENTE_TH, EVALUADOR]
  )
  await db.query(
    `insert into public.profiles (id, rol) values ($1, 'LIDER'), ($2, 'GERENTE_TH'), ($3, 'EVALUADOR')`,
    [LIDER, GERENTE_TH, EVALUADOR]
  )
  await db.query(
    `insert into public.trabajadores_nomina (sucursal_id, nacionalidad, dni, datos) values
       (gen_random_uuid(), 'V', 12345678, '{"name":"Maria","lastname":"Perez","branch_name":"Norte"}')`
  )
  // Dos casos de ejemplo, insertados como DUEÑO de la tabla (sin RLS) y SIN
  // código: los pone la secuencia (LEG-1, LEG-2), que es lo que se prueba.
  await db.query(
    `insert into public.legales_caso
       (trabajador_dni, trabajador_nombre, estado, fecha_inicio, resultado)
     values
       (12345678, 'María Pérez', 'Abierto', '2026-11-01', null),
       (87654321, 'José Gómez', 'Cerrado', '2026-10-01', 'Desistimiento')`
  )
})

afterAll(async () => {
  await db.close()
})

async function contar(sql: string): Promise<number> {
  const r = await db.query<{ n: string | number }>(sql)
  return Number(r.rows[0].n)
}

/** Setea el usuario (la claim que lee `auth.uid()`), de SESIÓN. */
async function como(usuario: string): Promise<void> {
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

describe('legales.sql · la tabla y sus checks', () => {
  it('la numeración sale de la secuencia y no se repite', async () => {
    const r = await db.query<{ n: number }>(
      `select count(*) as n from public.legales_caso where codigo ~ '^LEG-[0-9]+$'`
    )
    expect(Number(r.rows[0].n)).toBe(2)
    await db.query(
      `insert into public.legales_caso (trabajador_dni, trabajador_nombre) values (99, 'Otro Caso')`
    )
    const nuevo = await db.query<{ codigo: string }>(
      `select codigo from public.legales_caso where trabajador_dni = 99`
    )
    expect(nuevo.rows[0].codigo).toMatch(/^LEG-\d+$/)
    await db.query(`delete from public.legales_caso where trabajador_dni = 99`)
  })

  it('cerrar sin resultado y las fechas invertidas las rechaza la BASE', async () => {
    await expect(
      db.query(
        `insert into public.legales_caso
           (trabajador_dni, trabajador_nombre, estado, fecha_inicio)
         values (1, 'Sin Resultado', 'Cerrado', '2026-11-01')`
      )
    ).rejects.toThrow(/legales_cerrado_con_resultado/)

    await expect(
      db.query(
        `insert into public.legales_caso
           (trabajador_dni, trabajador_nombre, fecha_inicio, proxima_audiencia)
         values (2, 'Fechas Invertidas', '2026-11-10', '2026-11-01')`
      )
    ).rejects.toThrow(/legales_fechas/)
  })

  it('el sello de `updated_at` lo pone el trigger, no la pantalla', async () => {
    await db.query(
      `update public.legales_caso set updated_at = '2020-01-01T00:00:00Z' where codigo = 'LEG-1'`
    )
    const r = await db.query<{ updated_at: string }>(
      `select updated_at from public.legales_caso where codigo = 'LEG-1'`
    )
    expect(new Date(r.rows[0].updated_at).getFullYear()).toBeGreaterThan(2021)
  })
})

describe('legales.sql · la cerradura', () => {
  it('el Líder y el Gerente de Talento Humano ven y gestionan los casos', async () => {
    for (const usuario of [LIDER, GERENTE_TH]) {
      await conRol(usuario, async () => {
        expect(await contar('select count(*) as n from public.legales_caso')).toBeGreaterThanOrEqual(2)
        await db.query(
          `insert into public.legales_caso (trabajador_dni, trabajador_nombre)
           values (555${usuario === LIDER ? '1' : '2'}, 'Prueba Rol')`
        )
        await db.query(
          `delete from public.legales_caso where trabajador_nombre = 'Prueba Rol'`
        )
      })
    }
  })

  it('un Evaluador no ve un caso ni lo toca: RLS desde la base', async () => {
    await conRol(EVALUADOR, async () => {
      expect(await contar('select count(*) as n from public.legales_caso')).toBe(0)
      await expect(
        db.query(
          `insert into public.legales_caso (trabajador_dni, trabajador_nombre)
           values (777, 'No Debería')`
        )
      ).rejects.toThrow(/row-level security/i)
    })
  })

  it('el veto por persona (vista `legales`) manda sobre el rol', async () => {
    // El Líder le veta la sección al Gerente TH: deja de ver TODO, aunque
    // su rol lo da por defecto.
    await db.query(
      `insert into public.usuario_vista (usuario_id, vista, permitido)
       values ($1, 'legales', false)`,
      [GERENTE_TH]
    )
    await conRol(GERENTE_TH, async () => {
      expect(await contar('select count(*) as n from public.legales_caso')).toBe(0)
    })
    // Y con la fila eliminada (volver al rol) vuelve a entrar.
    await db.query(`delete from public.usuario_vista where vista = 'legales'`)
    await conRol(GERENTE_TH, async () => {
      expect(await contar('select count(*) as n from public.legales_caso')).toBeGreaterThanOrEqual(2)
    })
  })

  it('anon no tiene ni el privilegio de tabla', async () => {
    expect(
      await contar(
        `select case when has_table_privilege('anon', 'public.legales_caso', 'select')
                then 1 else 0 end as n`
      )
    ).toBe(0)
  })
})

describe('legales.sql · el resto de las piezas', () => {
  it('la lista de vistas acepta `legales` y sigue frenando cualquier otra', async () => {
    await db.query(
      `insert into public.usuario_vista (usuario_id, vista, permitido)
       values ($1, 'legales', true)`,
      [LIDER]
    )
    await expect(
      db.query(
        `insert into public.usuario_vista (usuario_id, vista, permitido)
         values ($1, 'vista_inventada', true)`,
        [LIDER]
      )
    ).rejects.toThrow(/usuario_vista_vista_check/)
    await db.query(`delete from public.usuario_vista where vista = 'legales'`)
  })

  it('la nómina se sigue leyendo aunque Compensación esté vetada', async () => {
    // El veto de bonos no puede dejar a Legales SIN selector de
    // trabajadores: por eso la política quedó `puede_bonos() or puede_legales()`.
    await db.query(
      `insert into public.usuario_vista (usuario_id, vista, permitido)
       values ($1, 'compensacion', false)`,
      [GERENTE_TH]
    )
    await conRol(GERENTE_TH, async () => {
      expect(
        await contar(
          `select case when public.puede_bonos() then 1 else 0 end as n`
        )
      ).toBe(0)
      expect(await contar('select count(*) as n from public.trabajadores_nomina')).toBe(1)
    })
    await db.query(`delete from public.usuario_vista where vista = 'compensacion'`)
  })

  it('los ayudantes del bloque son sólo de sesión', async () => {
    expect(
      await contar(
        `select case when has_function_privilege('anon', 'public.puede_legales()', 'execute')
                then 1 else 0 end as n`
      )
    ).toBe(0)
    expect(
      await contar(
        `select case when has_function_privilege('authenticated', 'public.puede_legales()', 'execute')
                then 1 else 0 end as n`
      )
    ).toBe(1)
    expect(
      await contar(
        `select case when has_function_privilege('anon', 'public.legales_sellar()', 'execute')
                then 1 else 0 end as n`
      )
    ).toBe(0)
  })
})

describe('legales.sql · el expediente: notas y adjuntos', () => {
  it('la bitácora se escribe con la misma cerradura y no acepta notas vacías', async () => {
    // El check de la base: ni blanco ni espacios.
    await expect(
      db.query(`insert into public.legales_nota (codigo_caso, texto) values ('LEG-1', '   ')`)
    ).rejects.toThrow(/legales_nota_texto_check/)

    await conRol(GERENTE_TH, async () => {
      await db.query(
        `insert into public.legales_nota (codigo_caso, autor_nombre, texto)
         values ('LEG-1', 'Gerente TH', 'Se citó al trabajador para el 20/12.')`
      )
      expect(
        await contar(`select count(*) as n from public.legales_nota where codigo_caso = 'LEG-1'`)
      ).toBe(1)
    })

    // El Evaluador no lee la bitácora ni le escribe: misma llave que la tabla.
    await conRol(EVALUADOR, async () => {
      expect(await contar('select count(*) as n from public.legales_nota')).toBe(0)
      await expect(
        db.query(`insert into public.legales_nota (codigo_caso, texto) values ('LEG-1', 'x')`)
      ).rejects.toThrow(/row-level security/i)
    })
    await db.query(`delete from public.legales_nota where codigo_caso = 'LEG-1'`)
  })

  it('si el caso se borra, su bitácora se va con él (cascade)', async () => {
    await db.query(
      `insert into public.legales_caso (codigo, trabajador_dni, trabajador_nombre)
       values ('LEG-999', 424242, 'Caso Borrable')`
    )
    await db.query(`insert into public.legales_nota (codigo_caso, texto) values ('LEG-999', 'nota vieja')`)
    await db.query(`delete from public.legales_caso where codigo = 'LEG-999'`)
    expect(
      await contar(`select count(*) as n from public.legales_nota where codigo_caso = 'LEG-999'`)
    ).toBe(0)
  })

  it('el bucket de los adjuntos es PRIVADO y se cierra con la MISMA llave', async () => {
    // `public = false`: los documentos se leen con URL firmada, nada más.
    expect(
      await contar(
        `select case when b."public" then 1 else 0 end as n from storage.buckets b where b.id = 'legales'`
      )
    ).toBe(0)

    // Las dos caras de la política, con `puede_legales()`.
    const politicas = await db.query<{ qual: string; with_check: string }>(
      `select qual, with_check from pg_policies
        where policyname = 'legales_storage' and tablename = 'objects'`
    )
    expect(politicas.rows).toHaveLength(1)
    expect(politicas.rows[0].qual).toContain('puede_legales()')
    expect(politicas.rows[0].with_check).toContain('puede_legales()')

    // El Evaluador ni siquiera lista la carpeta…
    await conRol(EVALUADOR, async () => {
      expect(
        await contar(`select count(*) as n from storage.objects where bucket_id = 'legales'`)
      ).toBe(0)
      await expect(
        db.query(`insert into storage.objects (bucket_id, name) values ('legales', 'LEG-1/hack.pdf')`)
      ).rejects.toThrow(/row-level security/i)
    })

    // …y el Gerente de Talento Humano sí arma el expediente.
    await conRol(GERENTE_TH, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('legales', 'LEG-1/contrato.pdf')`)
      expect(
        await contar(`select count(*) as n from storage.objects where bucket_id = 'legales'`)
      ).toBe(1)
    })
    await db.query(`delete from storage.objects where bucket_id = 'legales'`)
  })
})
