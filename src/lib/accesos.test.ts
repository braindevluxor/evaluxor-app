import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { accesoDe, vistaDeRuta, VISTAS_MENU } from './data/accesos'
import { puedeConfigurar } from './roles'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const datos = fuente('./data/accesos.ts')
const consola = fuente('../components/layouts/ConsoleLayout.tsx')
const contexto = fuente('../context/AuthContext.tsx')
const usuarios = fuente('../pages/config/Usuarios.tsx')

/**
 * ACCESOS POR VISTA DEL MENÚ LATERAL
 *
 * La regla es UNA sola y se repite en tres lugares (menú, ruta y RLS): sin
 * excepción manda el rol, con excepción manda la decisión del Líder. Estos
 * tests son la red que evita que los tres lugares se desincronicen —si el
 * menú filtrara con otra clave que la ruta, el enlace existiría pero la
 * pantalla se cerraría.
 */
describe('accesos · la regla', () => {
  it('la sección de una ruta es su prefijo, y lo que no es de ninguna no se toca', () => {
    expect(vistaDeRuta('/dashboard')).toBe('resultados')
    expect(vistaDeRuta('/dashboard/historial')).toBe('resultados')
    expect(vistaDeRuta('/acuerdos/planos')).toBe('acuerdos')
    expect(vistaDeRuta('/config/bonos/tabulador')).toBe('compensacion')
    // El Módulos del evaluador está en la sección «Consulta» pero es de
    // Gestión: es el mismo candado de la ruta y de la base.
    expect(vistaDeRuta('/config/usuarios')).toBe('gestion')
    expect(vistaDeRuta('/config/modulos')).toBe('gestion')
    // …salvo los Ítems, que son la ÚNICA parte de Gestión que se habilita
    // por separado (y que además abre la tabla): su propia clave.
    expect(vistaDeRuta('/config/items')).toBe('config_items')
    expect(vistaDeRuta('/config/items?modulo=x')).toBe('config_items')
    expect(vistaDeRuta('/menu-editor')).toBe('menu_sucursal')
    expect(vistaDeRuta('/helpdesk')).toBe('soporte')
    expect(vistaDeRuta('/gran-cosecha/proyectos')).toBe('gran_cosecha')
    // Lo que no pertenece a ninguna sección vetable siempre se puede abrir.
    expect(vistaDeRuta('/perfil')).toBe('')
    expect(vistaDeRuta('')).toBe('')
  })

  it('sin excepción manda el default; con excepción, la excepción', () => {
    expect(accesoDe({}, 'acuerdos', true)).toBe(true)
    expect(accesoDe({}, 'acuerdos', false)).toBe(false)
    // Vetada por el Líder aunque el rol la dé…
    expect(accesoDe({ acuerdos: false }, 'acuerdos', true)).toBe(false)
    // …y habilitada aunque el rol no la dé.
    expect(accesoDe({ acuerdos: true }, 'acuerdos', false)).toBe(true)
    // Ruta sin sección: ni siquiera mira el mapa.
    expect(accesoDe({ acuerdos: false }, '', true)).toBe(true)
  })

  it('la capa de datos escribe la MISMA tabla que protege la RLS', () => {
    expect(datos).toContain(".from('usuario_vista')")
    // La fila se REEMPLAZA (no se acumulan) y se puede BORRAR: `null` vuelve
    // al default del rol, que es la tercera opción del editor.
    expect(datos).toContain("onConflict: 'usuario_id,vista'")
    expect(datos).toContain('if (permitido === null)')
    // Y las dos funciones que consumen el menú, la ruta y el contexto.
    expect(datos).toContain('export function accesoDe')
    expect(datos).toContain('export function vistaDeRuta')
  })

  it('las claves del menú son exactamente las diez que nombra la base', () => {
    expect(VISTAS_MENU.map((v) => v.clave)).toEqual([
      'resultados',
      'cierres',
      'gran_cosecha',
      'soporte',
      'acuerdos',
      'gestion',
      'config_items',
      'compensacion',
      'menu_sucursal',
      'legales'
    ])
    // El SQL tiene el mismo listado en el check de la columna: si aparece
    // una clave acá y no en la base, el guardado falla recién al tocarlo.
    const sql = fuente('../../supabase/schema.sql')
    for (const clave of VISTAS_MENU.map((v) => v.clave)) {
      expect(sql, clave).toContain(`'${clave}'`)
    }
    // Y con nombre y detalle, para que el Líder sepa qué está tocando.
    for (const v of VISTAS_MENU) expect(v.nombre && v.detalle).toBeTruthy()
  })
})

