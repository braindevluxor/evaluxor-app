import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  ETIQUETAS_ROL,
  ROLES_EDITABLES,
  cobraAcuerdos,
  esEquipoAcuerdos,
  esEquipoDev,
  gestionaAcuerdos,
  gestionaMetricasDev,
  homePorRol,
} from './roles'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

/**
 * MÉTRICAS DEV: el rol DEVELOPER (reemplazó a GERENTE_TI y TECNICO_TI,
 * que se eliminaron de rol, etiquetas y RLS).
 *
 * Un rol se corta en tres lugares que tienen que decir lo mismo —la casa a
 * la que vuelve, quién atiende y quién administra—, más la pantalla y el
 * menú que lo usan. Si alguno se queda corto, el usuario cae en una ruta
 * que lo rebota o en un botón que RLS rechaza.
 */
describe('roles · el equipo Dev (Métricas Dev)', () => {
  it('casa en Métricas Dev, y cualquier ruta fuera le vuelve a casa', () => {
    expect(homePorRol('DEVELOPER')).toBe('/helpdesk')
    // Los demás no se mueven: el corte de cada rol sigue donde estaba.
    expect(homePorRol('JUEZ')).toBe('/gran-cosecha/proyectos')
    expect(homePorRol('EVALUADOR')).toBe('/evaluar')
    expect(homePorRol('SIN_ROL')).toBe('/pendiente')
    // Los roles viejos de TI ya no existen: no hay etiqueta ni casa.
    expect(ROLES_EDITABLES).not.toContain('GERENTE_TI')
    expect(ROLES_EDITABLES).not.toContain('TECNICO_TI')
    expect(ETIQUETAS_ROL.DEVELOPER).toBeTruthy()
    expect(ROLES_EDITABLES).toContain('DEVELOPER')
  })

  it('la vista Dev es del Líder y el DEVELOPER; nadie más administra', () => {
    for (const rol of ['LIDER', 'DEVELOPER'] as const) {
      expect(esEquipoDev(rol)).toBe(true)
      expect(gestionaMetricasDev(rol)).toBe(true)
    }
    for (const rol of ['SIN_ROL', 'EVALUADOR', 'GERENTE_S', 'GERENTE_C', 'GERENTE_TH', 'JUEZ', 'COOR_ACU', 'AUD_EX'] as const) {
      expect(esEquipoDev(rol)).toBe(false)
      expect(gestionaMetricasDev(rol)).toBe(false)
    }
    // Configuración sigue siendo del Líder: el corte no se corrió.
    expect(fuente('./roles.ts')).toContain("return rol === 'LIDER'")
  })

  it('Acuerdos Comerciales tiene sus TRES roles, con casa en el módulo', () => {
    expect(homePorRol('COOR_ACU')).toBe('/acuerdos')
    expect(homePorRol('AUD_EX')).toBe('/acuerdos')
    expect(ETIQUETAS_ROL.COOR_ACU).toBeTruthy()
    expect(ETIQUETAS_ROL.AUD_EX).toBeTruthy()
    expect(ROLES_EDITABLES).toContain('COOR_ACU')
    expect(ROLES_EDITABLES).toContain('AUD_EX')

    // Los tres entran al módulo; el Líder sólo ve, el Coordinador gestiona
    // y el Auditor cobra — la misma terna que `puede_ver_acuerdos()` en RLS.
    for (const rol of ['LIDER', 'COOR_ACU', 'AUD_EX'] as const) {
      expect(esEquipoAcuerdos(rol)).toBe(true)
    }
    for (const rol of ['EVALUADOR', 'GERENTE_S', 'DEVELOPER'] as const) {
      expect(esEquipoAcuerdos(rol)).toBe(false)
    }
    expect(gestionaAcuerdos('COOR_ACU')).toBe(true)
    expect(gestionaAcuerdos('LIDER')).toBe(false)
    expect(gestionaAcuerdos('AUD_EX')).toBe(false)
    expect(cobraAcuerdos('AUD_EX')).toBe(true)
    expect(cobraAcuerdos('COOR_ACU')).toBe(false)
    expect(cobraAcuerdos('LIDER')).toBe(false)
  })

  it('el menú sólo ofrece Métricas Dev al Líder y al DEVELOPER, y la pantalla usa los mismos cortes', () => {
    const consola = fuente('../components/layouts/ConsoleLayout.tsx')
    // El ítem lleva `roles` — las sucursales ya no ven el módulo— y el
    // DEVELOPER, como el viejo equipo de TI, sólo tiene esa sección.
    expect(consola).toContain("roles: ['LIDER', 'DEVELOPER']")
    expect(consola).toContain(
      "if (rol === 'DEVELOPER') return visibles.filter((s) => s.seccion === 'Métricas Dev')"
    )
    // Las TRES vistas son el submenú «Métricas Dev» (mismo patrón que
    // Acuerdos Comerciales): una ruta por vista.
    expect(consola).toContain("submenu: { label: 'Métricas Dev'")
    expect(consola).toContain("to: '/helpdesk/proyectos'")
    expect(consola).toContain("to: '/helpdesk/casos'")
    // El JUEZ ya NO la ve: su filtro sólo conserva Gran Cosecha.
    expect(consola).toContain("if (rol === 'JUEZ') return visibles.filter((s) => s.seccion === 'Gran Cosecha')")

    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')
    // La vista sale de `esEquipoDev` y la administración de `gestionaMetricasDev`:
    // misma regla que en RLS y en este archivo. La ruta pide lo mismo.
    expect(ayuda).toContain('esEquipoDev(rol)')
    expect(ayuda).toContain('gestionaMetricasDev(rol)')
    // Las TRES categorías del tablero (las viejas quedan sólo en la base,
    // para el histórico de los casos ya creados).
    expect(ayuda).toContain("'Credenciales y permisos'")
    expect(ayuda).toContain("'Reportes y descargas'")
    expect(ayuda).toContain("'Mejoras y funciones'")
    const sqlDebe = fuente('../../supabase/schema.sql')
    expect(sqlDebe).toContain(
      "'Credenciales y permisos', 'Reportes y descargas', 'Mejoras y funciones'"
    )
    const app = fuente('../App.tsx')
    expect(app).toContain("roles={['LIDER', 'DEVELOPER']}")
    expect(app).toContain('path="/helpdesk/proyectos"')
  })

  it('los casos NO tienen sucursales: ni alta, ni filtro, ni gráfico', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')
    const datos = fuente('../lib/data/helpdesk.ts')

    // Ni la RPC de sucursales ni la sucursal del perfil se usan…
    expect(ayuda).not.toContain('sucursalesPublicas')
    expect(ayuda).not.toContain('sucursalPropia')
    expect(ayuda).not.toContain('FiltroSucursales')
    expect(ayuda).not.toContain('newSucursales')
    expect(datos).not.toContain('sucursalesNombres')
    // …y el gráfico «Incidencias por Sucursal» no existe más: en su
    // lugar vive el de CURVAS por subcategoría y la categoría al lado.
    expect(ayuda).not.toContain('branchDistribution')
    expect(ayuda).not.toContain('Incidencias por Sucursal')
    expect(ayuda).toContain('lg:col-span-5 bg-white rounded-2xl')
    // La tabla y el detalle tampoco pintan sucursales.
    expect(ayuda).not.toContain('ticket.branch')
    expect(ayuda).not.toContain('selectedTicket.sucursalesNombres')
  })

  it('la lista de asignación sale de los usuarios DEVELOPER y repartir es del equipo Dev', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')

    // Candidatos = los USUARIOS con rol DEVELOPER (no la nómina ni la
    // tabla de guardia)…
    expect(ayuda).toContain('listarCandidatosHelpdesk')
    expect(ayuda).toContain('const [candidatos, setCandidatos]')
    const datos = fuente('../lib/data/helpdesk.ts')
    expect(datos).toContain(".from('profiles')")
    expect(datos).toContain(".eq('rol', 'DEVELOPER')")
    // Los casos se pueden ELIMINAR (dos toques, desde el detalle): la capa
    // de datos lo expone y la pantalla lo usa.
    expect(datos).toContain('export async function borrarTicketHelpdesk')
    expect(ayuda).toContain('borrarTicketHelpdesk(codigo)')
    // SUBCATEGORÍAS: el catálogo vive en la capa de datos y la pantalla
    // lo lista en el alta — y permite CREAR una nueva sobre la marcha.
    expect(datos).toContain('export async function listarSubcategorias')
    expect(datos).toContain('export async function agregarSubcategoria')
    expect(ayuda).toContain('listarSubcategorias()')
    expect(ayuda).toContain('agregarSubcategoria(newCategory, textoNueva)')
    // COMENTARIOS (antes «chat») y ESTADO aparte: la caja publica
    // comentarios y el estado se cambia en su propio selector.
    expect(ayuda).toContain('handlePublicarComentario')
    expect(ayuda).toContain('Comentarios del caso')
    expect(ayuda).toContain('handleStatusChange(selectedTicket.id')
    // EQUIPO DEL CASO: los DOS Devs en la lista y el responsable de ellos
    // — se elige sólo cuando atienden los dos.
    expect(datos).toContain('devsAsignados?: string[]')
    expect(ayuda).toContain('handleEquipoDelCaso')
    expect(ayuda).toContain('Devs en el caso')
    expect(ayuda).toContain('Responsable del caso')
    // …y la identidad con la que se guarda es el USUARIO (no hay DNI).
    expect(datos).toContain('usuarioId: p.id')
    const sqlDebe = fuente('../../supabase/schema.sql')
    expect(sqlDebe).toContain('tecnico_usuario')
    // Repartir es del equipo Dev: en la pantalla (los tres selectores y
    // la función)…
    expect(ayuda).toContain('if (!puedeAdministrarTecnicos) return;')
    expect(ayuda).toContain('{puedeAdministrarTecnicos && (')
    expect(ayuda).toContain('{puedeAdministrarTecnicos ? (')

    // …y en la BASE, con el disparador del bloque helpdesk.sql: RLS no puede
    // mirar columnas, así que el corte vive en el trigger.
    expect(sqlDebe).toContain('helpdesk_solo_gerente_asigna')
    expect(sqlDebe).toContain('Sólo el equipo Dev (o el Líder) asigna casos.')
    // Las cerraduras de la base: las DOS funciones nuevas y las viejas
    // caen DESPUÉS de rehacer las políticas.
    expect(sqlDebe).toContain('public.es_equipo_dev()')
    expect(sqlDebe).toContain('public.es_gerente_dev()')
    expect(sqlDebe).toContain('drop function if exists public.es_equipo_ti();')
  })

  it('los proyectos NO tienen responsable: ni en la pantalla ni en la capa de datos', () => {
    const pantalla = fuente('../pages/helpdesk/Proyectos.tsx')
    const datos = fuente('../lib/data/devproyectos.ts')
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')

    expect(pantalla).not.toContain('responsable')
    expect(pantalla).not.toContain('Responsable')
    expect(datos).not.toContain('responsable')
    // …y la pestaña Proyectos ya no pide la lista de candidatos a nadie.
    expect(ayuda).not.toContain('responsablesDev')
    expect(ayuda).not.toContain('responsables={')
    expect(ayuda).not.toContain('setResponsables')
  })

  it('el Dashboard tiene rango de fechas y gráfico de CURVAS por subcategoría', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')
    const datos = fuente('../lib/data/helpdesk.ts')

    // El filtro «desde / hasta» vive en la BARRA de navegación
    // (PortalCabecera) y sólo en la vista del Dashboard: los dos inputs
    // y el rango que alimenta TODO el tablero (KPIs, categorías, carga,
    // urgencias y curvas).
    expect(ayuda).toContain('const [filtroDesde, setFiltroDesde]')
    expect(ayuda).toContain('const [filtroHasta, setFiltroHasta]')
    expect(ayuda).toContain('enRango(t.creadoIso, filtroDesde, filtroHasta)')
    expect(ayuda).toContain('<PortalCabecera>')
    expect(ayuda).toContain("activeView === 'dashboard' ? (")
    expect(ayuda).toContain('aria-label="Desde"')
    expect(ayuda).toContain('aria-label="Hasta"')
    expect(ayuda).toContain('Histórico completo')
    // …y la fecha cruda que agrupa por mes vive en la capa de datos.
    expect(datos).toContain('creadoIso: f.created_at')

    // El gráfico: una curva por subcategoría, mes a mes, en el rango.
    expect(ayuda).toContain('const curvasSubcategorias = useMemo')
    expect(ayuda).toContain('Subcategorías en el tiempo')
    expect(ayuda).toContain('<LineChart')
    expect(ayuda).toContain('PALETA_CURVAS')
    // Con estado vacío: sin casos con subcategoría en el rango no hay
    // curvas, y se dice por qué.
    expect(ayuda).toContain('Sin casos con subcategoría en el rango elegido')
  })

  it('el alta amarra SUBCATEGORÍA a la categoría y deja escribir quién solicita', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')
    const datos = fuente('../lib/data/helpdesk.ts')

    // La subcategoría sale de la categoría de arriba: el selector sólo
    // lista las de la elegida, cambiar de categoría cae la que no
    // pertenezca, y al crear se vuelve a chequear el amarre.
    expect(ayuda).toContain('Subcategoría <span className="text-slate-400">(de «{newCategory}»)</span>')
    expect(ayuda).toContain('.filter((s) => s.categoria === newCategory)')
    expect(ayuda).toContain('if (elegida && elegida.categoria !== nueva)')
    expect(ayuda).toContain('elegida.categoria === newCategory ? elegida : null')

    // QUIÉN SOLICITA: campo libre en el alta…
    expect(ayuda).toContain('¿Quién solicita el caso?')
    // …y corrección desde el detalle, con la aclaración en la bitácora.
    expect(ayuda).toContain('Solicitado por')
    expect(ayuda).toContain('guardarSolicitante')
    expect(datos).toContain('reportadoNombre?: string')
    expect(datos).toContain("campos.reportado_nombre = cambios.reportadoNombre")
  })
})
