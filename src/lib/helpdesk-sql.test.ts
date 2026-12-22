import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { bloqueSql } from './supabaseSql'

/**
 * helpdesk.sql (Métricas Dev), ejecutado en un Postgres de verdad.
 *
 * POR QUÉ EXISTE ESTE TEST
 * ------------------------
 * Ése es el único archivo donde vive quién puede hacer qué en Métricas Dev,
 * y las reglas que sólo fallan cuando alguien consulta con el rol
 * equivocado:
 *
 *  1. SÓLO el equipo Dev (LÍDER y DEVELOPER) CREA y LEE casos: las
 *     sucursales quedaron fuera — el tablero lo alimenta el equipo. La
 *     sucursal del caso es un DATO opcional, no una candado.
 *  2. El equipo gestiona (estados, prioridad, asignación) y el resto no
 *     toca nada: el UPDATE devuelve 0 filas, no error.
 *  3. El chat es del equipo: los mensajes `branch` YA NO EXISTEN (nadie
 *     de sucursal escribe ni lee), y las NOTAS INTERNAS tampoco salen.
 *  4. El `updated_at` del caso lo mueve el trigger `security definer`
 *     cuando el equipo manda un mensaje (por eso está security definer y
 *     no a mano).
 *  5. El `codigo` sale de la SECUENCIA: HD-1043 es el primero y no se
 *     repite aunque dos sesiones creen a la vez.
 *
 * Acá se corre el bloque TAL COMO se pega al SQL Editor, dos veces (tiene
 * que ser idempotente), sobre un espejo mínimo de sucursales, profiles y
 * la función `es_lider()`.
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
    -- Mismo default que Supabase: todo lo que se cree en public es usable
    -- por los dos roles; las POLÍTICAS son las que filtran qué se ve.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    -- …y la secuencia del código HD-#### también: el default del ticket la
    -- usa al insertar, desde la sesión del equipo.
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  end $$;

  -- Espejo mínimo de profiles: el bloque no lo toca, pero es_equipo_dev() y
  -- es_lider() lo leen. El check es el mismo de la base (con DEVELOPER).
  create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    nombre text not null default '',
    rol text not null default 'SIN_ROL'
      check (rol in ('SIN_ROL','LIDER','EVALUADOR','GERENTE_S','GERENTE_C','GERENTE_TH','JUEZ','DEVELOPER','COOR_ACU','AUD_EX')),
    sucursal_id uuid,
    activo boolean not null default true
  );

  -- Sucursales: sólo la clave, que es lo que el caso referencia.
  create table public.sucursales (
    id uuid primary key default gen_random_uuid(),
    nombre text not null
  );

  -- es_lider() vive en el bloque RAÍZ de schema.sql y este bloque la usa
  -- en sus políticas.
  create or replace function public.es_lider()
  returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = auth.uid() and p.rol = 'LIDER' and p.activo);
  $$;
`

const LIDER = '00000000-0000-0000-0000-000000000d01'
const SUCURSAL = '00000000-0000-0000-0000-000000000d02'
const SUCURSAL_ID = '00000000-0000-0000-0000-000000000d03'
const OTRA_SUCURSAL = '00000000-0000-0000-0000-000000000d04'
const DEV = '00000000-0000-0000-0000-000000000d05'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(DDL)
  await db.exec(
    `insert into auth.users (id) values
       ('${LIDER}'), ('${SUCURSAL}'), ('${DEV}')`
  )
  await db.exec(
    `insert into public.sucursales (id, nombre) values
       ('${SUCURSAL_ID}', 'Sucursal Las Mercedes'),
       ('${OTRA_SUCURSAL}', 'Sucursal El Bosque')`
  )
  // El equipo Dev (sin sucursal: el caso lo elige él) y un usuario de
  // sucursal —el que YA NO entra al tablero— para probar los cortes.
  await db.exec(
    `insert into public.profiles (id, nombre, rol, sucursal_id) values
       ('${LIDER}', 'Ana Líder', 'LIDER', null),
       ('${SUCURSAL}', 'Carlos Sucursal', 'EVALUADOR', '${SUCURSAL_ID}'),
       ('${DEV}', 'Tomás Developer', 'DEVELOPER', null)`
  )
  // Primera corrida… y la segunda: el bloque tiene que ser idempotente.
  await db.exec(bloqueSql('helpdesk.sql'))
  await db.exec(bloqueSql('helpdesk.sql'))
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
 * `fn` en esa sesión. Siempre vuelve al rol original.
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

/** Baja al rol `anon`: nadie sin sesión toca el tablero. */
async function conAnon(fn: () => Promise<void>): Promise<void> {
  await como(null)
  await db.exec('set role anon')
  try {
    await fn()
  } finally {
    await db.exec('reset role')
  }
}

