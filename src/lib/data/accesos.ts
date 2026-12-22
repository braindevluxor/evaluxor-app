import { supabase } from '../supabase'

/**
 * ACCESOS POR VISTA DEL MENÚ LATERAL
 * ----------------------------------
 * El ROL sigue dando el DEFAULT (la lista de quién ve qué vive en
 * `ConsoleLayout`, que es donde se cortó siempre); acá sólo se guardan las
 * EXCEPCIONES que el Líder define por persona, para habilitar o vetar.
 *
 * Es el mismo `coalesce(excepción, default)` que hace la base
 * (`puede_ver_vista`), así que la pantalla y el RLS se responden lo mismo:
 * sin fila manda el rol, con fila manda la decisión del Líder. La RLS que
 * corta los datos vive en `supabase/schema.sql`, bloque `accesos-vistas.sql`;
 * acá sólo se lee y se escribe.
 */

/** Las secciones del menú que se pueden vetar o habilitar por persona. */
export interface VistaMenu {
  /** La clave que se guarda en la base y con la que se filtra el menú. */
  clave: string
  nombre: string
  /** Qué hay detrás, para que el Líder sepa qué está tocando. */
  detalle: string
}

export const VISTAS_MENU: VistaMenu[] = [
  { clave: 'resultados', nombre: 'Resultados', detalle: 'Indicadores, seguimiento por cargo e historial de evaluaciones' },
  { clave: 'cierres', nombre: 'Cierres', detalle: 'Corte mensual de indicadores por departamento para el pago del bono' },
  { clave: 'gran_cosecha', nombre: 'Gran Cosecha', detalle: 'Proyectos del concurso y su página pública' },
  { clave: 'soporte', nombre: 'Métricas Dev', detalle: 'Tablero de seguimiento de proyectos y solicitudes del equipo Dev' },
  { clave: 'acuerdos', nombre: 'Acuerdos comerciales', detalle: 'Planos, proveedores, calendario e historial' },
  { clave: 'gestion', nombre: 'Gestión', detalle: 'Unidades, módulos, usuarios y menús de las tiendas' },
  {
    // LA ÚNICA que da ESCRITURA y no sólo menú y ruta: es la quinta cerradura
    // de `usuario_vista` en la base (`puede_editar_items`), y abre `items` y
    // el bucket `modulos-fotos`. Sin ésta, dejarle editar los puntos de un
    // módulo a alguien que no es Líder era el rol entero o nada.
    clave: 'config_items',
    nombre: 'Ítems de los módulos',
    detalle: 'Crear, editar y borrar los puntos de cada módulo, con su foto referencial'
  },
  { clave: 'compensacion', nombre: 'Compensación', detalle: 'Bonos por desempeño y tabulador de paquetes' },
  { clave: 'menu_sucursal', nombre: 'Menú de la sucursal', detalle: 'La carta pública que se abre con el QR' },
  { clave: 'legales', nombre: 'Legales', detalle: 'Casos legales de la empresa con sus trabajadores' }
]

/** Las excepciones de un usuario: `clave → permitido`. Vacío = manda el rol. */
export type AccesosVista = Record<string, boolean>

/**
 * Las secciones de las que cuelga esa ruta: el prefijo manda, porque cada
 * vista tiene la suya (`/acuerdos/planos` es Acuerdos, `/config/bonos` es
 * Compensación). Cadena vacía = la ruta no pertenece a ninguna sección
 * vetable (`/perfil`, por ejemplo) y siempre se puede abrir.
 */
export function vistaDeRuta(ruta: string): string {
  if (ruta.startsWith('/dashboard')) return 'resultados'
  if (ruta.startsWith('/gran-cosecha')) return 'gran_cosecha'
  if (ruta.startsWith('/helpdesk')) return 'soporte'
  if (ruta.startsWith('/cierres')) return 'cierres'
  if (ruta.startsWith('/acuerdos')) return 'acuerdos'
  if (ruta.startsWith('/legales')) return 'legales'
  if (ruta.startsWith('/config/bonos')) return 'compensacion'
  if (ruta === '/menu-editor') return 'menu_sucursal'
  // ANTES del `/config` genérico: los ítems son la ÚNICA parte de Gestión que
  // se habilita por separado (y que además abre la tabla), así que tiene su
  // propia clave. Si el Líder habilita «Ítems» y vetó «Gestión», manda la
  // más específica — es la que decide si puede editar.
  if (ruta.startsWith('/config/items')) return 'config_items'
  if (ruta.startsWith('/config')) return 'gestion'
  return ''
}

/**
 * La regla final para pintar y para guardar: la EXCEPCIÓN si hay, y si no el
 * default que le pasa quien llama (la regla del rol). Devuelve `false` sólo
 * cuando está vetada, que es la única señal que usan el menú y la ruta.
 */
export function accesoDe(accesos: AccesosVista, vista: string, defecto: boolean): boolean {
  if (!vista) return true
  const excepcion = accesos[vista]
  return excepcion === undefined ? defecto : excepcion
}

/** Las excepciones guardadas para un usuario (vacío = todas por defecto). */
export async function listarAccesos(usuarioId: string): Promise<AccesosVista> {
  const { data, error } = await supabase
    .from('usuario_vista')
    .select('vista, permitido')
    .eq('usuario_id', usuarioId)
  if (error) throw error
  const mapa: AccesosVista = {}
  for (const fila of (data ?? []) as { vista: string; permitido: boolean }[]) {
    mapa[fila.vista] = fila.permitido
  }
  return mapa
}

/**
 * Guarda la decisión de una sección. `null` BORRA la fila, que es volver al
 * default del rol — es la tercera opción del editor, no un "no".
 *
 * Sólo el Líder puede escribir (RLS `usuario_vista_gestion`): nadie se
 * habilita a sí mismo desde el cliente.
 */
export async function guardarAcceso(
  usuarioId: string,
  vista: string,
  permitido: boolean | null
): Promise<void> {
  if (permitido === null) {
    const { error } = await supabase
      .from('usuario_vista')
      .delete()
      .eq('usuario_id', usuarioId)
      .eq('vista', vista)
    if (error) throw error
    return
  }
  const { error } = await supabase
    .from('usuario_vista')
    .upsert(
      { usuario_id: usuarioId, vista, permitido, updated_at: new Date().toISOString() },
      { onConflict: 'usuario_id,vista' }
    )
  if (error) throw error
}
