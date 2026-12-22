import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bloqueSql, schemaSql, sinComentarios } from './supabaseSql'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

/**
 * Funciones del schema, con lo que importa para el caso: si es security definer
 * y si tiene search_path fijo.
 */
function funcionesDelSchema(): Map<string, { definer: boolean; searchPath: boolean; trigger: boolean }> {
  const schema = sinComentarios(fuente('../../supabase/schema.sql'))
  const mapa = new Map<string, { definer: boolean; searchPath: boolean; trigger: boolean }>()
  for (const f of schema.matchAll(
    /create or replace function public\.(\w+)\s*\(([^)]*)\)([\s\S]*?)\$\$;/g
  )) {
    const nombre = f[1]
    const cuerpo = f[3]
    // El tipo de retorno va seguido de `language` en la misma línea, o en la
    // siguiente (`returns trigger` + `language plpgsql`).
    const ret = cuerpo.match(/returns\s+([^\n]*)/i)?.[1] ?? ''
    mapa.set(nombre, {
      definer: /security\s+definer/i.test(cuerpo),
      searchPath: /set\s+search_path/i.test(cuerpo),
      trigger: /^trigger\b/i.test(ret.trim())
    })
  }
  return mapa
}

/**
 * Los ayudantes que invocan las políticas RLS. Revocarles EXECUTE no es
 * endurecimiento: rompe la app entera, porque cada select/insert/update pasa por
 * ellos. La lista sale de los `using (...)` / `with check (...)` del propio SQL.
 */