/** Crea un caso devolviendo su código — fuera de `conRol` corre con los
 *  permisos del dueño de las tablas (es setup, no comportamiento). */
async function crearCaso(titulo = 'El POS no imprime'): Promise<string> {
  const r = await db.query<{ codigo: string }>(
    `insert into helpdesk_ticket
       (titulo, descripcion, sucursal_id, sucursal_nombre, reportado_nombre,
        categoria, prioridad)
     values ($1, 'Falla al cerrar el turno', $2, 'Sucursal Las Mercedes',
             'Carlos Sucursal', 'Impresoras y Etiquetadoras', 'Alta')
     returning codigo`,
    [titulo, SUCURSAL_ID]
  )
  return r.rows[0].codigo
}

describe('helpdesk.sql · casos', () => {
  it('nace numerado desde HD-1043, con el default de la secuencia', async () => {
    await conRol(DEV, async () => {
      expect(await crearCaso()).toBe('HD-1043')
    })
    // El default corre en la sesión del equipo: si la secuencia no
    // estuviera concedida, el INSERT moriría antes de llegar al RLS.
    await conRol(DEV, async () => {
      expect(await crearCaso('Segundo caso')).toBe('HD-1044')
    })
  })

  it('CREA sólo el equipo Dev: la sucursal ya no reporta y la sucursal del caso es opcional', async () => {
    // El equipo crea —con sucursal de la del perfil o sin ninguna—.
    await conRol(DEV, async () => {
      expect(await crearCaso('Caso interno del Dev')).toMatch(/^HD-/)
      const sinSucursal = await db.query<{ codigo: string }>(
        `insert into helpdesk_ticket (titulo, categoria)
         values ('Solicitud interna', 'Sistema / ERP') returning codigo`
      )
      expect(sinSucursal.rows[0].codigo).toMatch(/^HD-/)
    })
    await conRol(LIDER, async () => {
      expect(await crearCaso('Caso del Líder')).toMatch(/^HD-/)
    })

    // La sucursal: el `with check` la rechaza — ya no reporta casos.
    await conRol(SUCURSAL, async () => {
      await expect(crearCaso('De la tienda')).rejects.toThrow(/row-level security/i)
    })
    // Y anon, ni hablar.
    await conAnon(async () => {
      await expect(crearCaso('Anónimo')).rejects.toThrow(/permission denied|row-level security/i)
    })
  })

  it('LEE sólo el equipo Dev; la sucursal no ve ni un caso', async () => {
    await conRol(DEV, async () => {
      const r = await db.query(`select codigo from helpdesk_ticket`)
      expect(r.rows.length).toBeGreaterThanOrEqual(3)
    })
    // RLS de SELECT: sin error y SIN filas (no es un 403, es filtrado).
    await conRol(SUCURSAL, async () => {
      const r = await db.query(`select codigo from helpdesk_ticket`)
      expect(r.rows).toHaveLength(0)
    })
    await conAnon(async () => {
      await expect(db.query(`select codigo from helpdesk_ticket`)).rejects.toThrow(
        /permission denied|row-level security/i
      )
    })
  })

  it('la sucursal NO gestiona: su UPDATE del caso no toca ninguna fila', async () => {
    const codigo = await crearCaso('Caso que la sucursal quiere cerrar sola')
    await conRol(SUCURSAL, async () => {
      const r = await db.query(
        `update helpdesk_ticket set estado = 'Cerrado', prioridad = 'Baja'
          where codigo = $1 returning codigo`,
        [codigo]
      )
      // Sin error y SIN filas: la política la deja afuera.
      expect(r.rows).toHaveLength(0)
    })
    const r = await db.query<{ estado: string }>(
      `select estado from helpdesk_ticket where codigo = $1`,
      [codigo]
    )
    expect(r.rows[0].estado).toBe('Abierto')
  })

  it('el equipo gestiona: estado, prioridad y técnico', async () => {
    const codigo = await crearCaso('Caso que el Dev toma')
    await conRol(DEV, async () => {
      const r = await db.query(
        `update helpdesk_ticket
            set estado = 'En Progreso', prioridad = 'Crítica',
                tecnico_dni = 12345678, tecnico_nombre = 'Luis Soporte'
          where codigo = $1 returning codigo`,
        [codigo]
      )
      expect(r.rows).toHaveLength(1)
    })
    const r = await db.query<{ estado: string; tecnico_nombre: string }>(
      `select estado, tecnico_nombre from helpdesk_ticket where codigo = $1`,
      [codigo]
    )
    expect(r.rows[0].estado).toBe('En Progreso')
    expect(r.rows[0].tecnico_nombre).toBe('Luis Soporte')
  })

  it('los estados y las categorías los decide el CATÁLOGO, no un check', async () => {
    // La SEMILLA trae los que ya existían: los casos viejos siguen
    // mostrándose y no se empieza de cero.
    const est = await db.query(`select nombre from helpdesk_estado order by orden`)
    expect(est.rows.map((r) => (r as { nombre: string }).nombre)).toEqual([
      'Abierto',
      'En Progreso',
      'Resuelto',
      'Cerrado'
    ]);
    const cat = await db.query(`select count(*)::int as n from helpdesk_categoria`)
    expect((cat.rows[0] as { n: number }).n).toBe(9);

    // Un estado NUEVO —creado desde la pantalla— SÍ entra: el check que
    // lo rechazaba ya no existe, la validez la decide el catálogo.
    await conRol(DEV, async () => {
      await db.query(`insert into helpdesk_estado (nombre, orden) values ('Esperando cliente', 5)`);
      const codigo = await crearCaso('Caso con estado nuevo');
      await db.query(`update helpdesk_ticket set estado = 'Esperando cliente' where codigo = $1`, [
        codigo
      ]);
      const r = await db.query(`select estado from helpdesk_ticket where codigo = $1`, [codigo]);
      expect((r.rows[0] as { estado: string }).estado).toBe('Esperando cliente');
      await db.query(`delete from helpdesk_estado where nombre = 'Esperando cliente'`);
    });

    // La CATEGORÍA vieja sigue válida (es el histórico) y ya no la
    // limita un check de nueve valores.
    await conRol(DEV, async () => {
      await expect(
        db.query(`insert into helpdesk_ticket (titulo, categoria) values ('Caso viejo', 'Sistema / ERP')`)
      ).resolves.toBeDefined();
    });
  })

  it('ELIMINAR es del equipo: el caso y sus mensajes caen en cascada; la sucursal no borra', async () => {
    const codigo = await crearCaso('Caso que se va a borrar')
    await conRol(DEV, async () => {
      await db.query(
        `insert into helpdesk_mensaje (codigo_ticket, sender_type, sender_name, texto)
         values ($1, 'it', 'Tomás Developer', 'Prueba de chat')`,
        [codigo]
      )
      const r = await db.query(`delete from helpdesk_ticket where codigo = $1 returning codigo`, [codigo])
      expect(r.rows).toHaveLength(1)
    })
    // Los mensajes cayeron en cascada (no queda chat huérfano)…
    const m = await db.query(`select count(*)::int as n from helpdesk_mensaje where codigo_ticket = $1`, [codigo])
    expect((m.rows[0] as { n: number }).n).toBe(0)
    // …y una sucursal no borra nada (0 filas, sin error).
    const codigo2 = await crearCaso('Otro caso, intocable')
    await conRol(SUCURSAL, async () => {
      const r = await db.query(`delete from helpdesk_ticket where codigo = $1 returning codigo`, [codigo2])
      expect(r.rows).toHaveLength(0)
    })
  })
})

