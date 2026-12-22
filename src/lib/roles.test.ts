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
  puedeConfigurar,
  puedeEvaluar,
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
    // LAS DOS vistas del menú: Dashboard y Casos. Proyectos SE QUITÓ —
    // el nombre del proyecto se edita desde el DETALLE del caso—, así que
    // ni el enlace del menú ni la ruta existen.
    expect(consola).toContain("submenu: { label: 'Métricas Dev'")
    expect(consola).toContain("to: '/helpdesk/casos'")
    expect(consola).not.toContain("to: '/helpdesk/proyectos'")
    const seccionDev =
      consola.match(/seccion: 'Métricas Dev'[\s\S]*?submenu: \{ label: 'Métricas Dev'/)?.[0] ?? '';
    expect(seccionDev).toContain("label: 'Dashboard'");
    expect(seccionDev).toContain("label: 'Casos'");
    expect(seccionDev).not.toContain("label: 'Proyectos'");
    // El JUEZ ya NO la ve: su filtro sólo conserva Gran Cosecha.
    expect(consola).toContain("if (rol === 'JUEZ') return visibles.filter((s) => s.seccion === 'Gran Cosecha')")

    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')
    // La vista sale de `esEquipoDev` y la administración de `gestionaMetricasDev`:
    // misma regla que en RLS y en este archivo. La ruta pide lo mismo.
    expect(ayuda).toContain('esEquipoDev(rol)')
    expect(ayuda).toContain('gestionaMetricasDev(rol)')
    // LOS ESTADOS Y CONCEPTOS YA NO SON CONSTANTES: salen de los
    // catálogos que los Devs crean desde su modal.
    expect(ayuda).toContain('listarEstadosHelpdesk')
    expect(ayuda).toContain('listarCategoriasHelpdesk')
    // YA NO HAY BOTÓN DE GESTIÓN en la vista: cada catálogo se crea desde
    // su PROPIO sitio — el «Otro…» del selector de estado (que lo crea y
    // lo aplica) y el atajo de conceptos del alta.
    expect(ayuda).not.toContain('isCatalogosOpen')
    expect(ayuda).toContain('crearEstadoYAplicar')
    expect(ayuda).toContain('crearConceptoRapido')
    const sqlDebe = fuente('../../supabase/schema.sql')
    // La semilla sigue trayendo las nueve categorías (histórico)…
    expect(sqlDebe).toContain(
      "'Credenciales y permisos', 'Reportes y descargas', 'Mejoras y funciones'"
    )
    // …y ahora viven en tablas, con sus dos check quitados.
    expect(sqlDebe).toContain('create table if not exists public.helpdesk_estado')
    expect(sqlDebe).toContain('create table if not exists public.helpdesk_categoria')
    expect(sqlDebe).toContain('drop constraint if exists helpdesk_ticket_estado_check')
    const app = fuente('../App.tsx')
    expect(app).toContain("roles={['LIDER', 'DEVELOPER']}")
    expect(app).not.toContain('path="/helpdesk/proyectos"')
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
    // …y el gráfico «Incidencias por Sucursal» no existe más. Tampoco la
    // curva por subcategoría ni la lista de casos prioritarios: el
    // dashboard quedó en KPIs + categorías + reparto —la dona de prioridad
    // y las barras por desarrollador—.
    expect(ayuda).not.toContain('branchDistribution')
    expect(ayuda).not.toContain('Incidencias por Sucursal')
    expect(ayuda).not.toContain('Casos Prioritarios en Curso')
    // El gráfico de categorías sigue, a todo el ancho de su columna (el
    // tablero se rearmó en flex para que entre sin scroll en pantalla).
    expect(ayuda).toContain('Tickets por Concepto')
    expect(ayuda).toContain('lg:min-h-0 lg:flex-1')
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
    // UN SOLO NIVEL: el caso se agrupa con UN CONCEPTO del catálogo (la
    // subcategoría se quitó de la pantalla); el catálogo vive en la capa
    // de datos y la pantalla lo lista en el alta.
    expect(datos).toContain('export function listarCategoriasHelpdesk')
    expect(datos).toContain('export function crearCategoriaHelpdesk')
    expect(ayuda).toContain('listarCategoriasHelpdesk')
    // COMENTARIOS (antes «chat») y ESTADO aparte: la caja publica
    // comentarios y el estado se cambia en su propio selector.
    expect(ayuda).toContain('handlePublicarComentario')
    expect(ayuda).toContain('Comentarios del caso')
    expect(ayuda).toContain('handleStatusChange(selectedTicket.id')
    // EQUIPO DEL CASO: UNO o VARIOS Devs —desde el menú de casillas de la
    // FILA o desde el alta—; en el alta ES OBLIGATORIO (sin Devs no se crea
    // el caso) y los seleccionados son los responsables.
    expect(datos).toContain('devsAsignados?: string[]')
    expect(ayuda).toContain('handleEquipoDelCaso')
    expect(ayuda).toContain('Devs en el caso *')
    expect(ayuda).toContain('Elegí al menos un Dev para crear el caso.')
    // La descripción YA NO es obligatoria: ni el asterisco en la etiqueta
    // ni el `required` en el textarea.
    expect(ayuda).not.toContain('Descripción detallada *')
    expect(ayuda).toContain('aria-label={`Devs de ${ticket.id}`}')
    expect(ayuda).toContain('aria-label="Estado del caso"')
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

  it('los proyectos NO tienen responsable: ni en el detalle del caso ni en la capa de datos', () => {
    // La pantalla de Proyectos se quitó: el nombre del proyecto se edita
    // desde el DETALLE del caso, y ahí tampoco aparece «responsable».
    const datos = fuente('../lib/data/devproyectos.ts')
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')

    expect(datos).not.toContain('responsable')
    expect(ayuda).not.toContain('responsablesDev')
    expect(ayuda).not.toContain('responsables={')
    expect(ayuda).not.toContain('setResponsables')
    // El detalle trae el PROYECTO con su edición en línea.
    expect(ayuda).toContain('renombrarProyecto')
    expect(ayuda).toContain('proyectoDelCaso')
  })

  it('el Dashboard tiene rango de fechas y ya no la curva por subcategoría', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')
    const datos = fuente('../lib/data/helpdesk.ts')

    // El filtro «desde / hasta» vive en la BARRA de navegación
    // (PortalCabecera) y sólo en la vista del Dashboard: los dos inputs
    // y el rango que alimenta TODO el tablero (KPIs, categorías, carga
    // y urgencias).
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

    // EL GRÁFICO DE «SUBCATEGORÍAS EN EL TIEMPO» SE QUITÓ del dashboard:
    // ni su curva, ni su paleta, ni su estado vacío. El de categorías
    // sigue y ocupa todo el ancho de su fila.
    expect(ayuda).not.toContain('Subcategorías en el tiempo')
    expect(ayuda).not.toContain('const curvasSubcategorias')
    expect(ayuda).not.toContain('PALETA_CURVAS')
    // …y ocupa todo el ancho de su columna (antes `lg:col-span-12` de grid;
    // el tablero es flex ahora para caber sin scroll).
    expect(ayuda).toContain('Tickets por Concepto')
    expect(ayuda).toContain('lg:min-h-0 lg:flex-1')
    // EL EJE X SON LOS CONCEPTOS, NO EL TIEMPO: es un barras dibujado con
    // curva —un pico por concepto—, no una serie de tiempo por semana.
    expect(ayuda).toContain('dataKey="concepto"')
    expect(ayuda).not.toContain('dataKey="semana"')
    expect(ayuda).not.toContain('semanasEntre')
    expect(ayuda).toContain('Un pico por concepto — la altura es la cantidad de casos en el rango elegido')
    expect(ayuda).not.toContain('por mes')
    // EL EJE NO SE COME LOS NOMBRES: el tick parte el texto en dos
    // renglones (`width`) y el margen izquierdo es grande, porque las
    // etiquetas rotadas crecen HACIA LA IZQUIERDA desde su punto.
    expect(ayuda).toContain('width: 130')
    expect(ayuda).toContain('margin={{ top: 24, right: 24, left: 130, bottom: 4 }}')
    // LAS BARRAS DEL DESARROLLADOR NO VAN CLAVADAS EN 46px: se solapan a
    // la banda (con sus gaps) y sólo las acota `maxBarSize`.
    expect(ayuda).not.toContain('barSize={46}')
    expect(ayuda).toContain('maxBarSize={160}')
  })

  it('la dona de prioridad va SIN el borde blanco que recharts pinta por defecto', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')

    // `<Pie>` trae `stroke: '#fff'` de fábrica: en el modo oscuro se veía
    // como un contorno blanco alrededor de cada porción. La separación
    // entre porciones la sigue dando `paddingAngle`.
    expect(ayuda).toContain('stroke="none"')
  })

  it('los DOS catálogos se editan desde su propio sitio: conceptos en el alta, estados en el detalle', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')
    const datos = fuente('../lib/data/helpdesk.ts')

    // La capa de datos: RENOMBRAR (arrastrando el nombre a los casos, porque
    // el caso guarda el nombre y no el id) y BORRAR, de los DOS catálogos.
    expect(datos).toContain('export function actualizarCategoriaHelpdesk')
    expect(datos).toContain('export function actualizarEstadoHelpdesk')
    expect(datos).toContain('.update({ [enUso.columna]: limpio })')
    expect(datos).toContain('export function borrarCategoriaHelpdesk')
    expect(datos).toContain('export function borrarEstadoHelpdesk')
    expect(ayuda).toContain('actualizarEstadoHelpdesk(')
    expect(ayuda).toContain('borrarEstadoHelpdesk(')

    // Cada catálogo se maneja en su propio sitio: los conceptos desde el
    // campo del alta y los estados desde el selector del detalle, donde ya
    // se crean con «Otro…». Ni rastro del modal de gestión que se quitó
    // de la vista (`isCatalogosOpen`).
    expect(ayuda).toContain("abrirCatalogo('conceptos')")
    expect(ayuda).toContain("abrirCatalogo('estados')")
    // …y el concepto además se edita desde el PANEL DEL CASO, que es
    // donde se mira el valor (el lápiz de «Solicitado por» es de otra
    // cosa: corrige quién solicita, no el catálogo).
    expect(ayuda).toContain('aria-label="Editar los conceptos"')
    expect(ayuda).not.toContain('isCatalogosOpen')
  })

  it('el alta elige el ESTADO de apertura, por defecto «Abierto»', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')
    const datos = fuente('../lib/data/helpdesk.ts')

    // La capa de datos lo acepta en el INSERT; sin él manda el default de
    // la base (`'Abierto'`), que es además lo que preselecciona la pantalla.
    expect(datos).toContain('estado?: EstadoHelpdesk')
    expect(datos).toContain('...(datos.estado ? { estado: datos.estado } : {}),')

    // La pantalla lo preselecciona en «Abierto» y el caso nace con el que
    // se muestre: el update de ASIGNACIÓN ya no lo pisaba a «En Progreso»
    // (antes el selector podía mostrar un estado y el caso abría con otro).
    expect(ayuda).toContain("const [newEstado, setNewEstado] = useState('Abierto')")
    expect(ayuda).toContain('estado: newEstado,')
    expect(ayuda).not.toContain("estado: 'En Progreso',")

    // La regla de siempre sigue visible: con equipo elegido el selector
    // se adelanta a «En Progreso», pero sólo si sigue en el default.
    expect(ayuda).toContain("actual === 'Abierto' &&")
  })

  it('el rail llena el alto del tablero y las barras cuentan TICKETS POR DESARROLLADOR', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')

    // LA TARJETA DE «TIEMPO PROMEDIO» SE QUITÓ: ni su medidor en el rail
    // ni el promedio que lo alimentaba (`avgMinutes` dejó de existir).
    expect(ayuda).not.toContain('Tiempo Promedio')
    expect(ayuda).not.toContain('MedidorTiempo')
    expect(ayuda).not.toContain('avgMinutes')

    // LAS FICHAS DEL RAIL CUBREN LA ALTURA: cada una lleva `lg:flex-1`,
    // el texto va pegado ARRIBA, la cifra se centra en lo que queda y el
    // icono queda grande y al centro, en un gris sólido, como MARCA DE
    // AGUA detrás del número (por eso el pie ya no necesita `mt-auto`).
    expect(ayuda).toContain(
      'relative flex flex-col overflow-hidden border border-slate-200/90 bg-white px-4 py-3 shadow-sm lg:flex-1'
    )
    // LA MARCA DE AGUA: gris SÓLIDO, no transparencia — en un vector los
    // trazos que se pisan se componen dos veces y las juntas se ven.
    expect(ayuda).toContain(
      'pointer-events-none absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 text-slate-300'
    )
    expect(ayuda).not.toContain('text-slate-500/15')
    expect(ayuda).not.toContain('mt-auto')
    // LAS CINCO CIFRAS VAN CON EL MISMO CUERPO: sin pico para el Total.
    expect(ayuda).not.toContain('text-4xl font-black')

    // EL CONTEO ES POR LISTA, NO POR RESPONSABLE: en cuántos tickets está
    // configurado cada Dev — un caso con 2 Devs suma en los dos, con uno
    // sólo suma en ese.
    expect(ayuda).toContain('Tickets por desarrollador')
    expect(ayuda).not.toContain('Carga por especialista')
    expect(ayuda).toContain('(t.devsAsignados ?? []).includes(dev.id)')
    expect(ayuda).not.toContain('t.assignedTo === tech.id')
  })

  it('el conteo de comentarios sigue saliendo de la misma consulta (no 0)', () => {
    const datos = fuente('../lib/data/helpdesk.ts')
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')

    // La lista trae el COUNT de los mensajes, sin bajar el chat entero…
    expect(datos).toContain('mensajes:helpdesk_mensaje(count)')
    expect(datos).toContain('comentarios: number')
    // …y el dato sigue viniendo de AHÍ, no del arreglo de mensajes, que en
    // la lista viene VACÍO (el chat sólo se pide al abrir el detalle) y
    // daría 0. La columna COMENTARIOS se quitó de la tabla, pero el
    // conteo no se rompe: sigue en la consulta y sube con cada comentario.
    expect(ayuda).not.toContain('{ticket.messages.length}')
    expect(ayuda).toContain('comentarios: t.comentarios + 1')
    expect(ayuda).not.toContain('{ticket.comentarios}')
  })

  it('el asunto va con el PROYECTO (no el comentario) y la tabla trae el solicitante', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')

    // El comentario que iba debajo del asunto salió de la tabla…
    expect(ayuda).not.toContain('{ticket.description}')
    // …y en su lugar va el NOMBRE del proyecto, vacío si no tiene.
    expect(ayuda).toContain("proyectos.find((p) => p.codigo === ticket.proyectoId)?.nombre ?? ''")
    // Columna nueva: quién solicitó el caso.
    expect(ayuda).toContain('>Solicitante<')
    expect(ayuda).toContain("{ticket.reporterName || '—'}")
  })

  it('el alta no se desborda: el modal tiene tope, los campos scrollean y el pie queda fijo', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')

    // El panel mide como máximo la pantalla (92 vh)…
    expect(ayuda).toContain('max-h-[92vh] flex flex-col')
    // …los campos scrollean DENTRO de él…
    expect(ayuda).toContain('min-h-0 flex-1 overflow-y-auto')
    // …y los botones quedan fijos abajo: no se esconden scrolleando.
    expect(ayuda).toContain('flex shrink-0 items-center justify-end gap-2.5 border-t')
  })

  it('el alta tiene UN SOLO CONCEPTO (sin subcategoría) y deja escribir quién solicita', () => {
    const ayuda = fuente('../pages/helpdesk/Helpdesk.tsx')
    const datos = fuente('../lib/data/helpdesk.ts')

    // UN SOLO NIVEL: el selector de subcategoría, su atajo de creación y
    // el amarre a la categoría desaparecieron — el caso se agrupa con UN
    // concepto del catálogo editable.
    expect(ayuda).not.toContain('Subcategoría <span')
    expect(ayuda).not.toContain('agregarSubcategoria(')
    expect(ayuda).not.toContain('setNewSubcategoriaId')
    expect(ayuda).toContain('Concepto *')
    expect(ayuda).toContain('{conceptosCatalogo.map(({ nombre: c }) => (')
    // EL ATAJO: crear un concepto nuevo desde el propio alta (el flujo
    // que tenía la subcategoría): se crea, queda elegido y se limpia.
    expect(ayuda).toContain('crearConceptoRapido')
    expect(ayuda).toContain('placeholder="…o crear uno nuevo"')
    expect(ayuda).toContain('await crearCategoriaHelpdesk(nombre)')
    // …y LO MISMO para el PROYECTO: el select no es una callejón sin
    // salida — desde el alta se crea uno nuevo y queda elegido.
    expect(ayuda).toContain('crearProyectoRapido')
    expect(ayuda).toContain('await onCrearProyecto({')
    // El mismo nombre en la tabla y en el detalle.
    expect(ayuda).toContain('<th className="py-3.5 px-4">Concepto</th>')
    expect(ayuda).toContain('>Concepto</span>')
    // EL ESTADO SE CAMBIA DESDE LA FILA: el equipo lo hace sin abrir el
    // caso (el select corta la propagación, como el de responsable).
    expect(ayuda).toContain('aria-label={`Estado de ${ticket.id}`}')
    expect(ayuda).toContain('value={ticket.status}')

    // QUIÉN SOLICITA: campo libre en el alta…
    expect(ayuda).toContain('¿Quién solicita el caso?')
    // …y corrección desde el detalle, con la aclaración en la bitácora.
    expect(ayuda).toContain('Solicitado por')
    expect(ayuda).toContain('guardarSolicitante')
    expect(datos).toContain('reportadoNombre?: string')
    expect(datos).toContain("campos.reportado_nombre = cambios.reportadoNombre")
  })
})