function helpersDePolitica(): string[] {
  const archivos = [
    sinComentarios(bloqueSql('schema.sql')),
    sinComentarios(bloqueSql('incidencias.sql'))
  ]
  const usados = new Set<string>()
  for (const sql of archivos) {
    for (const p of sql.matchAll(/(?:using|with check)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/gi)) {
      for (const fn of p[1].matchAll(/public\.(\w+)\s*\(/g)) usados.add(fn[1])
    }
  }
  return [...usados].sort()
}

const remediation = sinComentarios(bloqueSql('permisos-funcion.sql'))
const schema = sinComentarios(bloqueSql('schema.sql'))
const schemaCompleto = sinComentarios(schemaSql())

/**
 * ¿Existe la función en `supabase/schema.sql`?
 *
 * Un revoke apuntando a una función que no existe hace fallar el archivo
 * entero en el SQL Editor, así que el chequeo no es cosmético: es la red que
 * evita que un `revoke` bien intencionado deje la base a medio camino.
 *
 * Se busca en el ARCHIVO ENTERO y no en el primer bloque: desde que cada
 * funcionalidad quedó en su propio bloque consolidado, una función puede
 * estar definida en un bloque y revocarse en otro (la de la pre-entrega, la
 * del enlace público, las del backfill de departamentos). Mirlar sólo el
 * primer bloque daba por inexistentes cinco funciones que sí están.
 */
function existeEnSchema(nombre: string): boolean {
  return new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${nombre}\\s*\\(`).test(schemaCompleto)
}

/** Todo el código de la app, para cruzar qué funciones se llaman por RPC. */
function codigoDeLaApp(): string {
  const raiz = fileURLToPath(new URL('../../src/', import.meta.url))
  let todo = ''
  for (const sub of ['lib', 'context', 'pages', 'components']) {
    const dir = join(raiz, sub)
    if (!existsSync(dir)) continue
    for (const archivo of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!archivo.isFile()) continue
      const nombre = join(archivo.parentPath ?? dir, archivo.name)
      if (!/\.(ts|tsx)$/.test(archivo.name)) continue
      if (/\.test\.tsx?$/.test(archivo.name)) continue
      todo += readFileSync(nombre, 'utf8') + '\n'
    }
  }
  return todo
}

const codigoApp = codigoDeLaApp()
const remitenteDeRespuestas = fuente('./offline/sync.ts')

describe('schema.sql · no rompe las políticas RLS', () => {
  const helpers = helpersDePolitica()

  it('el extractor encuentra los ayudantes de política', () => {
    // Si el extractor se rompe, los tests de abajo pasarían sin comprobar nada.
    expect(helpers).toContain('es_lider')
    expect(helpers).toContain('puede_ver_evaluacion')
    expect(helpers).toContain('puede_responder')
  })

  it('no revoca EXECUTE de ninguna función que usen las políticas', () => {
    // El error caro: revocar es_lider deja la base entera inaccesible.
    const revocadas = new Set(
      [...remediation.matchAll(/revoke\s+execute\s+on\s+function\s+public\.(\w+)/gi)].map((m) => m[1])
    )
    const rotas = helpers.filter((h) => revocadas.has(h))
    expect(rotas, `no se puede revocar: ${rotas.join(', ')}`).toEqual([])
  })

  it('tampoco los revoca en schema.sql (una instalación nueva los deja igual)', () => {
    const revocadas = new Set(
      [...schema.matchAll(/revoke\s+execute\s+on\s+function\s+public\.(\w+)/gi)].map((m) => m[1])
    )
    expect(helpers.filter((h) => revocadas.has(h))).toEqual([])
  })

  it('deja acceso a las dos de la pantalla de login, que corren sin sesión', () => {
    for (const fn of ['intento_login', 'email_por_usuario']) {
      // Nunca se les quita `anon`: en el login todavía no hay sesión. Lo que sí
      // sobra es `authenticated`, y quitárselo es seguro (ver AuthContext.signIn).
      expect(remediation).toMatch(new RegExp(`revoke[^;]*${fn}\\([^)]*\\) from public, authenticated;`, 'i'))
      expect(remediation).toMatch(new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${fn}\\([^)]*\\) to anon;`, 'i'))
      expect(remediation).not.toMatch(new RegExp(`revoke[^;]*${fn}[^;]* from [^;]*\\banon\\b`, 'i'))
    }
  })

  it('quita PUBLIC y el rol de la API, porque los permisos en Postgres son aditivos', () => {
    // El error del primer intento: revocar solo de PUBLIC no cambiaba nada, porque
    // el proyecto trae un `grant all on all functions` que deja permiso propio de
    // `anon`. Todo revoke tiene que llevar PUBLIC y el rol que se le quita.
    const revocadas = [...remediation.matchAll(/revoke\s+execute\s+on\s+function\s+public\.(\w+)[^;]*?from\s+([^;]+);/gi)]
    expect(revocadas.length).toBeGreaterThan(0)
    for (const [, fn, roles] of revocadas) {
      const lista = roles.split(',').map((r) => r.trim().toLowerCase())
      expect(lista, `${fn} sin PUBLIC`).toContain('public')
      expect(
        lista.some((r) => r === 'anon' || r === 'authenticated'),
        `${fn} no quita ningún rol de la API: PUBLIC solo no alcanza`
      ).toBe(true)
    }
  })
})