describe('helpdesk.sql · el equipo reparte', () => {
  it('el DEVELOPER asigna —por usuario, sin DNI— porque el equipo es un solo par', async () => {
    const codigo = await crearCaso('Caso para un usuario del equipo')
    await conRol(DEV, async () => {
      const r = await db.query<{ tecnico_usuario: string }>(
        `update helpdesk_ticket set tecnico_usuario = '${DEV}', tecnico_nombre = 'Tomás Developer'
          where codigo = $1 returning tecnico_usuario`,
        [codigo]
      )
      // El disparador (`es_gerente_dev()`) los deja: hoy atender y
      // administrar son el MISMO par (LÍDER y DEVELOPER).
      expect(r.rows[0].tecnico_usuario).toBe(DEV)
    })
  })

  it('el Líder reparte por DNI de la nómina', async () => {
    const codigo = await crearCaso('Caso que el Líder reparte')
    await conRol(LIDER, async () => {
      const r = await db.query<{ tecnico_dni: number }>(
        `update helpdesk_ticket set tecnico_dni = 44444444, tecnico_nombre = 'Rosa Redes'
          where codigo = $1 returning tecnico_dni`,
        [codigo]
      )
      expect(Number(r.rows[0].tecnico_dni)).toBe(44444444)
    })
  })

  it('la sucursal no reparte: el UPDATE no toca ninguna fila', async () => {
    const codigo = await crearCaso('Caso que la sucursal quiere asignar')
    await conRol(SUCURSAL, async () => {
      const r = await db.query(
        `update helpdesk_ticket set tecnico_dni = 55555555 where codigo = $1 returning codigo`,
        [codigo]
      )
      expect(r.rows).toHaveLength(0)
    })
  })
})

