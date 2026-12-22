import type { EstadoEvaluacion, Rol } from './types'

export const ES_LIDER = 'LIDER'
export const ES_EVALUADOR = 'EVALUADOR'

export const ETIQUETAS_ROL: Record<Rol, string> = {
  SIN_ROL: 'Sin asignar',
  LIDER: 'Líder',
  EVALUADOR: 'Evaluador',
  GERENTE_S: 'Gerente de Sucursal',
  GERENTE_C: 'Gerente Corporativo',
  GERENTE_TH: 'Gerente de Talento Humano',
  JUEZ: 'Juez de Gran Cosecha',
  DEVELOPER: 'Developer',
  COOR_ACU: 'Coordinador de Acuerdos',
  AUD_EX: 'Auditor de Acuerdos',
  ANALITICS_COST: 'Analista de costos'
}

export const ROLES_EDITABLES: Exclude<Rol, 'SIN_ROL'>[] = [
  'LIDER',
  'EVALUADOR',
  'GERENTE_S',
  'GERENTE_C',
  'GERENTE_TH',
  'JUEZ',
  'DEVELOPER',
  'COOR_ACU',
  'AUD_EX',
  'ANALITICS_COST'
]

/**
 * Los TRES roles de Acuerdos Comerciales: los que ENTRAN al módulo (el
 * Líder, que sólo ve). Es la MISMA pregunta que `puede_ver_acuerdos()` en
 * la base, así que menú, ruta y RLS se responden igual.
 */
export function esEquipoAcuerdos(rol: Rol): boolean {
  return rol === 'LIDER' || rol === 'COOR_ACU' || rol === 'AUD_EX'
}

/**
 * CREA y gestiona: tipos de espacio, catálogo del formulario, proveedores,
 * espacios del plano y acuerdos. En la base es `es_coordinador_acu()`.
 */
export function gestionaAcuerdos(rol: Rol): boolean {
  return rol === 'COOR_ACU'
}

/**
 * MARCA como cobrado y sube el comprobante. En la base es `es_aud_ex()`.
 */
export function cobraAcuerdos(rol: Rol): boolean {
  return rol === 'AUD_EX'
}

/**
 * El equipo que TRABAJA en Métricas Dev: los que entran a la vista Dev
 * (asignar, estados, chat y notas internas).
 *
 * Es la MISMA pregunta que la función `es_equipo_dev()` de la base, así que
 * el menú, la ruta y el RLS se responden igual. (Antes eran GERENTE_TI y
 * TECNICO_TI: esos dos roles se eliminaron y hoy es DEVELOPER.)
 */
export function esEquipoDev(rol: Rol): boolean {
  return rol === 'LIDER' || rol === 'DEVELOPER'
}

/**
 * Quién ADMINISTRA Métricas Dev: alta y baja del equipo y asignación de
 * casos. Mismo corte que en la RLS `es_gerente_dev()` — hoy es el mismo
 * par que `esEquipoDev`, pero la cerradura se mantiene aparte: asignar y
 * administrar son decisiones que pueden separarse de atender.
 */
export function gestionaMetricasDev(rol: Rol): boolean {
  return rol === 'LIDER' || rol === 'DEVELOPER'
}

export function puedeEvaluar(rol: Rol): boolean {
  return rol === 'LIDER' || rol === 'EVALUADOR'
}

export function puedeConfigurar(rol: Rol): boolean {
  return rol === 'LIDER'
}

/**
 * ¿Se pueden corregir los productos escaneados de una conciliación?
 *
 * Mientras la evaluación está ACTIVA, cualquiera que pueda responder. Una vez
 * cerrada, solo el Líder —que es lo que permite el servidor: `puede_responder`
 * arranca con `select public.es_lider() or …`, sin tocar el estado. Y tiene
 * sentido: el borrón de inventario se corrige después de cerrar igual que
 * cualquier otro dato mal escaneado, y lo que se arregla es el balance de
 * conciliación, no el puntaje ya registrado.
 *
 * Existía porque el editor devolvía sin más en cuanto la evaluación no estaba
 * ACTIVA, mientras el lápiz del historial la abría igual: el Líder confirmaba el
 * borrado, la fila no se movía y el producto seguía en el detalle.
 */
export function puedeCorregirConciliacion(rol: Rol, estado: EstadoEvaluacion): boolean {
  return estado === 'ACTIVA' || rol === 'LIDER'
}

export function verTodo(rol: Rol): boolean {
  return rol === 'LIDER' || rol === 'GERENTE_C' || rol === 'GERENTE_TH'
}

export function homePorRol(rol: Rol): string {
  switch (rol) {
    case 'LIDER':
      return '/dashboard'
    case 'EVALUADOR':
      return '/evaluar'
    case 'GERENTE_S':
    case 'GERENTE_C':
    case 'GERENTE_TH':
      return '/dashboard'
    case 'JUEZ':
      // El juez no entra a Resultados (la ruta lo rebotaría acá), así que su
      // casa es directamente el concurso que juzga.
      return '/gran-cosecha/proyectos'
    case 'DEVELOPER':
      // El equipo Dev sólo tiene Métricas Dev: es su tablero de proyectos y
      // solicitudes, y es adonde vuelve cualquier ruta que le quede fuera.
      return '/helpdesk'
    case 'COOR_ACU':
    case 'AUD_EX':
      // Acuerdos Comerciales es SU módulo: ahí trabajan y ahí vuelven.
      return '/acuerdos'
    case 'ANALITICS_COST':
      // El analista de costos sólo tiene el menú público de las sucursales:
      // ahí vive y ahí vuelve cualquier ruta que le quede fuera.
      return '/menu-editor'
    default:
      return '/pendiente'
  }
}