describe('schema.sql · corrige lo que sí está expuesto', () => {
  const fns = funcionesDelSchema()

  it('el extractor lee las funciones del schema', () => {
    expect(fns.get('validar_suma_puntaje_items')?.trigger).toBe(true)
    expect(fns.get('es_lider')?.definer).toBe(true)
  })

  it('toda función con search_path en el schema', () => {
    // La única que faltaba era validar_suma_puntaje_items (la alerta 0011).
    const sinFijar = [...fns.entries()].filter(([, v]) => !v.searchPath).map(([n]) => n)
    expect(sinFijar).toEqual([])
  })

  it('toda función de trigger deja de ser ejecutable por PUBLIC', () => {
    // Se escanea el ARCHIVO ENTERO y no sólo `permisos-funcion.sql`: desde que
    // cada bloque se revoca a sí mismo, una función de trigger puede vivir en
    // su propio bloque. Pasar acá buscando en un solo bloque daba por
    // expuesta a una función de trigger que sí está revocada, sólo que en su
    // propio bloque consolidado.
    //
    // Mirar un solo bloque además sería insuficiente por orden: si el revoke
    // estuviera en `permisos-funcion.sql` (línea 3545) correría ANTES de que
    // la función exista (más abajo) y tumbaría el archivo en el SQL Editor.
    const revocadas = new Set(
      [...schemaCompleto.matchAll(/revoke\s+execute\s+on\s+function\s+public\.(\w+)/gi)].map((m) => m[1])
    )
    const deTrigger = [...fns.entries()].filter(([, v]) => v.trigger).map(([n]) => n)
    expect(deTrigger.length).toBeGreaterThan(0)
    expect(deTrigger.filter((n) => !revocadas.has(n))).toEqual([])
  })

  it('mantiene el permiso de la única de trigger que NO es security definer', () => {
    // validar_suma_puntaje_items corre como el rol que escribe (el Líder). Si se
    // le quita el permiso, toda edición de un ítem falla con "permission denied".
    expect(fns.get('validar_suma_puntaje_items')?.definer).toBe(false)
    expect(remediation).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.validar_suma_puntaje_items\(\)\s+to\s+authenticated/i
    )
  })

  it('las funciones que exigen sesión no quedan abiertas para anon', () => {
    for (const fn of ['desbloquear_usuario', 'registrar_sync']) {
      expect(remediation).toMatch(new RegExp(`revoke\\s+execute\\s+on\\s+function\\s+public\\.${fn}\\([^)]*\\)\\s+from\\s+public`, 'i'))
      expect(remediation).toMatch(new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${fn}\\([^)]*\\)\\s+to\\s+authenticated`, 'i'))
    }
  })

  it('revoca de PUBLIC, no solo de anon: los permisos son aditivos', () => {
    // `revoke ... from anon` con el grant de PUBLIC intacto no quita nada: anon
    // seguiría pudiendo llamarla. Hay que quitar el grant heredado.
    const revokes = [...remediation.matchAll(/revoke\s+execute\s+on\s+function\s+public\.\w+\([^)]*\)\s+from\s+(\w+)/gi)]
    expect(revokes.length).toBeGreaterThan(0)
    expect(revokes.every((m) => m[1].toLowerCase() === 'public')).toBe(true)
  })

  /**
   * El advisor de Supabase solo marca funciones `security definer`. `upsert_respuestas`
   * es `security invoker`, así que no aparece en ninguna de las 21 alertas y a este
   * archivo —que recorre justamente las del advisor— se le escapaba: `anon` podía
   * ejecutarla con el `grant all on all functions` inicial de Supabase.
   *
   * Que sea invoker la hace poco grave (corre como quien llama, así que sin permiso
   * de tabla no escribe nada), pero el punto de estos tests es que la lista de
   * funciones a cerrar no se puede armar leyendo el advisor.
   */
  it('cierra también las funciones invoker que el advisor no marca', () => {
    const revocadas = new Set(
      [...remediation.matchAll(/revoke\s+execute\s+on\s+function\s+public\.(\w+)/gi)].map((m) => m[1])
    )
    // Ninguna función del schema que NO sea security definer debería quedarle
    // permiso a anon. Las hay de dos tipos: triggers y upsert_respuestas.
    const noDefiner = [...funcionesDelSchema().entries()]
      .filter(([, v]) => !v.definer)
      .map(([n]) => n)
    expect(noDefiner.length).toBeGreaterThan(0)
    expect(noDefiner.filter((n) => !revocadas.has(n)), 'quedan ejecutables por anon').toEqual([])
  })

  it('`upsert_respuestas` conserva `authenticated`, porque la app la llama por RPC', () => {
    // src/lib/offline/sync.ts:145 la llama al enviar la cola de respuestas, siempre
    // con sesión. Sin este grant, subir respuestas falla con "permission denied".
    expect(remitenteDeRespuestas).toContain("supabase.rpc('upsert_respuestas'")
    expect(remediation).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.upsert_respuestas\(jsonb\)\s+to\s+authenticated/i
    )
  })

  it('ninguna función que la app llame por RPC queda sin permiso', () => {
    // Cada rpc() del código tiene que conservar el grant. El error caro: que un
    // revoke se lleve por delante el permiso de una función que la app usa.
    //
    // Ojo con el rol: no es el mismo para todas. `intento_login` y
    // `email_por_usuario` se llaman en la pantalla de login, que corre SIN
    // sesión, así que su grant tiene que llegar a `anon`. Las dos de los
    // enlaces públicos también: la pantalla corre sin cuenta. Todas las demás
    // se llaman con la sesión ya puesta, y para esas el que sirve es
    // `authenticated`. Exigir `authenticated` para todas rompería el login.
    const sinSesion = new Set([
      'intento_login',
      'email_por_usuario',
      'ver_conciliacion_compartida',
      'ver_cargos_compartidos',
      // El QR que lleva el PDF de la inspección: la pantalla pública
      // `/compartir/inspeccion/:token` corre sin cuenta.
      'ver_inspeccion_compartida',
      // El menú público de cada sucursal: la pantalla `/menu/:sucursalId`
      // corre sin cuenta (el QR que escanea el cliente) — lee, cuenta su
      // propia apertura y ofrece el selector de sucursales.
      'ver_menu_publico',
      'registrar_visita_menu',
      'ver_sucursales_menu'
    ])
    const rpcs = new Set([...codigoApp.matchAll(/supabase\.rpc\(\s*'(\w+)'/g)].map((m) => m[1]))
    expect(rpcs.size).toBeGreaterThan(0)
    for (const fn of rpcs) {
      const rol = sinSesion.has(fn) ? 'anon' : 'authenticated'
      // Se busca en el ARCHIVO ENTERO y no en `permisos-funcion.sql`: esa
      // corre a mitad de archivo y las funciones de los bloques posteriores
      // (la de la landing pública, por ejemplo) no pueden recibir su grant
      // ahí, porque el grant a una función inexistente tumba la instalación.
      expect(
        schemaCompleto,
        `${fn}: la app la llama por RPC pero ningún archivo le da permiso a ${rol}`
      ).toMatch(new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${fn}\\([^)]*\\)\\s+to\\s+${rol}`, 'i'))
    }
  })
})