describe('helpdesk.sql · el equipo Dev', () => {
  it('la sucursal ni atiende el caso ni arma el equipo', async () => {
    const codigo = await crearCaso('Caso que la sucursal quiere atender')

    await conRol(SUCURSAL, async () => {
      // Ni cambia el estado (RLS la deja afuera)…
      const r = await db.query(
        `update helpdesk_ticket set estado = 'En Progreso' where codigo = $1 returning codigo`,
        [codigo]
      )
      expect(r.rows).toHaveLength(0)
      // …ni agrega gente al equipo de guardia.
      await expect(
        db.query(`insert into helpdesk_tecnico (dni, nombre) values (555, 'Invitado')`)
      ).rejects.toThrow(/row-level security/i)
    })

    const r = await db.query<{ estado: string }>(
      `select estado from helpdesk_ticket where codigo = $1`,
      [codigo]
    )
    expect(r.rows[0].estado).toBe('Abierto')
  })

  it('el DEVELOPER arma el equipo y escribe notas que la sucursal no ve', async () => {
    await conRol(DEV, async () => {
      await db.query(`insert into helpdesk_tecnico (dni, nombre) values (555, 'Invitado Dev')`)
      const alta = await db.query(`select dni from helpdesk_tecnico where dni = 555`)
      expect(alta.rows).toHaveLength(1)
      await db.query(`delete from helpdesk_tecnico where dni = 555`)

      // La nota interna la escribe el equipo…
      const codigo = await crearCaso('Caso con nota interna del equipo')
      await db.query(
        `insert into helpdesk_mensaje (codigo_ticket, sender_type, sender_name, texto, es_nota_interna)
         values ($1, 'it', 'Tomás Developer', 'Revisar hoy, es urgente', true)`,
        [codigo]
      )

      // …el equipo la lee…
      const n = await db.query<{ n: number }>(
        `select count(*)::int as n from helpdesk_mensaje
          where es_nota_interna = true and sender_name = 'Tomás Developer'`
      )
      expect(Number(n.rows[0].n)).toBe(1)
    })

    // …y la sucursal no ve NI el chat ni la nota.
    await conRol(SUCURSAL, async () => {
      const internas = await db.query(
        `select count(*)::int as n from helpdesk_mensaje where es_nota_interna = true`
      )
      expect((internas.rows[0] as { n: number }).n).toBe(0)
      const total = await db.query(`select count(*)::int as n from helpdesk_mensaje`)
      expect((total.rows[0] as { n: number }).n).toBe(0)
    })
  })
})