describe('accesos · dónde se aplica', () => {
  it('el menú lateral filtra con la MISMA regla que la ruta', () => {
    expect(consola).toContain("import { accesoDe, vistaDeRuta } from '../../lib/data/accesos'")
    expect(consola).toContain('!accesoDe(accesos, vistaDeRuta(ruta), true)')
    expect(consola).toContain('items: s.items.filter((i) => !estaVetado(i.to))')
    // Una sección sin enlaces no deja un título huérfano en la barra.
    expect(consola).toContain('.filter((s) => s.items.length > 0)')
  })

  it('«Sí» SUMA el enlace, no sólo «No» lo quita', () => {
    // El editor de accesos promete que lo que se cambia acá MANDA EN EL
    // MENÚ. Hasta ahora la excepción sólo podía VETAR: `seccionesDe`
    // filtraba por rol ANTES (un Desarrollador queda sólo con Métricas
    // Dev, un Juez sólo con Gran Cosecha) y un «Sí» sobre una sección que
    // el rol no daba quedaba sin pintar — aunque la ruta (`RequireRol`) y
    // la RLS (`puede_ver_vista`) sí lo respetaran, así que el enlace se
    // abría sólo por URL.
    expect(consola).toContain('if (accesos[vistaDeRuta(i.to)] !== true) continue')
    // El catálogo es `enlaces` MÁS las ramas del Líder: así también
    // cuelga lo que sólo pinta `config` —`gestion`, `compensacion` y
    // `menu_sucursal`, que es la que se le habilitó a dev1— sin escribir
    // los ítems dos veces (los tests cuentan cada `to:`).
    expect(consola).toContain('[...enlaces, ...ramasGestion]')
    expect(consola).toContain('const ramasGestion: SeccionMenu[] = [')
    // Y va agrupado por SECCION: si el rol ya tiene «Resultados» y le
    // habilitan «Cierre de KPI», no puede salir dos veces el título.
    expect(consola).toContain('const grupo = secciones.find((x) => x.seccion === s.seccion)')
    expect(consola).toContain('secciones.push({ ...s, items: [i] })')
    // Ningún enlace se pinta DOS veces en NINGUNA sección («Módulos»
    // vive en «Consulta» y en «Gestión»: habilitar `gestion` no lo
    // puede duplicar).
    expect(
      consola
    ).toContain('if (secciones.some((x) => x.items.some((y) => y.to === i.to))) continue')
  })

  it('el caso dev1: un Desarrollador con «Sí» en menu_sucursal ve el enlace', () => {
    // `config` sólo se arma para el LÍDER (`puedeConfigurar`), así que
    // para un Desarrollador queda VACÍO: si el catálogo del pase no
    // incluyera las ramas del Líder, el «Sí» no tendría dónde colgar el
    // ítem —que era exactamente lo que le pasaba a dev1.
    expect(puedeConfigurar('DEVELOPER')).toBe(false)
    expect(vistaDeRuta('/menu-editor')).toBe('menu_sucursal')
    expect(consola).toContain('[...enlaces, ...ramasGestion]')
    expect(consola).toContain('const ramasGestion: SeccionMenu[] = [')
    expect(consola).toContain("to: '/menu-editor'")

    // Las TRES capas se responden igual con la excepción puesta: el menú
    // (arriba), la ruta (`RequireRol` acepta `excepcion === true`) y la
    // RLS —`es_encargado_menu` envuelve `puede_ver_vista('menu_sucursal')`.
    const guards = fuente('../components/guards.tsx')
    expect(guards).toContain('excepcion === true || (excepcion === undefined && porRol)')
    const sql = fuente('../../supabase/schema.sql')
    expect(sql).toContain("select public.puede_ver_vista('menu_sucursal', public.es_lider() or exists (")
  })

  it('la ruta se cierra en el layout, que es por donde pasan TODAS', () => {
    expect(consola).toContain('const vistaVetada = accesos[vistaDeRuta(pathname)] === false')
    expect(consola).toContain('<Navigate to={accesos[vistaDeRuta(casa)] === false ? \'/perfil\' : casa} replace />')
    expect(consola).toContain("avisar('No tenés acceso a esa sección.', 'error')")
    // Si la casa también estuviera vetada se iría a Configuración, que no es
    // de ninguna sección: sin eso, bucle de redirecciones.
    expect(consola).toContain("homePorRol(profile?.rol ?? 'SIN_ROL')")
  })

  it('la guarda de rol mira la MISMA excepción, para que no discorden', () => {
    // `RequireRol` es la otra puerta de las rutas (la de los `roles` de
    // App.tsx): si mirara sólo el rol, un enlace habilitado por el Líder
    // rebotaría en la ruta — o al revés, una sección vetada seguiría
    // abierta para el rol que la tiene.
    const guards = fuente('../components/guards.tsx')
    expect(guards).toContain("import { vistaDeRuta } from '../lib/data/accesos'")
    expect(guards).toContain('const excepcion = accesos[vistaDeRuta(location.pathname)]')
    expect(guards).toContain('excepcion === true || (excepcion === undefined && porRol)')
    // Sin excepción, la regla de siempre: el rol.
    expect(guards).toContain('tieneRol(profile, roles)')
  })

  it('«Ítems de los módulos» es la única que además abre la tabla', () => {
    const sql = fuente('../../supabase/schema.sql')
    // La quinta cerradura: envuelve la MISMA regla que las otras cuatro.
    expect(sql).toContain('create or replace function public.puede_editar_items()')
    expect(sql).toContain("select public.puede_ver_vista('config_items', public.es_lider());")
    // MENÚ: quien no es Líder necesita un enlace para llegar — la ruta ya lo
    // deja y el RLS también, pero sin esto no se le mostraba nada.
    expect(consola).toContain("accesos['config_items'] === true")
    expect(consola).toContain("to: '/config/items'")
    // RUTA: la MISMA clave, viniendo de `vistaDeRuta` (la guarda no cambió).
    expect(datos).toContain("if (ruta.startsWith('/config/items')) return 'config_items'")
    // RLS: la ÚLTIMA declaración de `items_lider` en el archivo es la que
    // manda, y es la que usa la cerradura nueva — si alguien la cambiara
    // volviendo a `es_lider()`, esto se cae.
    const ultimo = sql.lastIndexOf('create policy items_lider on public.items')
    expect(ultimo).toBeGreaterThan(0)
    expect(sql.slice(ultimo, sql.indexOf(';', ultimo))).toContain('puede_editar_items()')
    // Y la foto referencial, que si no quedaría sólo para el Líder.
    const foto = sql.lastIndexOf('create policy modulos_fotos_lider on storage.objects')
    expect(sql.slice(foto, sql.indexOf(';', foto))).toContain('puede_editar_items()')
  })

  it('el contexto carga las excepciones SIN bloquear el perfil', () => {
    expect(contexto).toContain('import { listarAccesos, type AccesosVista }')
    // Sin esperarlas: si tardan o la tabla no existe, manda el rol.
    expect(contexto).toContain('void cargarAccesos(userId)')
    expect(contexto).toContain('setAccesos(await listarAccesos(userId))')
    // Sin excepciones cargadas = default, no un veto accidental.
    expect(contexto).toContain('setAccesos({})')
  })

  it('el Líder las define desde Usuarios, con la tercera opción «Rol»', () => {
    expect(usuarios).toContain('listarAccesos')
    expect(usuarios).toContain('guardarAcceso')
    expect(usuarios).toContain('VISTAS_MENU.map')
    // `null` borra la fila: es volver al rol, no un "no" disfrazado.
    expect(usuarios).toContain('valor === null ?')
    expect(usuarios).toContain("avisar(e instanceof Error ? e.message : 'No se pudo guardar el acceso.'")
    // Y nadie se las cambia a sí mismo: la RLS lo dice desde la base.
    const sql = fuente('../../supabase/schema.sql')
    expect(sql).toContain(
      'create policy usuario_vista_gestion on public.usuario_vista'
    )
  })
})