describe('schema.sql · los enlaces públicos', () => {
  /**
   * Son las únicas aperturas a `anon` que existen después del login, y son
   * deliberadas: hay pantallas públicas (`/compartir/:token`,
   * `/compartir/cargos/:token`, `/compartir/inspeccion/:token` y la landing
   * `/gran-cosecha.html`) para quien quiere ver algo sin tener cuenta. Estos
   * tests existen para que la próxima apertura tenga que venir con su motivo.
   */
  it('las únicas funciones abiertas a anon, además de las del login, son las pantallas públicas', () => {
    // Se mira el ARCHIVO ENTERO y no sólo `permisos-funcion.sql`: los grants
    // de los bloques que van después de ese (la landing de la Gran Cosecha,
    // el menú público) no pueden recibir su grant ahí, porque el grant a una
    // función inexistente tumba la instalación. El invariante es de todas
    // formas global: cada nombre de abajo tiene que venir con su motivo.
    const abiertas = [...new Set([...schemaCompleto.matchAll(
      /grant\s+execute\s+on\s+function\s+public\.(\w+)\([^)]*\)\s+to\s+([^;]*\banon\b[^;]*);/gi
    )].map((m) => m[1]))].sort()
    expect(abiertas).toEqual([
      'email_por_usuario',
      // GASTOTRACK: el LOGIN PROPIO del registro de gastos — sus usuarios
      // no tienen sesión de Supabase Auth, así que la pantalla corre como
      // anon y cada RPC valida su token opaco (`gastotrack.sql`). Ninguna
      // toca tabla sin token: sólo emiten/sirven el registro.
      'gastotrack_borrar_gasto',
      'gastotrack_catalogos',
      'gastotrack_dashboard',
      'gastotrack_guardar_gasto',
      'gastotrack_listar_gastos',
      'gastotrack_login',
      'gastotrack_quien',
      'gastotrack_salir',
      'intento_login',
      // El menú público de cada sucursal (QR de clientes, sin sesión):
      // lee su carta y cuenta la apertura, una vez por hora.
      'registrar_visita_menu',
      'ver_cargos_compartidos',
      'ver_conciliacion_compartida',
      'ver_contenido_gran_cosecha',
      // El QR del PDF de la inspección: detalle con sus fotos y videos.
      'ver_inspeccion_compartida',
      'ver_menu_publico',
      'ver_sucursales_menu'
    ])
  })

  it('la puerta es el token, y un token malo no devuelve nada', () => {
    const sql = sinComentarios(bloqueSql('compartir-evaluacion.sql'))
    expect(sql).toMatch(/create\s+or\s+replace\s+function\s+public\.ver_conciliacion_compartida\(p_token text\)/i)
    // SECURITY DEFINER es obligatorio (sin permiso de tabla no leería nada), y
    // con él viene la obligación de fijar el search_path.
    expect(sql).toMatch(/security\s+definer/i)
    expect(sql).toMatch(/set\s+search_path\s*=\s*public,\s*pg_temp/i)
    // Sin sesión no hay `auth.uid()` que preguntar: la única autorización es
    // que el token exista Y que el enlace esté activo.
    expect(sql).toMatch(/c\.activo\s+and\s+c\.token\s*=\s*p_token/)
    // Un token inválido tiene que ser indistinguible de "no existe", o se
    // pueden enumerar enlaces probando tokens y comparando respuestas.
    expect(sql).toContain("'evaluacion', (")
    expect(sql).toMatch(/'respuestas',\s*\(select coalesce\(jsonb_agg/)
  })

  it('el enlace no abre más que la conciliación', () => {
    const sql = sinComentarios(bloqueSql('compartir-evaluacion.sql'))
    // Nada de esto puede salir por un enlace público: son las tablas que
    // exponen evidencia física, personas o el resto de la evaluación.
    for (const tabla of ['fotos', 'incidencias', 'profiles', 'asignaciones', 'instancias_grupo']) {
      expect(sql, `la función no debe leer ${tabla}`).not.toMatch(new RegExp(`from\\s+public\\.${tabla}\\b`, 'i'))
    }
    // Los ítems se filtran por tipo: sólo conciliación.
    expect(sql).toMatch(/i\.tipo\s*=\s*'CONCILIACION'/)
  })

  it('la tabla nace cerrada para anon y con RLS', () => {
    const sql = sinComentarios(bloqueSql('compartir-evaluacion.sql'))
    expect(sql).toMatch(/alter\s+table\s+public\.evaluaciones_compartidas\s+enable\s+row\s+level\s+security/i)
    // Ninguna política es para anon: quien no tiene sesión ni siquiera llega a
    // evaluar políticas porque `cerrar-permisos-anon.sql` le quitó el permiso
    // de tabla, y la RLS es la segunda capa.
    const politicas = [...sql.matchAll(/create\s+policy\s+(\w+)[\s\S]*?\bto\s+(\w+)/gi)].map((m) => `${m[1]}:${m[2]}`)
    expect(politicas.length).toBeGreaterThan(0)
    expect(politicas.every((p) => p.endsWith(':authenticated'))).toBe(true)
    // Y crear o apagar enlaces es cosa de Líder, igual que todo el catálogo.
    expect(sql).toMatch(/using\s*\(\s*public\.es_lider\(\)\s*\)\s*with\s+check\s*\(\s*public\.es_lider\(\)\s*\)/i)
  })

  it('la evaluación sale sólo con columnas que la tabla real tiene', () => {
    const sql = sinComentarios(bloqueSql('compartir-evaluacion.sql'))
    const cuerpo = sql.match(/ev as \(([\s\S]*?)\),\s*resp as/)?.[1] ?? ''
    expect(cuerpo.length).toBeGreaterThan(0)
    // `schema.sql` declara `evaluaciones.created_at`, pero hay bases creadas
    // antes de que existiera ese campo y `create table if not exists` no lo
    // agregó después: nombrarlo hacía fallar la función entera con 42703.
    // `aperturada_por` se cayó en la misma limpieza y de paso cumple la
    // promesa del enlace: no muestra quién evaluó.
    expect(cuerpo).not.toMatch(/created_at/)
    expect(cuerpo).not.toMatch(/aperturada_por/)
    // Estas sí están: `indicadores.ts` las escribe o filtra por nombre.
    for (const col of ['estado', 'puntuacion', 'comentario_general', 'cerrada_en', 'fecha']) {
      expect(cuerpo, col).toContain(col)
    }
  })

  it('el enlace se apaga sin borrar la evaluación', () => {
    const sql = sinComentarios(bloqueSql('compartir-evaluacion.sql'))
    // `activo` es lo que hace reversible el enlace: apagarlo no depende de
    // borrar la fila, y borrar la fila no depende de borrar la evaluación.
    expect(sql).toMatch(/activo\s+boolean\s+not\s+null\s+default\s+true/)
    // La PK es la evaluación: compartir dos veces REEMPLAZA el enlace en vez
    // de acumular links viejos que nadie puede revocar.
    expect(sql).toMatch(/evaluacion_id\s+uuid\s+primary\s+key/)
  })
})

describe('schema.sql · corre limpio', () => {
  it('va en una transacción y es idempotente', () => {
    // El SQL Editor corre cada archivo en una transacción; sin `begin`, un fallo a
    // la mitad deja los permisos a medio camino.
    expect(remediation).toMatch(/^\s*begin\s*;/m)
    expect(remediation).toMatch(/commit\s*;/)
    // `alter function ... set` y `revoke` son idempotentes: se puede repetir.
    expect(remediation).not.toMatch(/\bdrop\s+(function|trigger)\b/i)
  })

  it('cada revoke apunta a una función que existe en el schema', () => {
    const firmas = [...remediation.matchAll(/revoke\s+execute\s+on\s+function\s+public\.(\w+)\(/gi)].map((m) => m[1])
    expect(firmas.length).toBeGreaterThan(0)
    // El revoke vive en el bloque `permisos-funcion.sql` y la función en otro:
    // si se separan demasiado, uno de los dos apunta al vacío.
    for (const f of firmas) expect(existeEnSchema(f), `no existe ${f}`).toBe(true)
    // Y la función tiene que estar DEFINIDA antes del revoke: el archivo se
    // aplica de arriba abajo y un revoke a una función que todavía no existe
    // deja el archivo a medio camino.
    for (const f of firmas) {
      const def = schemaCompleto.search(new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${f}\\s*\\(`))
      const revs = [...schemaCompleto.matchAll(new RegExp(`revoke\\s+execute\\s+on\\s+function\\s+public\\.${f}\\s*\\(`, 'gi'))].map((m) => m.index)
      expect(revs.length, `${f}: sin revoke`).toBeGreaterThan(0)
      for (const rev of revs) {
        expect(def, `${f}: hay un revoke antes de la definición`).toBeGreaterThan(-1)
        expect(def, `${f}: el revoke va antes de la definición`).toBeLessThan(rev)
      }
    }
  })
})

describe('schema.sql · borrar fotos desde el detalle (sólo Líder)', () => {
  /**
   * El Líder pide poder borrar fotos de una evaluación, pero SÓLO desde la
   * vista de detalle. El botón es UX: el corte real son estas dos políticas
   * —una por cada lado donde vive la foto (la tabla y el bucket)—.
   */
  const sql = fuente('../../supabase/schema.sql')

  it('fotos_delete: sólo el Líder y sólo una evaluación que puede ver', () => {
    expect(sql).toContain('create policy fotos_delete on public.fotos for delete using (')
    expect(sql).toContain('public.es_lider()')
    expect(sql).toContain('public.puede_ver_evaluacion(e)')
    // Las DOS secciones del archivo (definición y reponer políticas).
    expect(sql.match(/create policy fotos_delete on public\.fotos for delete/g)?.length).toBe(2)
    // Y está en la consulta de verificación que revisa la base.
    expect(sql).toContain("('fotos_delete', 'public.fotos')")
  })

  it('evidencias_delete: borra el ARCHIVO sólo en ev/<evaluacion>/... y sólo el Líder', () => {
    expect(sql).toContain('create policy "evidencias_delete" on storage.objects for delete')
    expect(sql).toContain("name like 'ev/%'")
    expect(sql).toContain('public.es_lider()')
    expect(sql).toContain('public.puede_ver_evaluacion(e)')
    // Las DOS secciones del archivo.
    expect(sql.match(/create policy "evidencias_delete"/g)?.length).toBe(2)
    expect(sql).toContain("('evidencias_delete', 'storage.objects')")
  })

  it('el Evaluador no tiene delete: sólo SELECT e INSERT en fotos', () => {
    // Si algún día se abre el delete al Evaluador, este test obliga a pensarlo
    // en vez de que pase solo.
    const deletes = sql.match(/create policy fotos_delete[\s\S]*?\);/g) ?? []
    expect(deletes.length).toBe(2)
    for (const d of deletes) expect(d).not.toContain('es_evaluador')
  })
})

describe('schema.sql · marcar fotos que ya estan en el bucket', () => {
  const sql = fuente('../../supabase/schema.sql')

  it('evidencias_update re-graba ev/<evaluacion>/... solo para quien ve la evaluacion', () => {
    expect(sql).toContain('create policy "evidencias_update" on storage.objects for update')
    expect(sql).toContain("name like 'ev/%'")
    expect(sql).toContain('public.puede_ver_evaluacion(e)')
    // Las dos secciones del archivo (definicion y reponer) la traen.
    expect(sql.match(/create policy "evidencias_update"/g)?.length).toBe(2)
    // Y esta en la consulta de verificacion que revisa la base.
    expect(sql).toContain("('evidencias_update', 'storage.objects')")
  })

  it('los contadores de politicas del diagnostico dicen la verdad', () => {
    // Los dos numeros son el resumen del archivo entero: si alguien agrega una
    // politica y no los actualiza, dejan de contar nada.
    const declaradas = Number(sql.match(/-- storage\.objects \((\d+) políticas/)?.[1])
    const enElArchivo = (sql.match(/create policy[^\n]* on storage\.objects/gi) || []).length
    expect(enElArchivo).toBeGreaterThan(0)
    expect(declaradas).toBe(enElArchivo)

    const esperadas = Number(sql.match(/estan las (\d+)/)?.[1])
    const iLista = sql.indexOf('with esperadas (politica, tabla) as (')
    // La lista termina en la línea que cierra el `values`. Buscar el primer
    // "select" la cortaba a la mitad, porque `evaluaciones_select` tiene la
    // palabra adentro: contaba 2 filas de las 64.
    const iCierre = sql.indexOf('\n)', iLista)
    const filasDeLaLista = (sql.slice(iLista, iCierre).match(/^\s*\('/gm) || []).length
    expect(filasDeLaLista).toBeGreaterThan(0)
    expect(esperadas).toBe(filasDeLaLista)
  })

  it('el Lider puede reescribir la foto de una incidencia ajena, no solo verla', () => {
    /* El visor de incidencias del detalle es del Lider y una marca se sube con
       upsert: sin UPDATE para el Lider, «Dibujar sobre la foto» sobre una
       incidencia de otro evaluador termina en un 403. */
    const updates = sql.match(/create policy storage_incidencias_update[\s\S]*?\);/g) ?? []
    expect(updates.length).toBeGreaterThanOrEqual(2)
    for (const update of updates) {
      expect(update).toContain('public.es_lider()')
      expect(update).toContain('i.evaluador_id = auth.uid()')
    }
  })
})

describe('schema.sql · aperturar evaluaciones, hoy también el EVALUADOR', () => {
  /**
   * El permiso real es RLS: el botón de la pantalla (`puedeAperturar` en
   * `Historial.tsx`) sólo decide si se pinta. Acá queda el corte de la base,
   * que es lo que hay que aplicar en el SQL Editor.
   */
  it('el INSERT de `evaluaciones` lo hacen el Líder y el Evaluador', () => {
    // Las DOS secciones del archivo entero (definición y reponer políticas):
    // `schema` sólo trae la raíz, así que el cruce es contra el archivo completo.
    const insert =
      schemaCompleto.match(/create policy evaluaciones_insert on public\.evaluaciones for insert with check \([\s\S]*?\);/g) ?? []
    expect(insert.length).toBe(2)
    for (const p of insert) expect(p).toContain('public.es_lider() or public.es_evaluador()')
    // Nada más se abre: abrir, reabrir, cerrar y borrar siguen siendo del Líder.
    expect(schema).toContain('create policy evaluaciones_update on public.evaluaciones for update using (public.es_lider())')
    expect(schema).toContain('create policy evaluaciones_delete on public.evaluaciones for delete using (public.es_lider())')
  })

  it('`es_evaluador()` existe y se cierra de `anon` como los demás ayudantes', () => {
    expect(schema).toMatch(/create or replace function public\.es_evaluador\(\)\s*\nreturns boolean/)
    // Revocarle EXECUTE a un ayudante de política rompería la app entera, así
    // que va con su grant a `authenticated` en el mismo bloque (los dos pares
    // viven en `cerrar-permisos-anon.sql` y `reactivar-politicas.sql`).
    expect(schemaCompleto).toMatch(/revoke execute on function public\.es_evaluador\(\) from public, anon/)
    expect(schemaCompleto).toMatch(/grant\s+execute on function public\.es_evaluador\(\) to authenticated/)
    // Y entra en la lista del diagnóstico: sin esto el reporte lo marcaría
    // como «trigger -> sin uso por RPC».
    expect(schemaCompleto).toContain("'es_lider','es_evaluador'")
  })
})

describe('schema.sql · borrar respuestas propias, sólo en evaluación abierta', () => {
  /**
   * Es la política que hace posible «deshacer precarga» desde la pantalla de
   * evaluación: lo precargado se sube apenas se abre, así que limpiarlo
   * exige poder borrar filas de `respuestas` —que antes sólo tenía select,
   * insert y update.
   */
  it('la política de delete existe y exige ser el autor y que esté ACTIVA', () => {
    expect(schema).toMatch(
      /create policy respuestas_delete on public\.respuestas for delete using \(\s*respondido_por = auth\.uid\(\)/
    )
    // Sólo lo propio…
    expect(schema).toMatch(/create policy respuestas_delete[\s\S]{0,200}respondido_por = auth\.uid\(\)/)
    // …y sólo mientras la evaluación se está haciendo: borrar de una cerrada
    // sería reescribir el historial.
    expect(schema).toMatch(/create policy respuestas_delete[\s\S]{0,300}e\.estado = 'ACTIVA'/)
    // Y entra en la lista del diagnóstico —en el archivo entero—, que cuenta
    // las políticas del repo y la usa para decir cuáles faltan.
    expect(schemaCompleto).toContain("('respuestas_delete', 'public.respuestas')")
  })
})