describe('helpdesk.sql · chat', () => {
  it('la sucursal ya no escribe NADA en el chat: ni como branch ni como TI', async () => {
    const codigo = await crearCaso('Para el chat')
    await conRol(SUCURSAL, async () => {
      await expect(
        db.query(
          `insert into helpdesk_mensaje (codigo_ticket, sender_type, sender_name, texto)
           values ($1, 'branch', 'Carlos Sucursal', 'Sigue fallando')`,
          [codigo]
        )
      ).rejects.toThrow(/row-level security/i)
      await expect(
        db.query(
          `insert into helpdesk_mensaje (codigo_ticket, sender_type, sender_name, texto)
           values ($1, 'it', 'Falso TI', 'Le cambio el estado yo')`,
          [codigo]
        )
      ).rejects.toThrow(/row-level security/i)
      await expect(
        db.query(
          `insert into helpdesk_mensaje (codigo_ticket, sender_type, sender_name, texto)
           values ($1, 'system', 'Sistema HelpDesk', 'Resuelto solito')`,
          [codigo]
        )
      ).rejects.toThrow(/row-level security/i)
    })
  })

  it('el equipo escribe como TI y como sistema', async () => {
    const codigo = await crearCaso('Para el chat del equipo')
    await conRol(LIDER, async () => {
      await db.query(
        `insert into helpdesk_mensaje (codigo_ticket, sender_type, sender_name, texto)
         values ($1, 'it', 'Ana Líder (TI)', 'Revisamos el caso')`,
        [codigo]
      )
    })
    await conRol(DEV, async () => {
      await db.query(
        `insert into helpdesk_mensaje (codigo_ticket, sender_type, sender_name, texto)
         values ($1, 'system', 'Sistema HelpDesk', 'Caso asignado')`,
        [codigo]
      )
    })
    const r = await db.query(
      `select sender_type from helpdesk_mensaje where codigo_ticket = $1 order by created_at`,
      [codigo]
    )
    expect(r.rows.map((f) => (f as { sender_type: string }).sender_type)).toEqual([
      'it',
      'system'
    ])
  })

  it('el mensaje del equipo mueve el updated_at del caso (trigger definer)', async () => {
    const codigo = await crearCaso('Caso para el sello')
    // Lo pongo viejo a mano: sin el trigger, el mensaje lo dejaría igual.
    await db.query(
      `update helpdesk_ticket set updated_at = now() - interval '1 hour' where codigo = $1`,
      [codigo]
    )
    await conRol(DEV, async () => {
      await db.query(
        `insert into helpdesk_mensaje (codigo_ticket, sender_type, sender_name, texto)
         values ($1, 'it', 'Tomás Developer', ' Contestado')`,
        [codigo]
      )
    })
    const r = await db.query<{ fresco: boolean }>(
      `select updated_at > now() - interval '5 minutes' as fresco
         from helpdesk_ticket where codigo = $1`,
      [codigo]
    )
    expect(r.rows[0].fresco).toBe(true)
  })
})