describe('roles · el analista de costos (ANALITICS_COST)', () => {
  it('casa en el menú público y sólo tiene esa sección', () => {
    expect(homePorRol('ANALITICS_COST')).toBe('/menu-editor')
    expect(ETIQUETAS_ROL.ANALITICS_COST).toBe('Analista de costos')
    expect(ROLES_EDITABLES).toContain('ANALITICS_COST')

    // El menú lateral lo corta en secciones: el analista no ve NINGUNA
    // sección principal — su consola es sólo «Menús» (se arma en `config`).
    const consola = fuente('../components/layouts/ConsoleLayout.tsx')
    expect(consola).toContain("if (rol === 'ANALITICS_COST') return []")
    expect(consola).toContain("profile.rol === 'ANALITICS_COST'")

    // Y ninguna otra cerradura se le abre: ni evaluar, ni configurar, ni
    // los equipos de los módulos.
    expect(puedeEvaluar('ANALITICS_COST')).toBe(false)
    expect(puedeConfigurar('ANALITICS_COST')).toBe(false)
    expect(esEquipoDev('ANALITICS_COST')).toBe(false)
    expect(gestionaMetricasDev('ANALITICS_COST')).toBe(false)
    expect(esEquipoAcuerdos('ANALITICS_COST')).toBe(false)
  })
})