describe('helpdesk.sql · equipo Dev', () => {
  it('lo carga y quita SÓLO el equipo (Líder o DEVELOPER); el resto sólo lo lee', async () => {
    await conRol(SUCURSAL, async () => {
      await expect(
        db.query(
          `insert into helpdesk_tecnico (dni, nombre) values (87654321, 'Intruso')`
        )
      ).rejects.toThrow(/row-level security/i)
      const r = await db.query(`select count(*)::int as n from helpdesk_tecnico`)
      expect((r.rows[0] as { n: number }).n).toBe(0)
    })
    // El DEVELOPER también administra: hoy atender y administrar es el
    // mismo par (la cerradura `es_gerente_dev()` se mantiene aparte por
    // si algún día se separan).
    await conRol(DEV, async () => {
      await db.query(
        `insert into helpdesk_tecnico (dni, nacionalidad, nombre, especialidad)
         values (87654321, 'V', 'Luis Soporte', 'Redes')`
      )
      await db.query(`delete from helpdesk_tecnico where dni = 87654321`)
    })
    await conRol(LIDER, async () => {
      await db.query(
        `insert into helpdesk_tecnico (dni, nacionalidad, nombre, especialidad)
         values (87654321, 'V', 'Luis Soporte', 'Impresoras')`
      )
      // Re-elegir al mismo lo reactiva con la especialidad nueva (upsert).
      await db.query(
        `insert into helpdesk_tecnico (dni, nacionalidad, nombre, especialidad, activo)
         values (87654321, 'V', 'Luis Soporte', 'Impresoras', false)
         on conflict (nacionalidad, dni)
         do update set especialidad = excluded.especialidad, activo = excluded.activo`
      )
    })
    const r = await db.query<{ especialidad: string; activo: boolean }>(
      `select especialidad, activo from helpdesk_tecnico where dni = 87654321`
    )
    expect(r.rows[0].especialidad).toBe('Impresoras')
    expect(r.rows[0].activo).toBe(false)
    await conRol(LIDER, async () => {
      await db.query(`delete from helpdesk_tecnico where dni = 87654321`)
    })
    const luego = await db.query(
      `select count(*)::int as n from helpdesk_tecnico where dni = 87654321`
    )
    expect((luego.rows[0] as { n: number }).n).toBe(0)
  })
})

describe('helpdesk.sql · sucursales múltiples y subcategorías', () => {
  it('un caso toca UNA, VARIAS, TODAS o NINGUNA sucursal', async () => {
    let dos: { sucursales_nombres: string[]; sucursal_ids: string[] } | undefined
    await conRol(DEV, async () => {
      const insertado = await db.query<{ sucursales_nombres: string[]; sucursal_ids: string[] }>(
        `insert into helpdesk_ticket
           (titulo, categoria, sucursales_nombres, sucursal_ids, sucursal_nombre)
         values ('Falla en dos tiendas', 'Sistema / ERP',
                 array['Sucursal Las Mercedes', 'Sucursal El Bosque'],
                 array[$1::uuid, $2::uuid], 'Sucursal Las Mercedes')
         returning sucursales_nombres, sucursal_ids`,
        [SUCURSAL_ID, OTRA_SUCURSAL]
      )
      dos = insertado.rows[0]
    })
    expect(dos?.sucursales_nombres).toEqual(['Sucursal Las Mercedes', 'Sucursal El Bosque'])
    expect(dos?.sucursal_ids).toHaveLength(2)

    // …y el caso INTERNO nace sin ninguna (el default), sin que el
    // campo viejo (`sucursal_nombre`) sea obligatorio.
    await conRol(DEV, async () => {
      await expect(
        db.query(
          `insert into helpdesk_ticket (titulo, categoria) values ('Caso interno', 'Mejoras y funciones')`
        )
      ).resolves.toBeDefined()
    })
    const interno = await db.query<{ n: number; nombre: string | null }>(
      `select cardinality(sucursales_nombres)::int as n, sucursal_nombre as nombre
         from helpdesk_ticket where titulo = 'Caso interno'`
    )
    expect(interno.rows[0].n).toBe(0)
    // `sucursal_nombre` nace vacío (columna not null default '')
    expect(interno.rows[0].nombre ?? '').toBe('')
  })

  it('la corrida del bloque RESPALDA a las sucursales viejas (sólo las vacías)', async () => {
    // Fila "vieja": sólo el campo único, sin las columnas nuevas.
    await db.query(
      `insert into helpdesk_ticket
         (titulo, categoria, sucursal_nombre, sucursales_nombres)
       values ('Caso de antes', 'Redes y Wi-Fi', 'Sucursal El Bosque', '{}')`
    )
    // NUEVA selección hecha DESPUÉS del respaldo: un repegado posterior
    // no la pisa.
    await db.query(
      `insert into helpdesk_ticket
         (titulo, categoria, sucursales_nombres)
       values ('Caso ya elegido', 'Redes y Wi-Fi', array['Sucursal Las Mercedes'])`
    )
    // La corrida del bloque (es idempotente) corre el update de respaldo…
    await db.exec(bloqueSql('helpdesk.sql'))
    // …que llena SÓLO la fila vieja.
    const r = await db.query<{ titulo: string; s: string[] }>(
      `select titulo, sucursales_nombres as s from helpdesk_ticket
        where titulo in ('Caso de antes', 'Caso ya elegido') order by titulo`
    )
    expect(r.rows).toEqual([
      { titulo: 'Caso de antes', s: ['Sucursal El Bosque'] },
      { titulo: 'Caso ya elegido', s: ['Sucursal Las Mercedes'] },
    ])
  })

  it('los Devs crean subcategorías; la sucursal ni siquiera las lista', async () => {
    await conRol(SUCURSAL, async () => {
      await expect(
        db.query(`insert into helpdesk_subcategoria (categoria, nombre) values ('Reportes y descargas', 'Nada')`)
      ).rejects.toThrow(/row-level security/i)
      const r = await db.query(`select count(*)::int as n from helpdesk_subcategoria`)
      expect((r.rows[0] as { n: number }).n).toBe(0)
    })
    let id = ''
    await conRol(DEV, async () => {
      const r = await db.query<{ id: string }>(
        `insert into helpdesk_subcategoria (categoria, nombre)
         values ('Reportes y descargas', 'Exportación a Excel') returning id`
      )
      id = (r.rows[0] as { id: string }).id
      // La repetida DENTRO de la misma categoría no entra…
      await expect(
        db.query(
          `insert into helpdesk_subcategoria (categoria, nombre)
           values ('Reportes y descargas', 'Exportación a Excel')`
        )
      ).rejects.toThrow(/duplicate key/i)
      // …pero el mismo nombre en OTRA categoría sí es otra subcategoría.
      await expect(
        db.query(
          `insert into helpdesk_subcategoria (categoria, nombre)
           values ('Credenciales y permisos', 'Exportación a Excel')`
        )
      ).resolves.toBeDefined()
      // El nombre no puede quedar vacío.
      await expect(
        db.query(`insert into helpdesk_subcategoria (categoria, nombre) values ('Mejoras y funciones', '   ')`)
      ).rejects.toThrow(/check constraint/i)
    })
    await db.query(`delete from helpdesk_subcategoria where id = $1`, [id])
  })

  it('quitar la subcategoría no borra sus casos: quedan con el nombre', async () => {
    await conRol(DEV, async () => {
      const s = await db.query<{ id: string }>(
        `insert into helpdesk_subcategoria (categoria, nombre)
         values ('Mejoras y funciones', 'Botón que sobra') returning id`
      )
      const subId = (s.rows[0] as { id: string }).id
      const c = await db.query<{ codigo: string }>(
        `insert into helpdesk_ticket (titulo, categoria, subcategoria_id, subcategoria_nombre)
         values ('Quiten el botón', 'Mejoras y funciones', $1, 'Botón que sobra')
         returning codigo`,
        [subId]
      )
      await db.query(`delete from helpdesk_subcategoria where id = $1`, [subId])
      const r = await db.query<{ subcategoria_id: string | null; nombre: string }>(
        `select subcategoria_id, subcategoria_nombre as nombre from helpdesk_ticket
          where codigo = $1`,
        [(c.rows[0] as { codigo: string }).codigo]
      )
      expect(r.rows[0].subcategoria_id).toBeNull()
      expect(r.rows[0].nombre).toBe('Botón que sobra')
    })
  })

  it('anon no ve ni crea el catálogo de subcategorías', async () => {
    await conAnon(async () => {
      await expect(
        db.query(`select count(*)::int as n from helpdesk_subcategoria`)
      ).rejects.toThrow(/permission denied/i)
    })
  })
})

describe('helpdesk.sql · equipo del caso: los DOS Devs y su responsable', () => {
  it('ambos quedan en la lista y se elige quién responde', async () => {
    const codigo = await crearCaso('Caso para los dos')
    // Los DOS en la lista… con Ana (LÍDER) como responsable.
    await conRol(DEV, async () => {
      await db.query(
        `update helpdesk_ticket
            set devs_asignados = array[$1::uuid, $2::uuid],
                tecnico_usuario = $1, tecnico_nombre = 'Ana Líder'
          where codigo = $3`,
        [LIDER, DEV, codigo]
      )
    })
    // Cambiar SOLO el responsable dentro de la lista también pasa.
    await conRol(DEV, async () => {
      await db.query(
        `update helpdesk_ticket set tecnico_usuario = $1, tecnico_nombre = 'Tomás Developer'
          where codigo = $2`,
        [DEV, codigo]
      )
    })
    const r = await db.query<{ devs: string[]; resp: string }>(
      `select devs_asignados as devs, tecnico_usuario as resp from helpdesk_ticket where codigo = $1`,
      [codigo]
    )
    expect(r.rows[0].devs).toHaveLength(2)
    expect(r.rows[0].resp).toBe(DEV)

    // El responsable TIENE que estar entre los Devs del caso.
    await conRol(DEV, async () => {
      await expect(
        db.query(
          `update helpdesk_ticket set tecnico_usuario = $1 where codigo = $2`,
          [SUCURSAL, codigo]
        )
      ).rejects.toThrow(/responsable tiene que estar entre los Devs/i)
    })

    // Sacar a todos deja el caso SIN responsable (y sin lista).
    await conRol(DEV, async () => {
      await db.query(
        `update helpdesk_ticket set devs_asignados = '{}', tecnico_usuario = null, tecnico_nombre = null
          where codigo = $1`,
        [codigo]
      )
    })
    const limpio = await db.query<{ devs: number; resp: string | null }>(
      `select cardinality(devs_asignados)::int as devs, tecnico_usuario as resp
         from helpdesk_ticket where codigo = $1`,
      [codigo]
    )
    expect(limpio.rows[0].devs).toBe(0)
    expect(limpio.rows[0].resp).toBeNull()
  })

  it('una sucursal no arma equipo: el update ni le llega', async () => {
    const codigo = await crearCaso('Intocable para sucursal')
    await conRol(SUCURSAL, async () => {
      const r = await db.query(
        `update helpdesk_ticket set devs_asignados = array[$1::uuid] where codigo = $2`,
        [SUCURSAL, codigo]
      )
      expect(r.affectedRows ?? 0).toBe(0)
    })
    const r = await db.query<{ n: number }>(
      `select cardinality(devs_asignados)::int as n from helpdesk_ticket where codigo = $1`,
      [codigo]
    )
    expect(r.rows[0].n).toBe(0)
  })

  it('la corrida del bloque RESPALDA la lista desde el responsable viejo', async () => {
    // SIN SESIÓN (como en el SQL Editor): el disparador de asignación
    // sólo exime cuando `auth.uid()` es null, y la sesión anterior seguía
    // siendo la del test previo (sucursal).
    await como(null)
    // Fila de antes: responsable sin lista.
    await db.query(
      `insert into helpdesk_ticket
         (titulo, categoria, tecnico_usuario, tecnico_nombre)
       values ('Caso con responsable de antes', 'Credenciales y permisos', $1, 'Ana Líder')`,
      [LIDER]
    )
    // Un caso ya con lista NO se toca (el responsable también está dentro).
    await db.query(
      `insert into helpdesk_ticket
         (titulo, categoria, tecnico_usuario, devs_asignados)
       values ('Caso ya con lista', 'Credenciales y permisos', $1, array[$1::uuid])`,
      [DEV]
    )
    await db.exec(bloqueSql('helpdesk.sql'))
    const r = await db.query<{ titulo: string; devs: string[] }>(
      `select titulo, devs_asignados as devs from helpdesk_ticket
        where titulo in ('Caso con responsable de antes', 'Caso ya con lista') order by titulo`
    )
    expect(r.rows).toEqual([
      { titulo: 'Caso con responsable de antes', devs: [LIDER] },
      { titulo: 'Caso ya con lista', devs: [DEV] },
    ])
  })
})
