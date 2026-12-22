import type { ComentariosPunto } from './comentariosPunto'

const ETIQUETAS_TIPO: Record<string, string> = {
  CHECKLIST: 'Check list',
  CUMPLE_NO_CUMPLE: 'Cumple / No cumple',
  CONCILIACION: 'Conciliación',
  LISTA_COLABORADORES: 'Listado de trabajadores',
  UNIDAD_CHECKLIST: 'Unidad check list',
  PLANO_XY: 'Cumplimiento XY',
  CONTENEDOR: 'Sección (grupo)'
}

export function etiquetaTipo(tipo: string): string {
  return ETIQUETAS_TIPO[tipo] ?? tipo
}

export { ETIQUETAS_TIPO }

export interface ValorChecklist {
  selected: string[]
  /** Comentario libre por punto (id de la opción → texto). Ver `comentariosPunto.ts`. */
  comentarios?: ComentariosPunto
  /**
   * Doble check: opciones marcadas como «Existe» (la primera marca: el documento
   * o equipo está en la tienda). `selected` pasa a ser la segunda marca
   * («Correcto»: vigente / en funcionamiento) y el punto sólo cumple con las dos.
   * Ausente (undefined) = ítem sin doble check, con el significado de siempre.
   */
  existe?: string[]
  informativos?: string[]
  /**
   * Fotos de cada punto (id de la opción → dónde están sus evidencias).
   *
   * Las dos orillas conviven en el mismo registro y por eso las dos claves son
   * opcionales: `photoIds` es lo que está en el equipo (IndexedDB) y `paths` lo
   * que ya subió al bucket. Una fila bajada de la nube trae `paths` y sin
   * `photoIds`, y una foto que nunca llegó al bucket queda marcada
   * `.local/<id>` en `paths` (ver `offline/transform.ts`).
   */
  evidencias?: Record<string, { photoIds?: string[]; paths?: string[] }>
  /** Valores numéricos ingresados para las opciones de tipo RANGO (id de la opción → valor). */
  valores?: Record<string, number>
  /** Responsables elegidos por el evaluador para atribuir una FALLA del ítem: cada uno absorbe el punto fallado. */
  responsables?: string[]
  /** Responsables elegidos por el evaluador por cada check INCUMPLIDO: check → responsables que absorben la falla. */
  responsablesPorOpcion?: Record<string, string[]>
  /** Nombre del gerente de la sucursal, horneado al responder: destino por defecto de los puntos incumplidos. */
  responsablesGerente?: string | null
}
export interface EvidenciaCumple {
  photoIds: string[]
  /** En el valor sincronizado: rutas del bucket (definitivas). Al reabrir una
   * evaluación desde la nube la fila llega con `paths` y sin `photoIds`. */
  paths?: string[]
  comentario: string
}
export interface ValorCumple {
  value: boolean | null
  evidencias: EvidenciaCumple[]
  informativo?: boolean
  /** Responsables elegidos por el evaluador para atribuir una FALLA del ítem: cada uno absorbe el punto fallado. */
  responsables?: string[]
  /** Nombre del gerente de la sucursal, horneado al responder: destino por defecto de los puntos incumplidos. */
  responsablesGerente?: string | null
}
/** Dato del sistema usado como referencia ("contra dato") en una conciliación: stock teórico (soh) o precio de venta (finalBase + finalTax). */
export type ContraDatoConciliacion = 'SOH' | 'FINAL_BASE'

export const ETIQUETAS_CONTRA_DATO: Record<ContraDatoConciliacion, string> = {
  SOH: 'SOH (stock)',
  FINAL_BASE: 'Precio de venta'
}

export interface ValorConciliacion {
  productos: ProductoConciliacion[]
  informativo?: boolean
  /** Responsables elegidos por el evaluador para atribuir una FALLA del ítem: cada uno absorbe el punto fallado. */
  responsables?: string[]
  /** Nombre del gerente de la sucursal (horneado al responder): destino por defecto de los puntos incumplidos. */
  responsablesGerente?: string | null
  /**
   * SKUs borrados. **Sin esto no se puede borrar un producto**, y es literal:
   * en producción `upsert_respuestas` no reemplaza el valor, lo fusiona con el
   * que ya está en la nube usando `mergear_conciliacion`, y esa fusión es una
   * unión por SKU. Borrar X mandaba una lista sin X, el servidor la unía con la
   * anterior (que todavía traía X) y X volvía en esa misma escritura.
   *
   * La marca vive en el valor guardado a propósito: un teléfono que todavía no
   * sincronizó manda a X de vuelta, y el servidor la mata igual porque la marca
   * sigue ahí.
   */
  borrados?: string[] | null
  /**
   * SKUs que vuelven a la lista a propósito —alguien lo re-escaneó— y con eso se
   * levanta su marca de `borrados`.
   *
   * Hace falta el aviso explícito porque es lo único que distingue "lo re-escaneé
   * porque lo quiero" de "este teléfono no se enteró del borrado y me manda la
   * lista vieja": los dos suben el mismo SKU. Es de una sola pasada —el
   * servidor lo consume y no lo guarda—.
   */
  reabrir?: string[] | null
}
export interface ProductoConciliacion {
  sku: string
  nombre: string | null
  teorica: number | null
  fisica: number | null
  /**
   * `id` del producto en la API de precios (`"id": 100006130` del JSON del scan):
   * el identificador del producto en el sistema. El `sku` es el código que se
   * escanea (barcode); no son lo mismo y hace falta el de la API para cruzar el
   * producto contra el sistema. Es opcional porque los productos escaneados
   * antes de guardar este dato llegan sin él.
   */
  apiId?: number | null
  /**
   * Quién registró este producto por primera vez (nombre del evaluador). Queda en
   * la fila para poder avisar, al re-escanearlo o al mirar la lista, que el
   * producto ya lo contó otra persona en vez de contarlo de nuevo. Opcional: los
   * productos escaneados antes de guardar este dato llegan sin él.
   */
  escaneadoPor?: string | null
  /** Cantidad teórica (soh) reportada por el sistema al escanear. */
  soh?: number | null
  /** Última sincronización del producto reportada por el sistema. */
  lastSync?: string | null
  /**
   * Base final (pricing.finalBase) reportada por el sistema: precio de lista ya
   * descontado y **sin impuesto**. No es el precio de venta.
   */
  finalBase?: number | null
  /** Impuesto (pricing.finalTax) reportado por el sistema, ya calculado sobre la base descontada. */
  finalTax?: number | null
  /** Departamento del producto (`department.name` de la API): LIMPIEZA, PANADERÍA, etc. */
  departamento?: string | null
  /** Pérdida estimada congelada al guardar/corregir el conteo del producto. */
  perdidaEstimada?: number | null
  /**
   * El producto no tiene hablador (etiqueta de precio) en la góndola: no hay
   * precio físico que comparar contra el sistema. Lo marca el evaluador con el
   * check "No tiene hablador" y la fila se guarda **sin `fisica`**.
   *
   * Cuenta como No Match: es un incumplimiento registrado a propósito, así que
   * baja la tasa de descuadre y deja el ítem de conciliación en "no cumple"
   * mientras exista una fila así. Solo puede darse en conciliación por precio
   * (contra dato FINAL_BASE), que es donde existe el hablador.
   */
  sinHablador?: boolean
  /**
   * Evidencia fotográfica de **este producto** (cámara o galería): ids de la base
   * local, pendientes de subir. Cada foto queda casada con el SKU al que pertenece.
   */
  photoIds?: string[]
  /**
   * En el valor sincronizado: rutas del bucket de **este producto** (definitivas).
   * Al reabrir desde la nube la fila llega con `paths` y sin `photoIds`.
   */
  paths?: string[]
}

/** ¿El producto quedó marcado como "sin hablador"? No hay precio en la góndola que comparar. */
export function esSinHablador(p: ProductoConciliacion | null | undefined): boolean {
  return p?.sinHablador === true
}

/**
 * El precio contra el que se compara la física, y con el que se valoriza la
 * mercadería faltante.
 *
 * POR QUÉ SUMA EL IMPUESTO
 * ------------------------
 * `finalBase` es la base final **ya descontada y sin impuesto**. Para el papel del
 * ejemplo de la API, `originalBase: 2.84` con `percentDiscount: 44.07` da
 * `finalBase: 1.59` (2,84 × 0,5593) y `finalTax: 0.25`, así que lo que se cobra es
 * **1,84**.
 *
 * El `percentDiscount` no se vuelve a aplicar: la base que manda la API ya viene
 * descontada, y descontar otra vez dejaría el papel en 1,14 en vez de 1,84.
 *
 * Por qué importa sumarlo: el hablador muestra el precio de venta. Comparar la
 * base sin impuesto contra el hablador marca descuadre en **todas** las filas con
 * IVA — un 16% de diferencia constante — y deja la pérdida estimada
 * subvaluada por lo mismo.
 */
export function precioVenta(p: { finalBase?: number | null; finalTax?: number | null } | null | undefined): number | null {
  if (typeof p?.finalBase !== 'number' || !Number.isFinite(p.finalBase)) return null
  // Sin impuesto (o con impuesto 0, que es lo que traen los exentos) el precio
  // de venta es la base. `||` en vez de `??` para no devolver `NaN` si viniera.
  const impuesto = typeof p.finalTax === 'number' && Number.isFinite(p.finalTax) ? p.finalTax : 0
  return p.finalBase + impuesto
}

/**
 * PVP del producto: `finalBase + finalTax`, que es el precio de venta al público.
 *
 * Es el número que se muestra en la conciliación de precios y el que valoriza la
 * pérdida, no el base: multiplicar unidades faltantes por el base sin impuesto
 * subestima lo que realmente se perdió en góndola.
 *
 * Sin `finalBase` no hay PVP. Sin `finalTax` se asume 0, así el producto sigue
 * teniendo precio en vez de caer en "faltante sin precio".
 */
export function precioVentaPvp(
  p: { finalBase?: number | null; finalTax?: number | null } | null | undefined
): number | null {
  if (typeof p?.finalBase !== 'number' || !Number.isFinite(p.finalBase) || p.finalBase < 0) return null
  // Un finalTax negativo o corrupto no se resta del PVP: se ignora.
  const impuesto =
    typeof p.finalTax === 'number' && Number.isFinite(p.finalTax) && p.finalTax > 0 ? p.finalTax : 0
  return p.finalBase + impuesto
}

/** Pérdida estimada por faltante de unidades, valoradas al PVP del sistema. */
export function montoPerdidaConciliacion(
  p: Pick<ProductoConciliacion, 'teorica' | 'fisica' | 'finalBase' | 'finalTax'> | null | undefined,
  contraDato: ContraDatoConciliacion = 'SOH'
): number | null {
  if (
    contraDato !== 'SOH' ||
    typeof p?.teorica !== 'number' || !Number.isFinite(p.teorica) ||
    typeof p.fisica !== 'number' || !Number.isFinite(p.fisica)
  ) return null
  // Se valoriza al precio de venta, no a la base sin impuesto: lo que la tienda
  // dejó de tener es lo que el cliente iba a pagar.
  const precio = precioVenta(p)
  if (precio == null || precio < 0) return null
  return Math.max(0, p.teorica - p.fisica) * precio
}

/**
 * Valor del sobrante de unidades (física > teórica), valorado al PVP del sistema:
 * la misma cuenta que la pérdida, pero del lado de lo que sobra. No es plata que
 * se perdió en góndola, es mercadería que está de más; se valora igual para poder
 * sumar ambos lados en la pérdida absoluta.
 */
export function montoSobranteConciliacion(
  p: Pick<ProductoConciliacion, 'teorica' | 'fisica' | 'finalBase' | 'finalTax'> | null | undefined,
  contraDato: ContraDatoConciliacion = 'SOH'
): number | null {
  if (
    contraDato !== 'SOH' ||
    typeof p?.teorica !== 'number' || !Number.isFinite(p.teorica) ||
    typeof p.fisica !== 'number' || !Number.isFinite(p.fisica)
  ) return null
  const precio = precioVenta(p)
  if (precio == null || precio < 0) return null
  return Math.max(0, p.fisica - p.teorica) * precio
}

export function perdidaGuardadaConciliacion(
  p: Pick<ProductoConciliacion, 'teorica' | 'fisica' | 'finalBase' | 'finalTax' | 'perdidaEstimada'> | null | undefined,
  contraDato: ContraDatoConciliacion = 'SOH'
): number | null {
  if (contraDato !== 'SOH' || !p) return null
  if (p.perdidaEstimada !== undefined) {
    return typeof p.perdidaEstimada === 'number' && Number.isFinite(p.perdidaEstimada) && p.perdidaEstimada >= 0
      ? p.perdidaEstimada
      : null
  }
  return montoPerdidaConciliacion(p, contraDato)
}

export function guardarPerdidaConciliacion<T extends Pick<ProductoConciliacion, 'teorica' | 'fisica' | 'finalBase' | 'finalTax'>>(
  p: T,
  contraDato: ContraDatoConciliacion = 'SOH'
): T & Pick<ProductoConciliacion, 'perdidaEstimada'> {
  return { ...p, perdidaEstimada: montoPerdidaConciliacion(p, contraDato) }
}

export interface ResumenPerdidaConciliacion {
  /** Pérdida real: solo los faltantes, valorados al PVP. */
  monto: number
  faltantesConPrecio: number
  faltantesSinPrecio: number
  /** Valor de los sobrantes (unidades de más), también al PVP: lo que se suma a la pérdida absoluta. */
  montoSobrantes: number
  sobrantesConPrecio: number
  sobrantesSinPrecio: number
}

export function resumenPerdidaConciliacion(
  productos: ProductoConciliacion[],
  contraDato: ContraDatoConciliacion = 'SOH'
): ResumenPerdidaConciliacion {
  return productos.reduce<ResumenPerdidaConciliacion>((resumen, producto) => {
    if (typeof producto.teorica !== 'number' || typeof producto.fisica !== 'number') return resumen
    if (producto.fisica > producto.teorica) {
      const monto = montoSobranteConciliacion(producto, contraDato)
      if (monto == null) {
        if (contraDato === 'SOH') resumen.sobrantesSinPrecio += 1
        return resumen
      }
      resumen.montoSobrantes += monto
      resumen.sobrantesConPrecio += 1
      return resumen
    }
    if (producto.fisica === producto.teorica) return resumen
    const perdida = perdidaGuardadaConciliacion(producto, contraDato)
    if (perdida == null) {
      if (contraDato === 'SOH') resumen.faltantesSinPrecio += 1
      return resumen
    }
    resumen.monto += perdida
    resumen.faltantesConPrecio += 1
    return resumen
  }, {
    monto: 0, faltantesConPrecio: 0, faltantesSinPrecio: 0,
    montoSobrantes: 0, sobrantesConPrecio: 0, sobrantesSinPrecio: 0
  })
}

/** Referencia contra la que se compara la física: el contra dato elegido (soh → stock, finalBase → precio de venta) o, si falta, la teórica ya cargada. */
export function referenciaConciliacion(
  p: { teorica?: number | null; soh?: number | null; finalBase?: number | null; finalTax?: number | null } | null | undefined,
  contraDato: ContraDatoConciliacion = 'SOH'
): number | null {
  if (!p) return null
  // En modo precio va el precio de venta (base + impuesto): es lo que muestra el
  // hablador. En modo stock, el SOH pelado.
  const dato = contraDato === 'FINAL_BASE' ? precioVenta(p) : p.soh
  if (typeof dato === 'number') return dato
  return p.teorica ?? null
}

export interface ColaboradorItem {
  dni: number
  nationality?: string
  name: string
  lastname: string
  role_id?: string
  role_name?: string
  branch_id?: number
  branch_name?: string
  admission_date?: string | null
  active: boolean
  aplica: boolean
  selected: string[]
  /** Comentario libre por punto de ESTE trabajador (id de la opción → texto). */
  comentarios?: ComentariosPunto
  /** Checks que no corresponden a este trabajador y se excluyen de evaluación/puntaje. */
  noAplica?: string[]
  /** Responsables elegidos por el evaluador por cada check INCUMPLIDO DE ESTE TRABAJADOR: check → responsables que absorben la falla. */
  responsablesPorOpcion?: Record<string, string[]>
}

export interface ValorListaColaboradores {
  colaboradores: ColaboradorItem[]
  informativo?: boolean
  loadedAt?: number
  /** Responsables elegidos por el evaluador a nivel de ítem (modo binario): cada uno recibe el punto completo. */
  responsables?: string[]
  /** Responsables elegidos por el evaluador por cada check INCUMPLIDO: check → responsables que absorben la falla. */
  responsablesPorOpcion?: Record<string, string[]>
  /** Nombre del gerente de la sucursal, horneado al responder: destino por defecto de los puntos incumplidos. */
  responsablesGerente?: string | null
}

export interface UnidadChecklist {
  codigo: string
  selected: string[]
  /** Comentario libre por punto de ESTA unidad (id de la opción → texto). */
  comentarios?: ComentariosPunto
  /** Puntos marcados «no aplica» de ESTA unidad (id de la opción): no puntúan ni se informan. */
  informativos?: string[]
  /** Doble check: igual que `ValorChecklist.existe`, pero por unidad (la presencia se marca unidad por unidad). */
  existe?: string[]
}

export interface ValorUnidadChecklist {
  unidades: UnidadChecklist[]
  informativo?: boolean
  /** Responsables elegidos por el evaluador a nivel de ítem (modo binario): cada uno recibe el punto completo. */
  responsables?: string[]
  /** Responsables elegidos por el evaluador por cada check INCUMPLIDO: check → responsables que absorben la falla. */
  responsablesPorOpcion?: Record<string, string[]>
  /** Nombre del gerente de la sucursal, horneado al responder: destino por defecto de los puntos incumplidos. */
  responsablesGerente?: string | null
}

/** Imagen del plano (layout) de un ítem PLANO_XY: la sube el evaluador dentro de la evaluación. */
export interface PlanoImagen {
  id: string
  /** Nombre del archivo, para distinguir plantas (ej. "Planta baja", "Mezanine"). */
  nombre: string
  /** En el borrador local: ids de las fotos en IndexedDB. Ya sincronizado: rutas del bucket. */
  photoIds?: string[]
  paths?: string[]
}

/** Punto marcado sobre el plano: coordenadas normalizadas 0..1 + veredicto y comentario. */
export interface PuntoPlano {
  id: string
  planoId: string
  x: number
  y: number
  cumple: boolean | null
  comentario: string
}

export interface ValorPlano {
  planos: PlanoImagen[]
  puntos: PuntoPlano[]
  informativo?: boolean
  /** Responsables elegidos por el evaluador a nivel de ítem (modo binario): cada uno recibe el punto completo. */
  responsables?: string[]
  /** Nombre del gerente de la sucursal, horneado al responder. */
  responsablesGerente?: string | null
}

/** ¿El punto tiene veredicto (cumple / no cumple)? Los pines sin marcar no puntúan. */
export function puntoMarcado(p: PuntoPlano | null | undefined): boolean {
  return p?.cumple === true || p?.cumple === false
}

/** Puntos con veredicto del ítem PLANO_XY. */
export function puntosMarcadosPlano(valor: ValorPlano | null | undefined): PuntoPlano[] {
  return (valor?.puntos ?? []).filter((p) => puntoMarcado(p))
}

/**
 * Proporción 0..1 de un PLANO_XY: pines que cumplen sobre pines marcados
 * (11 de 15 → 0.7333). null = sin pines con veredicto (no puntúa) o No aplica.
 */
export function proporcionPlano(valor: ValorPlano | null | undefined): number | null {
  if (valor?.informativo) return null
  const marcados = puntosMarcadosPlano(valor)
  if (!marcados.length) return null
  return marcados.filter((p) => p.cumple === true).length / marcados.length
}

export function opcionesAplicablesColaborador<T extends { id: string }>(colab: ColaboradorItem, opciones: T[] | null | undefined): T[] {
  const opts = opciones ?? []
  return opts.filter((o) => !(colab.noAplica ?? []).includes(o.id))
}

export function colaboradorCumple(colab: ColaboradorItem, opciones: { id: string }[] | null | undefined): boolean {
  const opts = (opciones ?? []) as { id: string }[]
  if (!opts.length) return false
  const aplican = opcionesAplicablesColaborador(colab, opts)
  return aplican.every((o) => (colab.selected ?? []).includes(o.id))
}

/**
 * ¿El evaluador llegó a mirar a este trabajador?
 *
 * POR QUÉ ESTA PREGUNTA EXISTE
 * ---------------------------
 * La lista se carga entera y destildada: esa es la posición en la que arranca
 * todo el mundo, incluido el que el evaluador ni piensa en tocar. Si esa
 * posición contara como "reprobado", una tienda de veinte personas con seis
 * revisadas sacaría cero en todos los ítems de personal, y no porque estén mal
 * sino porque al resto no le dio tiempo. Para que el filtro por tiempo sea real,
 * el que no se revisó no entra en la evaluación.
 *
 * "Revisado" es "el evaluador registró algo en esa fila", y el tildado de un check
 * es el camino normal: se tilda lo que el trabajador sí tiene. Cuando no le
 * cumple NADA no hay check que tildar, así que la revisión se registra asignando
 * los responsables de los checks incumplidos —que el editor muestra justo al lado
 * de cada punto destildado— y eso también lo marca como revisado. Así ningún
 * incumplimiento se pierde por falta de una casilla.
 *
 * LO QUE SÍ QUEDA FUERA
 * ---------------------
 * La fila completamente vacía: sin un tildado, sin un "no aplica" y sin
 * responsables. Ahí no se registró nada y no hay forma de saber si se miró o no,
 * así que no cuenta. Es el mismo criterio que ya usaba `tieneTrabajoRegistrado`
 * para no perder trabajo al refrescar la lista, con un caso más: los
 * responsables por trabajador.
 */
export function esColaboradorRevisado(c: ColaboradorItem): boolean {
  return (
    (c.selected ?? []).length > 0 ||
    (c.noAplica ?? []).length > 0 ||
    Object.keys(c.responsablesPorOpcion ?? {}).length > 0
  )
}

/**
 * Los trabajadores que entran en la evaluación de un ítem LISTA_COLABORADORES:
 * los que el evaluador dejó en cuenta Y los que llegó a revisar.
 *
 * Todos los caminos que leen este tipo de ítem filtran por acá —el veredicto, el
 * puntaje, el reparto de responsabilidades, el tablero, el PDF y el detalle— para
 * que no puedan discrepar sobre a quién se está contando. Si cada uno filtrara
 * por su cuenta, el tablero anunciaría cinco trabajadores y el detalle quince.
 */
export function colaboradoresQueCuentan(colaboradores: ColaboradorItem[] | null | undefined): ColaboradorItem[] {
  return (colaboradores ?? []).filter((c) => c.aplica && esColaboradorRevisado(c))
}

/**
 * ¿El punto está marcado en las marcas que le corresponden? Con doble check la
 * respuesta (o la unidad) trae además de `selected` — la marca «correcto» — el
 * array `existe` — la marca «existe» — y el punto sólo cumple si está en ambas.
 * Sin `existe` (ítem sin doble check, o respuestas legadas) manda sólo
 * `selected`, como siempre.
 *
 * Es la regla única de lectura del doble check: puntaje, detalle, PDF y
 * tableros pasan por acá para no discrepar sobre qué es un punto cumplido.
 */
export function checkMarcado(
  fila: { selected?: string[]; existe?: string[] } | null | undefined,
  id: string
): boolean {
  if (!(fila?.selected ?? []).includes(id)) return false
  return !Array.isArray(fila?.existe) || (fila.existe ?? []).includes(id)
}

/**
 * Los puntos de una unidad a los que realmente aplica: los marcados «no aplica»
 * quedan afuera.
 *
 * Es el mismo criterio que `opcionesAplicablesColaborador` usa para el listado
 * de trabajadores: el «no aplica» es del punto, pero lo marca el evaluador en
 * cada fila (aquí, cada unidad).
 */
export function opcionesAplicablesUnidad<T extends { id: string }>(unidad: UnidadChecklist, opciones: T[] | null | undefined): T[] {
  const opts = opciones ?? []
  return opts.filter((o) => !(unidad.informativos ?? []).includes(o.id))
}

export function unidadCumple(unidad: UnidadChecklist, opciones: { id: string }[] | null | undefined): boolean {
  const opts = (opciones ?? []) as { id: string }[]
  if (!opts.length) return false
  // Los puntos «no aplica» no se esperan: una unidad sin nada que cumplir está
  // completa (si no, marcar «no aplica» en todo la dejaría en rojo).
  return opcionesAplicablesUnidad(unidad, opts).every((o) => checkMarcado(unidad, o.id))
}

export function conciliacionComparable(
  p: { teorica?: number | null; fisica?: number | null } | null | undefined
): p is { teorica: number; fisica: number } {
  return Number.isFinite(p?.teorica) && Number.isFinite(p?.fisica)
}

function ratioConciliacion(t: number, f: number): number {
  const mayor = Math.max(Math.abs(t), Math.abs(f))
  if (mayor === 0) return 100
  const menor = Math.min(Math.abs(t), Math.abs(f))
  return Math.round((menor / mayor) * 100 * 100) / 100
}

export function conciliacionPorcentaje(p: { teorica?: number | null; fisica?: number | null } | null | undefined): number | null {
  if (!conciliacionComparable(p)) return null
  return ratioConciliacion(p.teorica, p.fisica)
}

/** Cómo cae un producto frente a su teórica. El orden de la enum es el de lectura. */
export type EstadoConciliacion = 'falta' | 'sobra' | 'concilia' | 'sin-datos'

export function estadoConciliacion(
  p: { teorica?: number | null; fisica?: number | null } | null | undefined
): EstadoConciliacion {
  if (!conciliacionComparable(p)) return 'sin-datos'
  if (p.fisica < p.teorica) return 'falta'
  if (p.fisica > p.teorica) return 'sobra'
  return 'concilia'
}

/** Unidades que faltan o sobran; 0 si el producto no es comparable. */
export function diferenciaConciliacion(p: { teorica?: number | null; fisica?: number | null } | null | undefined): number {
  return conciliacionComparable(p) ? Math.abs(p.fisica - p.teorica) : 0
}

/**
 * Totales de unidades de una conciliación: cuántas faltan y cuántas sobran.
 *
 * Va aparte de `conciliacionTotal`, que es un porcentaje de desacuerdo. El
 * porcentaje dice si el conteo está bien o mal, pero no dice cuánto hay que
 * mandar a buscar: con 40 unidades faltantes salen cuatro personas y con 5 sale
 * una, y con el mismo porcentaje las dos pueden dar 90%.
 */
export function totalesConciliacion(
  productos: { teorica?: number | null; fisica?: number | null }[] | null | undefined
): { unidadesFaltantes: number; unidadesSobrantes: number } {
  let unidadesFaltantes = 0
  let unidadesSobrantes = 0
  for (const p of productos ?? []) {
    if (!conciliacionComparable(p)) continue
    if (p.fisica < p.teorica) unidadesFaltantes += p.teorica - p.fisica
    else if (p.fisica > p.teorica) unidadesSobrantes += p.fisica - p.teorica
  }
  return { unidadesFaltantes, unidadesSobrantes }
}

/**
 * Orden de lectura de una conciliación: primero las pérdidas más grandes, después
 * los sobrantes más grandes, después lo que concilia y al final lo que no se puede
 * comparar.
 *
 * POR QUÉ EN ESTE ORDEN
 * ---------------------
 * Una conciliación se revisa buscando qué falta, no recorrer la lista de escaneo.
 * Con la teórica de arriba abajo, la pérdida más cara aparecía en el medio de
 * cuarenta filas y había que buscarla. Y el sobrante no compite con la pérdida: no
 * es una pérdida, es mercadería que está en el depósito y no en la góndola, así
 * que va después y se ordena por unidades de a más, que es lo que dice cuántas
 * personas hay que mandar a buscar.
 *
 * El desempate dentro de los faltantes es por unidades cuando no hay precio base,
 * para que los productos sin precio no queden todos juntos en el final por un
 * `0` que no significa que no pierdan.
 *
 * `sort` es estable, así que los que concilian y los sin datos conservan el orden
 * en que se escanearon.
 */
export function ordenarConciliacion<T extends ProductoConciliacion>(
  productos: T[],
  contraDato: ContraDatoConciliacion = 'SOH'
): T[] {
  const peso = (p: T): number => {
    if (estadoConciliacion(p) !== 'falta') return 0
    return perdidaGuardadaConciliacion(p, contraDato) ?? 0
  }
  return [...productos].sort((a, b) => {
    const ea = estadoConciliacion(a)
    const eb = estadoConciliacion(b)
    if (ea !== eb) return ORDEN_ESTADO_CONCILIACION[ea] - ORDEN_ESTADO_CONCILIACION[eb]
    if (ea === 'falta') {
      const pa = peso(a)
      const pb = peso(b)
      if (pa !== pb) return pb - pa
      return diferenciaConciliacion(b) - diferenciaConciliacion(a)
    }
    if (ea === 'sobra') return diferenciaConciliacion(b) - diferenciaConciliacion(a)
    return 0
  })
}

const ORDEN_ESTADO_CONCILIACION: Record<EstadoConciliacion, number> = {
  falta: 0,
  sobra: 1,
  concilia: 2,
  'sin-datos': 3
}

/**
 * Los productos agrupados por departamento, en el orden en que se muestran.
 *
 * POR QUÉ AGRUPAR
 * ---------------
 * Una conciliación se cuenta en la góndola, y el recorrido de la góndola es por
 * departamento: LIMPIEZA, PANADERÍA, ABARROTES. Con las filas mezcladas por
 * gravedad, el evaluador iba y volvía por la tienda para llegar al mismo pasillo
 * dos veces. Con el departamento de arriba, camina una vez y cuenta todo lo que
 * hay en ese pasillo.
 *
 * DENTRO DE CADA GRUPO
 * -------------------
 * El orden de lectura de `ordenarConciliacion` se conserva: dentro del
 * departamento sigue mandando la gravedad, primero lo que más falta. El
 * departamento decide el pasillo, no borra el orden de urgencia.
 *
 * POR QUÉ ALFABÉTICO Y NO EL QUE DEVUELVE LA API
 * ---------------------------------------------
 * El `department.id` de la API (17 = LIMPIEZA) no se puede ordenar: son claves de
 * base de datos, no un criterio de recorrido. Y el nombre viene en mayúsculas y a
 * veces con acentos inconsistentes, así que se compara normalizado («ABARROTES» y
 * «Abarrotes» son el mismo grupo) pero se muestra tal como lo manda la API.
 *
 * Lo que no tiene departamento va al final, no al principio: si el dato falta, es
 * ruido de la fuente y no vale la pena que arranque la lista.
 */
export interface GrupoDepartamento<T> {
  departamento: string | null
  productos: T[]
}

export function agruparPorDepartamento<T extends ProductoConciliacion>(
  productos: T[],
  contraDato: ContraDatoConciliacion = 'SOH'
): GrupoDepartamento<T>[] {
  const ordenados = ordenarConciliacion(productos, contraDato)
  const grupos: GrupoDepartamento<T>[] = []
  const indice = new Map<string, GrupoDepartamento<T>>()
  // Clave del grupo sin departamento. Existe porque "el campo no vino" y "el campo
  // vino vacío" son el mismo pasillo para el evaluador, y sin esta clave cada fila
  // sin departamento abriría su propio grupo.
  const SIN_DEPARTAMENTO = '\0sin-departamento'
  for (const producto of ordenados) {
    const nombre = producto.departamento?.trim() || null
    // La clave va normalizada para que dos filas del mismo pasillo que difieren
    // solo en mayúsculas o acentos caigan en el mismo grupo.
    const clave = nombre ? claveOrden(nombre) : SIN_DEPARTAMENTO
    let grupo = indice.get(clave)
    if (!grupo) {
      grupo = { departamento: nombre, productos: [] }
      grupos.push(grupo)
      indice.set(clave, grupo)
    }
    grupo.productos.push(producto)
  }
  // Los grupos sí van en orden alfabético, no en el de aparición: la lista entra
  // ordenada por gravedad, así que el primer departamento que se ve sería el de la
  // pérdida más grande y el recorrido de la góndola quedaría decidedo por cuánto
  // falta y no por dónde está la mercadería.
  return grupos.sort((a, b) => {
    if (!a.departamento) return b.departamento ? 1 : 0
    if (!b.departamento) return -1
    return claveOrden(a.departamento) < claveOrden(b.departamento) ? -1 : 1
  })
}

/** Clave de comparación sin acentos, mayúsculas ni espacios: "LIMPIEZA" y "limpieza" son el mismo grupo. */
function claveOrden(valor: string): string {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/**
 * Un SKU cierra cuadrado: tiene las dos cantidades cargadas, no está marcado
 * "sin hablador" y lo contado coincide con el sistema.
 *
 * Vive en una función porque es a la vez la definición del contador "Match" de
 * la pantalla y la del numerador del Total de conciliación: si el contador
 * dijera una cosa y el porcentaje otra, no habría forma de saber cuál de los
 * dos está equivocado.
 */
export function esMatchConciliacion(p: ProductoConciliacion | null | undefined): boolean {
  return !esSinHablador(p) && conciliacionComparable(p) && p.fisica === p.teorica
}

/**
 * Total de conciliación: (Match / Total SKU) × 100.
 *
 * No es un promedio de los porcentajes de cada producto, es una cuenta de
 * filas: un SKU que descuadra por un centésimo le cuesta al total lo mismo que
 * otro que descuadra por mil unidades, y así lo pide el negocio.
 *
 * El denominador es TODO lo escaneado, no sólo lo comparable: una fila guardada
 * a medias no es un Match y hace bajar el total en vez de desaparecer del
 * cálculo (para eso ya está `conciliacionTotal`, que sí se define sólo sobre lo
 * comparable y que sigue mandando el veredicto del ítem).
 */
export function totalConciliacion(v: ValorConciliacion | null | undefined): number | null {
  const ps = v?.productos ?? []
  if (!ps.length) return null
  const match = ps.filter(esMatchConciliacion).length
  return Math.round((match / ps.length) * 10000) / 100
}

export function conciliacionTotal(v: ValorConciliacion | null | undefined): number | null {
  // Tasa de productos sin coincidir: (productos donde física ≠ teórica) / (total
  // escaneados con ambas cantidades) × 100. Por lo tanto 0% = todo concilia y
  // 100% = ningún producto coincide.
  //
  // Los marcados "sin hablador" entran en las dos mitades de la fracción aunque
  // no tengan precio físico: son No Match y sacarlos de acá habría hecho que un
  // producto sin etiqueta mejorara la tasa en vez de empeorarla.
  const ps = v?.productos ?? []
  const escaneados = ps.filter((p) => conciliacionComparable(p) || esSinHablador(p))
  if (!escaneados.length) return null
  const sinCoincidir = escaneados.filter((p) => esSinHablador(p) || p.fisica !== p.teorica).length
  return Math.round((sinCoincidir / escaneados.length) * 10000) / 100
}

/** Las cinco cubetas del desglose de SKU: entre todas suman TODO lo escaneado. */
export interface DesgloseSku {
  escaneados: number
  /** Cuadran: física = teórica. */
  concilan: number
  /** Física por debajo de la teórica. */
  faltantes: number
  /** Física por encima de la teórica. */
  sobrantes: number
  /** Teórica o física sin número (y no marcado como No Match). */
  sinDatos: number
  /** Marcado «sin hablador»: no hay precio en la góndola que comparar. */
  noMatch: number
}

/**
 * EL DESGLOSE DE SKU que muestra el detalle de la evaluación.
 *
 * Por qué existe: el desglose viejo contaba sólo faltantes y sobrantes
 * SOBRE EL TOTAL, y un SKU que cuadra caía en «faltante» (el signo de la
 * variación era '-' cuando la diferencia era cero) — con 100 escaneados
 * donde la mayoría cuadraba, la pantalla daba 84 con faltante + 16 con
 * sobrante = 100%, como si nada conciliara.
 *
 * Las cinco cubetas de acá suman TODO lo escaneado y salen de
 * `estadoConciliacion`, la MISMA función que usa el PDF: las dos vistas
 * dicen exactamente lo mismo.
 */
export function desgloseSku(productos: readonly ProductoConciliacion[]): DesgloseSku {
  const d: DesgloseSku = {
    escaneados: productos.length,
    concilan: 0,
    faltantes: 0,
    sobrantes: 0,
    sinDatos: 0,
    noMatch: 0
  }
  for (const p of productos) {
    if (esSinHablador(p)) {
      d.noMatch += 1
      continue
    }
    const estado = estadoConciliacion(p)
    if (estado === 'concilia') d.concilan += 1
    else if (estado === 'falta') d.faltantes += 1
    else if (estado === 'sobra') d.sobrantes += 1
    else d.sinDatos += 1
  }
  return d
}

/** Los decimales con los que se muestra y se compara un monto de conciliación. */
export const DECIMALES_PRECIO = 2

/**
 * Deja `n` con `decimales` decimales, **cortando**, no redondeando.
 *
 * Por qué cortar y no redondear
 * -----------------------------
 * El precio que se muestra tiene que ser el número con el que después se compara
 * la fila. Si dos precios que se leen `$2,56` se comparan como 2,564 contra 2,566,
 * la fila sale con descuadre de dos centavo-fracciones que ninguna de las dos
 * pantallas donde mira el evaluador muestra. Con redondeo pasa lo contrario y
 * peor: 2,564 se muestra `$2,56` y 2,566 se muestra `$2,57`, así que dos números
 * que en pantalla son distintos sí coinciden.
 *
 * Por qué no `Math.trunc(n * 100) / 100`
 * -------------------------------------
 * Porque `0.29 * 100` da `28.999999999999996` en la máquina y el trunc leería
 * `$0,28` de un `$0,29` que el sistema sí tiene. Primero se redondea a 6
 * decimales para matar ese error binario y después se corta el texto: el corte es
 * el que decide, el redondeo intermedio solo limpia.
 */
export function truncarDecimales(n: number, decimales = DECIMALES_PRECIO): number {
  if (!Number.isFinite(n) || Math.abs(n) >= 1e21) return n
  const [entero, cola] = n.toFixed(decimales + 4).split('.')
  const cortado = Number(`${entero}.${(cola ?? '').slice(0, decimales).padEnd(decimales, '0')}`)
  // Un `-0.004` se corta a cero, y el cero se devuelve sin signo: si no, el
  // formateador lo imprime como `$-0,00`.
  return cortado === 0 ? 0 : cortado
}

const recortar = (n: number | null | undefined): number | null | undefined =>
  typeof n === 'number' && Number.isFinite(n) ? truncarDecimales(n) : n

/**
 * Los productos con el número con el que se los va a mirar y comparar.
 *
 * Solo cambia algo en la conciliación por precio. El conteo de unidades es entero
 * por naturaleza y cortarlo no tiene sentido. En precio, en cambio, el sistema y
 * el hablador guardan floats y el evaluador los mira con dos decimales: si tras
 * cortar los dos dan el mismo número, para él concilia, y por eso tampoco puede
 * salir con descuadre. Un descuadre de una fracción de centavo no se ve en
 * ninguna parte y manda a buscar mercadería que sí está en la góndola.
 *
 * Se aplica una sola vez, arriba de todo, para que el mismo número alimente el
 * texto de la pantalla, el porcentaje, el orden de lectura, los totales y el PDF.
 * Si se hiciera dentro de `estadoConciliacion` y `conciliacionPorcentaje` por
 * separado, cada uno tendría que acordarse del `contra_dato` y alguno se olvidaría.
 */
export function productosParaConciliar<T extends ProductoConciliacion>(
  productos: T[] | null | undefined,
  contraDato: ContraDatoConciliacion = 'SOH'
): T[] {
  const ps = productos ?? []
  if (contraDato !== 'FINAL_BASE') return ps
  return ps.map((p) => ({ ...p, teorica: recortar(p.teorica), fisica: recortar(p.fisica) }))
}

/** Formatea el precio base final (pricing.finalBase) del sistema para mostrarlo en conciliación. */
export function formatearPrecioBase(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  return `$${new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(truncarDecimales(n))}`
}

/** Formatea el PVP del producto (finalBase + finalTax) para mostrarlo en conciliación. */
export function formatearPrecioVenta(p: { finalBase?: number | null; finalTax?: number | null } | null | undefined): string {
  return formatearPrecioBase(precioVentaPvp(p))
}

/**
 * Montos de conciliación, en el formato que pide el informe: `USD1.801,09`.
 *
 * A diferencia de `formatearPrecioBase`, que sirve para el precio base de un
 * producto suelto, acá el número es un total de plata perdida y va con la sigla de
 * la moneda explícita: en el PDF lo lee gente de otras áreas y un `$` suelto se
 * confunde con el signo de los pesos de otro país.
 */
export function formatearMontoPerdida(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  return `USD${new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(truncarDecimales(n))}`
}

/** Formatea la última sincronización (lastSync) del sistema; vuelve el texto crudo si no es una fecha válida. */
export function formatearLastSync(fecha: string | null | undefined): string {
  if (!fecha) return '—'
  const d = new Date(fecha)
  if (Number.isNaN(d.getTime())) return fecha
  return d.toLocaleString('es-VE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/**
 * ¿Una opción del checklist está cumplida? Con doble check requiere las dos
 * marcas («existe» y «correcto»); sin doble check basta la de siempre. Para
 * opciones de tipo RANGO exige además un valor numérico mayor o igual al mínimo
 * aceptable.
 *
 * `estado_permiso` es el estado del permiso de sucursal contra la fecha de hoy
 * (`EstadoPermiso` de `types.ts`; se declara acá como `string` porque este
 * módulo no importa nada a propósito). Un permiso VENCIDO nunca cumple, aunque
 * el evaluador confirme que el documento está en la tienda: la vigencia la
 * decide la fecha, no la marca.
 */
export function opcionCumplida(
  o: { tipo_respuesta?: 'CHECK' | 'RANGO'; minimo?: number; estado_permiso?: string },
  valor: ValorChecklist | null | undefined,
  id: string
): boolean {
  if (!checkMarcado(valor, id)) return false
  // Un permiso VENCIDO no cuenta como cumplido aunque el evaluador confirme su
  // presencia en la tienda: la vigencia la decide la fecha, no la marca. El
  // check sirve para evidenciar que el documento está, no para renovarlo.
  if (o.estado_permiso === 'VENCIDO') return false
  if (o.tipo_respuesta === 'RANGO') {
    const val = (valor?.valores ?? {})[id]
    return typeof val === 'number' && typeof o.minimo === 'number' && val >= o.minimo
  }
  return true
}

export function valorBinario(item: { tipo: string; opciones?: string[] | { id: string; tipo_respuesta?: 'CHECK' | 'RANGO'; minimo?: number }[] | null }, valor: unknown): boolean | null {
  if (item.tipo === 'CONTENEDOR') return null
  if (item.tipo === 'CUMPLE_NO_CUMPLE') {
    const v = valor as ValorCumple | null
    if (v?.informativo) return null
    return typeof v?.value === 'boolean' ? v.value : null
  }
  if (item.tipo === 'CONCILIACION') {
    const v = valor as ValorConciliacion | null
    if (v?.informativo) return null
    const ps = v?.productos ?? []
    if (!ps.length) return null
    // Un producto sin hablador es un descuadre deliberado: no hay precio en la
    // góndola que cuadre con el sistema, así que el ítem no puede cumplir. Va
    // antes que la revisión de "ambas cantidades" porque esa fila nunca las va a
    // tener (no hay etiqueta de la que leer el precio) y quedaría saltada.
    if (ps.some(esSinHablador)) return false
    for (const p of ps) {
      if (!conciliacionComparable(p)) return null
      if (p.fisica !== p.teorica) return false
    }
    return true
  }
if (item.tipo === 'CHECKLIST') {
    const v = valor as ValorChecklist | null
    const opts = ((item.opciones ?? []) as { id: string; tipo_respuesta?: 'CHECK' | 'RANGO'; minimo?: number }[]).filter((o) => !(v?.informativos ?? []).includes(o.id))
    // Con doble check el evaluador puede marcar sólo la presencia («existe») y
    // ninguna validación: eso ya es respuesta (no cumple), no ítem sin responder.
    const hayMarca = (v?.selected ?? []).length > 0 || (v?.existe ?? []).length > 0
    if (!opts.length || !hayMarca) return null
    return opts.every((o) => opcionCumplida(o, v, o.id))
  }
  if (item.tipo === 'LISTA_COLABORADORES') {
    const v = valor as ValorListaColaboradores | null
    if (v?.informativo) return null
    const aplican = colaboradoresQueCuentan(v?.colaboradores)
    if (!aplican.length) return null
    const opts = (item.opciones ?? []) as { id: string }[]
    if (!opts.length) return null
    const checksAplicables = aplican.flatMap((c) =>
      opts.filter((o) => !(c.noAplica ?? []).includes(o.id)).map((o) => (c.selected ?? []).includes(o.id))
    )
    if (!checksAplicables.length) return null
    return checksAplicables.every(Boolean)
  }
  if (item.tipo === 'UNIDAD_CHECKLIST') {
    const v = valor as ValorUnidadChecklist | null
    if (v?.informativo) return null
    const unidades = v?.unidades ?? []
    if (!unidades.length) return null
    const opts = (item.opciones ?? []) as { id: string }[]
    if (!opts.length) return null
    // Una unidad con todos sus puntos «no aplica» no tiene nada que cumplir:
    // no entra en el veredicto del ítem. Si TODAS son así, el ítem entero no
    // puntúa (queda fuera del score, igual que un CHECKLIST todo «no aplica»).
    const enCuenta = unidades.filter((u) => opcionesAplicablesUnidad(u, opts).length > 0)
    if (!enCuenta.length) return null
    return enCuenta.every((u) => unidadCumple(u, opts))
  }
  if (item.tipo === 'PLANO_XY') {
    const v = valor as ValorPlano | null
    if (v?.informativo) return null
    // Sin pines con veredicto no hay veredicto del ítem. Con pines marcados, cumple
    // solo si ninguno quedó en "no cumple" (el puntaje fino va en proporcionPlano).
    const marcados = puntosMarcadosPlano(v)
    if (!marcados.length) return null
    return marcados.every((p) => p.cumple === true)
  }
  return null
}

/**
 * ¿El CHECKLIST quedó sin nada que marcar porque su lista sale de los permisos
 * y la tienda hoy no tiene ninguno activo?
 *
 * No es una respuesta que falte: es una pregunta sin pregunta. Dejarla como
 * pendiente clavaba la evaluación —un ítem obligatorio sin ninguna forma de
 * satisfacerlo— tanto en la tienda que nunca cargó permisos como en el equipo
 * sin conexión cuyo catálogo todavía no los trajo.
 */
function sinOpcionesQueMarcar(item: {
  tipo: string
  permisos_sucursal?: string | null
  opciones?: { id: string }[] | string[] | null
}): boolean {
  return item.tipo === 'CHECKLIST' && !!item.permisos_sucursal && !(item.opciones?.length)
}

/**
 * ¿La respuesta guardada de un ítem está vacía? (la clave existe pero sin contenido
 * real: un checklist sin marcar, una conciliación sin productos, un cumple/no cumple
 * sin veredicto…). Los editores lo usan para el aviso de "obligatorio para enviar".
 */
export function estaVacioItem(
  item: { tipo: string; repetible?: boolean | null; permisos_sucursal?: string | null; opciones?: { id: string }[] | string[] | null },
  valor: unknown
): boolean {
  switch (item.tipo) {
    case 'CUMPLE_NO_CUMPLE':
      return (valor as ValorCumple | null)?.value !== true && (valor as ValorCumple | null)?.value !== false
    case 'CHECKLIST': {
      // Sin permisos activos no hay nada que tildar: no se puede quedar vacío.
      if (sinOpcionesQueMarcar(item)) return false
      const vc = valor as ValorChecklist | null
      // Con doble check basta con haber marcado la presencia para no estar vacío:
      // el evaluador ya respondió (aunque no puntúe) y no debe rellenar nada más.
      return !vc?.selected?.length && !vc?.existe?.length
    }
    case 'CONCILIACION': {
      const ps = (valor as ValorConciliacion | null)?.productos ?? []
      // Un producto marcado "sin hablador" se completa sin precio: no hay
      // etiqueta de la que leerlo, y exigirlo dejaba el ítem bloqueado en
      // "Obligatorio para enviar" sin que el evaluador pudiera arreglarlo.
      return ps.length === 0 || ps.some((p) => !p.sku.trim() || (!esSinHablador(p) && (p.teorica == null || p.fisica == null)))
    }
    case 'LISTA_COLABORADORES':
      return !((valor as ValorListaColaboradores | null)?.colaboradores?.length)
    case 'UNIDAD_CHECKLIST': {
      const unids = (valor as ValorUnidadChecklist | null)?.unidades ?? []
      if (item.repetible === false) {
        // Carga única: vacío hasta marcar al menos un requerimiento (con doble
        // check alcanza con la marca de presencia). Un punto marcado «no aplica»
        // también es una respuesta: si no, el evaluador que descarta todos los
        // puntos seguía viendo «Obligatorio para enviar» sin nada que marcar.
        const u = unids[0]
        return unids.length === 0 || (!u?.selected?.length && !u?.existe?.length && !u?.informativos?.length)
      }
      return !unids.length
    }
    case 'PLANO_XY':
      // Vacío hasta que haya al menos un pin con veredicto (los pines sin marcar no cuentan).
      return !puntosMarcadosPlano(valor as ValorPlano | null).length
    default:
      return false
  }
}

/**
 * ¿El ítem tiene una respuesta real? Es lo que usan los contadores de avance: que
 * exista la clave NO alcanza, una respuesta vacía no cuenta como respondida (si no,
 * abrir y tocar un ítem sin contestar lo dejaba marcado y el módulo arrancaba en
 * 1/N con el checklist en blanco). Un ítem marcado como No aplica SÍ cuenta: el
 * evaluador indicó que no corresponde y se excluye del puntaje.
 */
export function tieneRespuesta(
  item: { tipo: string; repetible?: boolean | null; permisos_sucursal?: string | null; opciones?: { id: string }[] | string[] | null },
  valor: unknown
): boolean {
  if (valor == null) {
    // Un CHECKLIST de permisos sin lista que revisar ya está respondido: no hay
    // nada que marcar y contarlo como pendiente dejaba el avance a mitad de
    // camino sin que el evaluador pudiera hacer nada al respecto.
    return sinOpcionesQueMarcar(item)
  }
  if ((valor as { informativo?: boolean }).informativo === true) return true
  return !estaVacioItem(item, valor)
}

/**
 * Proporción de puntos cumplidos de un CHECKLIST cuya configuración reparte la
 * puntuación entre sus opciones (todas con `puntos` definidos y > 0).
 * Devuelve 0..1 (fracción de puntos obtenidos) o null cuando no aplica el modo
 * proporcional o la respuesta no es puntuable.
 */
export function proporcionChecklist(
  item: { tipo?: string; opciones?: string[] | { id: string; puntos?: number }[] | null },
  valor: unknown
): number | null {
  const v = valor as ValorChecklist | null
  const opts = ((item.opciones ?? []) as { id: string; puntos?: number; tipo_respuesta?: 'CHECK' | 'RANGO'; minimo?: number }[])
  if (!opts.length) return null
  const informativos = v?.informativos ?? []
  const relevantes = opts.filter((o) => !informativos.includes(o.id))
  if (!relevantes.length) return null
  // Solo entra en modo proporcional si TODAS las opciones relevantes tienen puntos.
  if (relevantes.some((o) => typeof o.puntos !== 'number' || !(o.puntos > 0))) return null
  // Con doble check, marcar sólo la presencia («existe») ya es respuesta: el ítem
  // entra en el cálculo y puntúa 0 hasta que el evaluador valide.
  const hayMarca = relevantes.some(
    (o) => (v?.selected ?? []).includes(o.id) || (v?.existe ?? []).includes(o.id)
  )
  if (!hayMarca) return null // sin respuesta → excluido del cálculo
  const total = relevantes.reduce((a, o) => a + (o.puntos ?? 0), 0)
  if (!(total > 0)) return null
  const obtenido = relevantes.filter((o) => opcionCumplida(o, v, o.id)).reduce((a, o) => a + (o.puntos ?? 0), 0)
  return Math.min(1, obtenido / total)
}

/**
 * Proporción 0..1 de un ítem LISTA_COLABORADORES.
 *
 * VA POR TRABAJADOR, NO POR CHECK
 * -------------------------------
 * El puntaje del ítem se reparte entre la gente que se evaluó, así que a un ítem
 * de veinte puntos con ochenta trabajadores en la lista no puede pesarle lo mismo
 * que con dos. Antes era todo o nada: un solo trabajador sin uniforme se comía
 * los veinte puntos del módulo, y eso no mide nada — con ochenta personas en la
 * tienda el ítem era invencible. Con esto, 30 revisados de los cuales 15 quedan
 * completos dan 15/30 = 0.5, y el ítem de veinte puntos aporta diez.
 *
 * El corte por trabajador y no por check es a propósito: el requisito es de la
 * persona, no del requisito. Una persona que tiene cinco de seis no vale medio
 * trabajador, vale uno con una falla, y esa falla es la que después se le carga a
 * su responsable.
 *
 * Los que no se revisaron no entran en el denominador (ver `colaboradoresQueCuentan`):
 * si no hay ni un trabajador revisado, no hay proporción y el ítem no puntúa.
 *
 * PUNTOS POR CHECK (modo proporcional)
 * ------------------------------------
 * Cuando TODOS los checks del ítem tienen puntos (> 0), el corte binario deja de
 * aplicar y cada trabajador aporta la fracción de sus propios puntos: los
 * obtenidos sobre los aplicables (los «no aplica» de esa persona quedan fuera del
 * denominador). El ítem es el promedio de esas fracciones, así que cada
 * trabajador sigue pesando lo mismo —lo que cambia es que adentro de cada uno un
 * check de cinco puntos mueve más la aguja que uno de un punto—.
 *
 * Es el mismo contrato que ya tenía el CHECKLIST con puntos
 * (`proporcionChecklist`): el modo proporcional es óptimo por ítem y sólo entra
 * si la configuración permite pesar todos los checks. Si un solo check queda sin
 * puntos no hay cómo compararlo con los demás y el ítem vuelve al corte de
 * siempre: completo entero, incompleto cero.
 */
export function proporcionListaColaboradores(
  valor: ValorListaColaboradores | null | undefined,
  opciones: { id: string; puntos?: number }[] | null | undefined
): number | null {
  if (valor?.informativo) return null
  const opts = (opciones ?? []) as { id: string; puntos?: number }[]
  if (!opts.length) return null
  const cuentan = colaboradoresQueCuentan(valor?.colaboradores).filter(
    (c) => opcionesAplicablesColaborador(c, opts).length > 0
  )
  if (!cuentan.length) return null
  const conPuntos = opts.every((o) => typeof o.puntos === 'number' && o.puntos > 0)
  if (conPuntos) {
    const fracciones = cuentan.map((c) => {
      const aplicables = opcionesAplicablesColaborador(c, opts)
      const posible = aplicables.reduce((a, o) => a + (o.puntos ?? 0), 0)
      const obtenido = aplicables
        .filter((o) => (c.selected ?? []).includes(o.id))
        .reduce((a, o) => a + (o.puntos ?? 0), 0)
      return posible > 0 ? Math.min(1, obtenido / posible) : 0
    })
    return fracciones.reduce((a, f) => a + f, 0) / fracciones.length
  }
  return cuentan.filter((c) => colaboradorCumple(c, opts)).length / cuentan.length
}

/** Proporción 0..1 de cumplimiento de un ítem (1 = cumple, 0 = no cumple, parcial para CHECKLIST con puntos, LISTA_COLABORADORES por trabajador y PLANO_XY por pines). null = no puntuable. */
export function proporcionItem(
  item: { tipo: string; opciones?: string[] | { id: string; puntos?: number }[] | null },
  valor: unknown
): number | null {
  if (item.tipo === 'CHECKLIST') {
    const p = proporcionChecklist(item, valor)
    if (p !== null) return p
  }
  if (item.tipo === 'LISTA_COLABORADORES') {
    const p = proporcionListaColaboradores(valor as ValorListaColaboradores | null, item.opciones as { id: string; puntos?: number }[])
    if (p !== null) return p
  }
  if (item.tipo === 'PLANO_XY') {
    const p = proporcionPlano(valor as ValorPlano | null)
    if (p !== null) return p
  }
  const b = valorBinario(item, valor)
  return b === null ? null : b ? 1 : 0
}

/** Suma de proporciones y cantidad de ítems puntuables de una lista de respuestas. */
export function itemsProporcion(vals: { item: { tipo: string; opciones?: string[] | { id: string; puntos?: number }[] | null }; valor: unknown }[]): { ok: number; total: number } {
  const props = vals.map((v) => proporcionItem(v.item, v.valor)).filter((x): x is number => x !== null)
  return { ok: props.reduce((a, b) => a + b, 0), total: props.length }
}

/**
 * ¿El evaluador marcó que esto no aplica? Las respuestas existentes guardan esta
 * marca en el campo legado `informativo`; en los CHECKLIST se guarda por opción
 * (`informativos`), así que el ítem entero queda excluido solo cuando TODAS sus
 * opciones están marcadas No aplica. En los UNIDAD_CHECKLIST el «no aplica» es
 * por unidad: el ítem entero queda excluido cuando todas sus unidades tienen
 * todos sus puntos marcados «no aplica».
 *
 * Va aparte de "sin veredicto": No aplica es una respuesta deliberada, mientras
 * que lo no puntuable es que todavía no se contestó.
 */
export function esNoAplica(
  item: { tipo: string; opciones?: string[] | { id: string }[] | null },
  valor: unknown
): boolean {
  if ((valor as { informativo?: boolean } | null)?.informativo === true) return true
  const opts = (item.opciones ?? []) as { id: string }[]
  if (item.tipo === 'CHECKLIST') {
    const informativos = new Set((valor as ValorChecklist | null)?.informativos ?? [])
    return opts.length > 0 && opts.every((o) => informativos.has(o.id))
  }
  if (item.tipo === 'UNIDAD_CHECKLIST') {
    // El «no aplica» es por unidad: el ítem entero queda excluido sólo cuando
    // TODAS sus unidades tienen TODOS sus puntos marcados «no aplica».
    if (!opts.length) return false
    const unidades = (valor as ValorUnidadChecklist | null)?.unidades ?? []
    if (!unidades.length) return false
    return unidades.every((u) => opcionesAplicablesUnidad(u, opts).length === 0)
  }
  return false
}

/**
 * Veredicto de una respuesta, para el filtro del detalle: `cumple` llegó al 100%,
 * `no-cumple` puntúa pero le falta algo, `no-aplica` el evaluador lo excluyó del
 * puntaje, `sin-veredicto` no hay veredicto (sin marcar o sin datos puntuables). Es
 * el mismo `proporcionItem` que calcula el puntaje, así que el filtro nunca puede
 * contradecir al tablero: un checklist con un check sin tildar es `no-cumple`
 * porque lo no tildado es justamente lo que falta. Los contenedores no son nunca
 * puntuables.
 */
export type VeredictoItem = 'cumple' | 'no-cumple' | 'no-aplica' | 'sin-veredicto'

export function veredictoItem(
  item: { tipo: string; opciones?: string[] | { id: string; puntos?: number }[] | null },
  valor: unknown
): VeredictoItem {
  if (item.tipo === 'CONTENEDOR') return 'sin-veredicto'
  if (esNoAplica(item, valor)) return 'no-aplica'
  const p = proporcionItem(item, valor)
  if (p === null) return 'sin-veredicto'
  return p >= 1 ? 'cumple' : 'no-cumple'
}

export interface AcumuladoResponsable {
  responsable: string
  puntos: number
}

export interface ValorResponsable {
  responsable: string
  /** Cantidad de ítems ponderados en los que participa. */
  items: number
  /** Puntos posibles: reparto del valor de cada ítem entre quienes participan (peso del ítem ÷ nº de responsables del ítem). El 100% propio del responsable. */
  posible: number
  /** Puntos logrados en la evaluación (posible × proporción del ítem por cada muestra respondida). */
  logrado: number
  /** Logrado / posible × 100. null si no tiene puntos posibles. */
  porciento: number | null
}

/**
 * Responsables de un check: la lista `responsables` (admite varios) unida al campo
 * `responsable` de las opciones guardadas antes del cambio. Sin repetidos ni vacíos.
 */
export function responsablesDeOpcion(
  opcion: { responsable?: string | null; responsables?: string[] | null } | null | undefined
): string[] {
  if (!opcion) return []
  const base = [...(opcion.responsables ?? []), opcion.responsable ?? '']
  return [...new Set(base.map((x) => (x ?? '').trim()).filter(Boolean))]
}

/** Responsables que participan en un ítem: los que están asignados a sus checks (opciones); si ningún check tiene responsable, la lista del ítem. */
function responsablesDelItem(item: { opciones?: string[] | { id?: string; responsable?: string }[] | null; responsables?: string[] | null }): string[] {
  const porOpciones = ((item.opciones ?? []) as { responsable?: string; responsables?: string[] }[]).flatMap((o) => responsablesDeOpcion(o))
  const base = porOpciones.length ? porOpciones : item.responsables ?? []
  return [...new Set(base.map((x) => x.trim()).filter(Boolean))]
}

/** ¿El valor trae la selección nueva de responsables del evaluador (por ítem o por check)? Su ausencia = comportamiento legado retrocompatible. También detecta la selección guardada por cada colaborador en LISTA_COLABORADORES. */
export function tieneSeleccionResponsables(valor: unknown): boolean {
  if (!valor || typeof valor !== 'object') return false
  const v = valor as Record<string, unknown>
  if (
    Array.isArray(v.responsables) ||
    (v.responsablesPorOpcion != null && typeof v.responsablesPorOpcion === 'object') ||
    'responsablesGerente' in v
  ) {
    return true
  }
  // LISTA_COLABORADORES: la selección por check puede vivir en cada colaborador.
  if (Array.isArray(v.colaboradores)) {
    return (v.colaboradores as unknown[]).some(
      (c) => c != null && typeof c === 'object' && (c as { responsablesPorOpcion?: unknown }).responsablesPorOpcion != null
    )
  }
  return false
}

/** Selección de responsables por ítem (modo binario) guardada en el valor. */
function getRespArray(valor: unknown): string[] {
  const v = valor as { responsables?: unknown } | null
  return Array.isArray(v?.responsables) ? v.responsables : []
}

type OpcionScoring = { id?: string; puntos?: number; tipo_respuesta?: 'CHECK' | 'RANGO'; minimo?: number; responsable?: string | null; responsables?: string[] | null }

/** ¿Un check puntúa (está cumplido) según el tipo de ítem y el valor? LISTA/UNIDAD exigen que TODAS sus filas lo tengan marcado. null = sin filas puntuables (saltar). */
function puntoCumplido(tipo: string | undefined, o: OpcionScoring, valor: unknown): boolean | null {
  if (tipo === 'CHECKLIST') return opcionCumplida(o, valor as ValorChecklist, o.id ?? '')
  if (tipo === 'LISTA_COLABORADORES') {
    const v = valor as ValorListaColaboradores | null
    const aplican = colaboradoresQueCuentan(v?.colaboradores).filter((c) => !(c.noAplica ?? []).includes(o.id ?? ''))
    if (!aplican.length) return null
    return aplican.every((c) => (c.selected ?? []).includes(o.id ?? ''))
  }
  if (tipo === 'UNIDAD_CHECKLIST') {
    const v = valor as ValorUnidadChecklist | null
    const unids = v?.unidades ?? []
    if (!unids.length) return null
    // Sólo cuentan las unidades donde el punto aplica: si en todas está
    // marcado «no aplica», el punto no puntúa (igual que en el listado de
    // trabajadores).
    const aplican = unids.filter((u) => !(u.informativos ?? []).includes(o.id ?? ''))
    if (!aplican.length) return null
    return aplican.every((u) => checkMarcado(u, o.id ?? ''))
  }
  return null
}

type Contribucion = Map<string, { pos: number; log: number }>

/** Opciones de un ítem con el texto que las acompaña, para poder nombrar las fallas. */
type OpcionConTexto = OpcionScoring & { etiqueta?: string | null }

/**
 * A quién se le atribuye la falla de un check concreto.
 *
 * Es la MISMA resolución que usa `incumplimientosPorResponsable` para contar, y se
 * extrajo aparte por una razón concreta: el modal de "qué salió mal" y el contador
 * de fallas tienen que decir exactamente lo mismo. Si cada uno resuelve la
 * selección por su cuenta, el modal puede mostrar un check que el contador no
 * contó, o al revés, y ahí el detalle deja de servir.
 */
function responsablesDeFalla(
  it: { tipo?: string; opciones?: unknown; responsables?: string[] | null },
  o: { id?: string; responsable?: string | null; responsables?: string[] | null },
  record: Record<string, string[]> | null,
  gerente: string | null
): string[] {
  if (record) {
    const sel = o.id ? record[o.id] : undefined
    if (sel?.length) return sel
    if (gerente) return [gerente]
  }
  const conf = o.id ? responsablesDeOpcion(o) : []
  return conf.length ? conf : responsablesDelItem(it as ItemRespLigero)
}

/**
 * Contribución de un ítem respondido con la selección nueva de responsables de
 * las FALLAS (puntos incumplidos):
 * - Los checks CUMPLIDOS se reparten en modo legado: cada responsable configurado
 *   del check recibe su parte del peso del check (logrado = parte).
 * - Cada check INCUMPLIDO es absorbido por los responsables elegidos para él:
 *   cada elegido carga el punto completo como posible sin logrado (la pérdida del
 *   punto se atribuye a ellos; elegir varios puede superar el 100% del módulo).
 *   Sin selección → gerente (responsablesGerente); sin gerente → el peso se
 *   reparte entre los responsables configurados del check (legado).
 * - CUMPLE_NO_CUMPLE y CONCILIACION: ítem cumplido → reparto legado; ítem
 *   incumplido (value=false / desconciliado) → misma lógica de absorción a nivel
 *   del ítem completo.
 */
function contribucionNueva(it: ItemRespLigero, P: number, valor: unknown): Contribucion {
  const res = new Map<string, { pos: number; log: number }>()
  const v = valor as { responsables?: string[]; responsablesPorOpcion?: Record<string, string[]>; responsablesGerente?: string | null }
  const add = (r: string, pos: number, log: number) => {
    const x = (r ?? '').trim()
    if (!x) return
    const a = res.get(x) ?? { pos: 0, log: 0 }
    a.pos += pos
    a.log += log
    res.set(x, a)
  }
  const gerente = typeof v.responsablesGerente === 'string' && v.responsablesGerente ? v.responsablesGerente : null

  const esChecklist = it.tipo === 'CHECKLIST' || it.tipo === 'LISTA_COLABORADORES' || it.tipo === 'UNIDAD_CHECKLIST'
  const record = esChecklist && v.responsablesPorOpcion != null && typeof v.responsablesPorOpcion === 'object' && !Array.isArray(v.responsablesPorOpcion) ? v.responsablesPorOpcion : null

  if (esChecklist) {
    const opts = ((it.opciones ?? []) as OpcionScoring[]).filter((o) => o.id)
    const informativos = ((valor as ValorChecklist | null)?.informativos) ?? []
    const relevantes = opts.filter((o) => o.id && !informativos.includes(o.id as string))
    if (!relevantes.length) return res
    const conPuntos = relevantes.every((o) => typeof o.puntos === 'number' && (o.puntos as number) > 0)
    const totalPuntos = conPuntos ? relevantes.reduce((a, o) => a + ((o.puntos as number) ?? 0), 0) : 0
    for (const o of relevantes) {
      const cumple = puntoCumplido(it.tipo, o, valor)
      if (cumple === null) continue // sin filas puntuables: el punto no aplica
      // Peso del check: P × puntos/total si el ítem reparte por puntos; si no, reparto igual entre checks relevantes.
      const peso = conPuntos && totalPuntos > 0 ? redondear3((P * ((o.puntos as number) ?? 0)) / totalPuntos) : redondear3(P / relevantes.length)
      const conf = o.id ? responsablesDeOpcion(o) : []
      const rs = conf.length ? conf : responsablesDelItem(it)
      if (!rs.length) continue
      if (cumple) {
        // Punto cumplido → reparto legado: cada responsable configurado del check recibe su parte completa.
        const parte = redondear3(peso / rs.length)
        for (const r of rs) add(r, parte, parte)
      } else if (it.tipo === 'LISTA_COLABORADORES') {
        // Punto incumplido del listado de trabajadores: con selección por trabajador,
        // cada trabajador que NO marcó el punto absorbe la falla con SUS responsables
        // elegidos (o la selección antigua del ítem, o el gerente, o legado). Sin esa
        // selección (legado) la falla del punto completo se absorbe una sola vez.
        const vLista = valor as ValorListaColaboradores | null
        const aplican = colaboradoresQueCuentan(vLista?.colaboradores)
        const modoPorTrabajador = aplican.some((c) => c.responsablesPorOpcion)
        if (modoPorTrabajador) {
          for (const c of aplican) {
            if ((c.selected ?? []).includes(o.id as string)) continue
            const sel = c.responsablesPorOpcion?.[o.id as string] ?? record?.[o.id as string] ?? []
            if (sel.length) {
              for (const r of sel) add(r, peso, 0)
            } else if (gerente) {
              add(gerente, peso, 0)
            } else {
              const parte = redondear3(peso / rs.length)
              for (const r of rs) add(r, parte, 0)
            }
          }
        } else {
          const sel = o.id ? (record?.[o.id] ?? []) : []
          if (sel.length) {
            for (const r of sel) add(r, peso, 0)
          } else if (gerente) {
            add(gerente, peso, 0)
          } else {
            const parte = redondear3(peso / rs.length)
            for (const r of rs) add(r, parte, 0)
          }
        }
      } else {
        // Punto incumplido → la selección del evaluador absorbe la falla (posible sin logrado).
        const sel = o.id ? (record?.[o.id] ?? []) : []
        if (sel.length) {
          for (const r of sel) add(r, peso, 0)
        } else if (gerente) {
          add(gerente, peso, 0)
        } else {
          const parte = redondear3(peso / rs.length)
          for (const r of rs) add(r, parte, 0)
        }
      }
    }
    return res
  }

  // PLANO_XY: el peso del ítem se reparte entre los pines con veredicto. La parte
  // cumplida se reparte entre los responsables configurados; la fallada la absorbe la
  // selección del evaluador (o el gerente) como posible sin logrado. Los pines sin
  // veredicto no cuentan: no son una respuesta.
  if (it.tipo === 'PLANO_XY') {
    const prop = proporcionPlano(valor as ValorPlano | null)
    if (prop === null) return res
    const rsItem = responsablesDelItem(it)
    const cumple = redondear3(P * prop)
    const falla = redondear3(P - cumple)
    if (cumple > 0 && rsItem.length) {
      const parte = redondear3(cumple / rsItem.length)
      for (const r of rsItem) add(r, parte, parte)
    }
    if (falla > 0) {
      const sel = getRespArray(valor)
      if (sel.length) {
        for (const r of sel) add(r, falla, 0)
      } else if (gerente) {
        add(gerente, falla, 0)
      } else if (rsItem.length) {
        const parte = redondear3(falla / rsItem.length)
        for (const r of rsItem) add(r, parte, 0)
      }
    }
    return res
  }

  // CUMPLE_NO_CUMPLE / CONCILIACION: ítem binario (no usa opciones).
  const b = valorBinario({ tipo: it.tipo ?? '' }, valor)
  if (b === null) return res
  const rsItem = responsablesDelItem(it)
  if (b) {
    // Cumple → reparto legado del ítem completo entre todos sus responsables.
    if (!rsItem.length) return res
    const parte = redondear3(P / rsItem.length)
    for (const r of rsItem) add(r, parte, parte)
  } else {
    // No cumple → la selección del evaluador absorbe el punto fallado del ítem.
    const sel = getRespArray(valor)
    if (sel.length) {
      for (const r of sel) add(r, P, 0)
    } else if (gerente) {
      add(gerente, P, 0)
    } else {
      if (!rsItem.length) return res
      const parte = redondear3(P / rsItem.length)
      for (const r of rsItem) add(r, parte, 0)
    }
  }
  return res
}

export type ItemRespLigero = {
  id?: string
  tipo?: string
  puntaje?: number | null
  opciones?: string[] | { id?: string; responsable?: string; responsables?: string[] }[] | null
  responsables?: string[] | null
}

/**
 * Valor (ponderación) de cada responsable según su participación:
 * cada ítem con peso reparte su puntaje en partes iguales entre los responsables
 * que participan en él (sus checks), de modo que la suma de «posible» de todos los
 * responsables reconstruye los puntos del módulo (100% distribuido). Con `respuestas`
 * además calcula lo logrado por responsable en la evaluación y su porcentaje propio.
 */
export function valorPorResponsable(items: ItemRespLigero[], respuestas?: { item_id: string; instancia_id?: string | null; valor: unknown }[]): ValorResponsable[] {
  const muestrasPorItem = new Map<string, unknown[]>()
  if (respuestas) {
    for (const r of respuestas) {
      const arr = muestrasPorItem.get(r.item_id) ?? []
      arr.push(r.valor)
      muestrasPorItem.set(r.item_id, arr)
    }
  }

  const acum = new Map<string, { items: number; posible: number; logrado: number }>()
  const sumar = (responsable: string, items: number, posible: number, logrado: number) => {
    const a = acum.get(responsable) ?? { items: 0, posible: 0, logrado: 0 }
    a.items += items
    a.posible += posible
    a.logrado += logrado
    acum.set(responsable, a)
  }

  for (const it of items) {
    if (!it?.id || it.tipo === 'CONTENEDOR') continue
    const P = pesoItem(it)
    if (!(P > 0)) continue
    const muestras = muestrasPorItem.get(it.id) ?? []

    // Modelo nuevo: el evaluador respondió con selección de responsables de
    // fallas (por check o por ítem). Cada check INCUMPLIDO es absorbido por los
    // elegidos (o el gerente); los checks cumplidos se reparten en legado.
    if (muestras.some((m) => tieneSeleccionResponsables(m))) {
      const porResp = new Map<string, { pos: number; log: number }>()
      const sumarM = (r: string, pos: number, log: number) => {
        const a = porResp.get(r) ?? { pos: 0, log: 0 }
        a.pos += pos
        a.log += log
        porResp.set(r, a)
      }
      for (const valor of muestras) {
        if (tieneSeleccionResponsables(valor)) {
          const contrib = contribucionNueva(it, P, valor)
          for (const [r, a] of contrib) sumarM(r, a.pos, a.log)
        } else {
          // Muestra legada dentro de un ítem con selección: reparto original.
          const rs = responsablesDelItem(it)
          if (!rs.length) continue
          const share = redondear3(P / rs.length)
          const prop = proporcionItem(it as { tipo: string }, valor)
          if (prop == null) continue
          for (const r of rs) sumarM(r, share, share * prop)
        }
      }
      for (const [r, a] of porResp) {
        if (a.pos > 0 || a.log > 0) sumar(r, 1, a.pos, a.log)
      }
      continue
    }

    // Legado: comportamiento original intacto.
    const rs = responsablesDelItem(it)
    if (!rs.length) continue
    const share = redondear3(P / rs.length)
    for (const r of rs) {
      if (!muestras.length) {
        sumar(r, 1, share, 0)
        continue
      }
      let posibleM = 0
      let logradoM = 0
      for (const valor of muestras) {
        const prop = proporcionItem(it as { tipo: string }, valor)
        if (prop == null) continue // muestra no puntuable (ej. informativa)
        posibleM += share
        logradoM += share * prop
      }
      if (posibleM > 0 || logradoM > 0) sumar(r, 1, posibleM, logradoM)
    }
  }

  return Array.from(acum.entries())
    .map(([responsable, a]) => ({
      responsable,
      items: a.items,
      posible: redondear3(a.posible),
      logrado: redondear3(a.logrado),
      porciento: a.posible > 0 ? Math.round((a.logrado / a.posible) * 10000) / 100 : null
    }))
    .sort((a, b) => b.posible - a.posible || a.responsable.localeCompare(b.responsable))
}

/** Aporte de un ítem a un responsable en la vista de configuración (sin respuestas): el reparto en puntos y en qué checks aparece el cargo. */
export type AporteItemResponsable = {
  item_id: string
  texto: string
  tipo: string
  /** Sección (CONTENEDOR) donde vive el ítem, si tiene. */
  seccion: string | null
  /** Puntos que suma este ítem al «posible» del responsable: peso del ítem ÷ nº de responsables que participan. */
  aporte: number
  /** Etiquetas de los checks del ítem donde aparece este cargo. Vacío si el cargo está en la lista general del ítem, no en un check. */
  checks: string[]
}

/**
 * Desglose por ítem de los «posibles» puntos de cada responsable, para la vista
 * de configuración de Ítems.
 *
 * Existe para poder auditar desde la pantalla de configuración de dónde sale
 * cada cargo: cuando un responsable acumula puntos inesperados (o falta uno que
 * se creyó asignado), con el total sólo se ve el síntoma; acá se ve en qué
 * ítem —y en qué check de ese ítem— está el cargo que aporta.
 *
 * Es el mismo reparto que usa `valorPorResponsable` en modo configuración (peso
 * ÷ nº de responsables del ítem, rama legada sin respuestas), sólo que
 * desglosado por ítem en vez de acumulado por cargo. La suma de los aportes de
 * un responsable coincide con su `posible` del panel.
 */
export function detallePorResponsable(
  items: {
    id?: string
    tipo?: string
    puntaje?: number | null
    texto?: string
    padre_id?: string | null
    opciones?: { id?: string; etiqueta?: string; responsable?: string; responsables?: string[] }[] | null
    responsables?: string[] | null
  }[]
): Map<string, AporteItemResponsable[]> {
  const porId = new Map(items.filter((i) => i.id).map((i) => [i.id as string, i]))
  const res = new Map<string, AporteItemResponsable[]>()
  for (const it of items) {
    if (!it?.id || it.tipo === 'CONTENEDOR') continue
    const P = pesoItem(it)
    if (!(P > 0)) continue
    const rs = responsablesDelItem(it)
    if (!rs.length) continue
    const aporte = redondear3(P / rs.length)
    const seccion = it.padre_id ? porId.get(it.padre_id)?.texto ?? null : null
    for (const r of rs) {
      const checks = ((it.opciones ?? []) as { etiqueta?: string; responsable?: string; responsables?: string[] }[])
        .filter((o) => responsablesDeOpcion(o).includes(r))
        .map((o) => (o.etiqueta ?? '').trim())
        .filter(Boolean)
      const arr = res.get(r) ?? []
      arr.push({ item_id: it.id, texto: it.texto ?? '(sin texto)', tipo: it.tipo ?? '', seccion, aporte, checks })
      res.set(r, arr)
    }
  }
  return res
}

export function incumplimientosPorResponsable(
  item: { tipo: string; opciones?: string[] | { id: string; responsable?: string; responsables?: string[] }[] | null },
  valor: unknown
): AcumuladoResponsable[] {
  const esChecklist = item.tipo === 'CHECKLIST' || item.tipo === 'LISTA_COLABORADORES' || item.tipo === 'UNIDAD_CHECKLIST'
  const v = valor as { responsables?: string[]; responsablesPorOpcion?: Record<string, string[]>; responsablesGerente?: string | null } | null
  const porOpcion =
    esChecklist && v?.responsablesPorOpcion != null && typeof v.responsablesPorOpcion === 'object' && !Array.isArray(v.responsablesPorOpcion)
      ? v.responsablesPorOpcion
      : null
  const gerente = typeof v?.responsablesGerente === 'string' && v.responsablesGerente ? v.responsablesGerente : null
  const acum = new Map<string, number>()
  // Un check fallado suma 1 a cada uno de sus responsables.
  const sumar = (rs: string[], n = 1) => {
    for (const r of rs) acum.set(r, (acum.get(r) ?? 0) + n)
  }

  if (item.tipo === 'PLANO_XY') {
    // Cada pin marcado "no cumple" es una falla, atribuida a los responsables elegidos
    // a nivel de ítem (o al gerente). Sin selección no se registra.
    const fallados = puntosMarcadosPlano(valor as ValorPlano | null).filter((p) => p.cumple === false).length
    if (!fallados) return []
    const selItem = Array.isArray(v?.responsables) ? v.responsables : []
    if (selItem.length) sumar(selItem, fallados)
    else if (gerente) sumar([gerente], fallados)
    return Array.from(acum.entries())
      .map(([responsable, n]) => ({ responsable: responsable as string, puntos: n }))
      .sort((a, b) => b.puntos - a.puntos || a.responsable.localeCompare(b.responsable))
  }

  if (!esChecklist) {
    // CUMPLE_NO_CUMPLE / CONCILIACION: el ítem fallado es UNA falla, atribuida a
    // los responsables elegidos por el evaluador (o al gerente). Sin selección
    // no se registra (legado: estos tipos no acumulaban incumplimientos).
    if (valorBinario(item, valor) !== false) return []
    const selItem = Array.isArray(v?.responsables) ? v.responsables : []
    if (selItem.length) sumar(selItem)
    else if (gerente) sumar([gerente])
    return Array.from(acum.entries())
      .map(([responsable, n]) => ({ responsable: responsable as string, puntos: n }))
      .sort((a, b) => b.puntos - a.puntos || a.responsable.localeCompare(b.responsable))
  }

  if (valorBinario(item, valor) === null) return []
  // Con selección por check, un check fallado se atribuye a los responsables
  // elegidos para él (o al gerente); sin modo por check → responsables
  // configurados (legado).
  const resolver = (o: { id?: string; responsable?: string; responsables?: string[] }): string[] => {
    if (porOpcion) {
      const sel = o.id ? porOpcion[o.id] : undefined
      if (sel?.length) return sel
      if (gerente) return [gerente]
    }
    return o.id ? responsablesDeOpcion(o) : []
  }
  const puntos = ((item.opciones ?? []) as { id?: string; responsable?: string; responsables?: string[] }[])
    .map((o) => ({ o, rs: resolver(o) }))
    .filter((x) => x.rs.length)
  if (puntos.length) {
    if (item.tipo === 'CHECKLIST') {
      const v2 = valor as ValorChecklist | null
      const informativos = v2?.informativos ?? []
      for (const { o, rs } of puntos) {
        if (!informativos.includes(o.id as string) && !opcionCumplida(o as { tipo_respuesta?: 'CHECK' | 'RANGO'; minimo?: number }, v2, o.id as string)) sumar(rs)
      }
    } else if (item.tipo === 'LISTA_COLABORADORES') {
      // Cada trabajador que falla un check acumula una falla a SUS responsables
      // elegidos (o la selección antigua del ítem, o el gerente, o los configurados).
      const v2 = valor as ValorListaColaboradores | null
      const modoPorTrabajador = (v2?.colaboradores ?? []).some((c) => c.responsablesPorOpcion)
      const aplican = colaboradoresQueCuentan(v2?.colaboradores)
      if (modoPorTrabajador) {
        for (const c of aplican) {
          const sel = c.selected ?? []
          const cmap = c.responsablesPorOpcion ?? {}
          for (const o of (item.opciones ?? []) as { id?: string; responsable?: string; responsables?: string[] }[]) {
            if (!o.id || sel.includes(o.id) || (c.noAplica ?? []).includes(o.id)) continue
            const rs =
              cmap[o.id]?.length ? cmap[o.id]
              : porOpcion?.[o.id]?.length ? porOpcion[o.id]
              : gerente ? [gerente]
              : responsablesDeOpcion(o)
            if (rs.length) sumar(rs)
          }
        }
      } else {
        for (const c of aplican) {
          const sel = c.selected ?? []
          for (const { o, rs } of puntos) {
            if (!sel.includes(o.id as string) && !(c.noAplica ?? []).includes(o.id as string)) sumar(rs)
          }
        }
      }
    } else if (item.tipo === 'UNIDAD_CHECKLIST') {
      const v2 = valor as ValorUnidadChecklist | null
      for (const u of v2?.unidades ?? []) {
        for (const { o, rs } of puntos) {
          // Un punto «no aplica» en esa unidad no es una falla: no se espera.
          if ((u.informativos ?? []).includes(o.id as string)) continue
          if (!checkMarcado(u, o.id as string)) sumar(rs)
        }
      }
    }
  }
  return Array.from(acum.entries())
    .map(([responsable, n]) => ({ responsable: responsable as string, puntos: n }))
    .sort((a, b) => b.puntos - a.puntos || a.responsable.localeCompare(b.responsable))
}

export function pesoItem(item: { puntaje?: number | null } | null | undefined): number {
  const p = item?.puntaje ?? 0
  return typeof p === 'number' && p > 0 ? p : 0
}

/** Redondea un puntaje a 3 decimales (mínimo razonable 0.001 por opción/ítem). */
export function redondear3(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000
}

/** Ítem con lo mínimo que hace falta para describir las fallas de un responsable. */
export type ItemFalla = ItemRespLigero & {
  texto?: string | null
  modulo_id?: string | null
}

export interface FallaResponsable {
  item_id: string
  tipo: string
  /** Texto del ítem, para que el modal no muestre códigos. */
  texto: string
  modulo_id: string | null
  /** Puntos que este responsable tenía en el ítem y no logró. */
  perdidos: number
  /** Checks concretos que fallaron. Vacío en los ítems que no son de checks. */
  checks: string[]
  /**
   * Los MISMOS checks anteriores pero por id (`opciones[i].id`), que es como
   * están guardadas sus fotos dentro del valor (`evidencias[checkId]`).
   *
   * Va aparte de `checks` porque esos son para leer: dos puntos distintos
   * pueden llamarse igual, y el reporte que filtrara fotos por nombre le
   * atribuiría la foto de un punto a quien no es su responsable.
   */
  checkIds: string[]
}

/**
 * Los checks concretos que fallaron en UNA respuesta y se le atribuyen a este
 * responsable, con su nombre.
 *
 * Va aparte de `fallasDeResponsable` por un motivo: ése sólo devuelve checks si
 * el ítem le computa puntos, y un ítem sin peso —o una respuesta en formato
 * antiguo, sin selección por check— igual tiene checks con nombre. El detalle
 * del seguimiento por cargo necesita nombrarlos aunque el scoring no le pueda
 * restar nada por ellos.
 */
export function checksFallados(responsable: string, item: ItemFalla, valor: unknown): string[] {
  return checksDeFalla(item, responsable, [valor]).map((c) => c.nombre)
}

/**
 * En qué ítems falló un responsable y cuánto puntos le costaron.
 *
 * POR QUÉ ESTE NOMBRE Y NO UN RECUENTO
 * ------------------------------------
 * El detalle hace falta para dos cosas distintas y por eso trae los puntos: el
 * modal tiene que decir qué se perdió, no solo qué se rompió. "Incumplimiento de
 * refrigeracion" sin la cantidad no sirve para el careo, donde el dueño del
 * área pregunta cuánto se le descontó y hay que responder con un número.
 *
 * Los puntos salen de `contribucionNueva` / del reparto legado, los mismos que
 * usa `valorPorResponsable`. Si se calcularan aparte, el modal podría mostrar 8
 * puntos donde la tarjeta dice 8,4 y el usuario pierde la confianza en los dos.
 *
 * `checks` nombra los checks que fallaron y se atribuyen a ESTE responsable, no
 * los que fallaron en el ítem: si dos personas cargan el mismo ítem, cada una ve
 * solo lo suyo.
 */
export function fallasDeResponsable(
  responsable: string,
  items: ItemFalla[],
  respuestas: { item_id: string; instancia_id?: string | null; valor: unknown }[]
): FallaResponsable[] {
  const porItem = new Map<string, unknown[]>()
  for (const r of respuestas) {
    const arr = porItem.get(r.item_id) ?? []
    arr.push(r.valor)
    porItem.set(r.item_id, arr)
  }

  const salida: FallaResponsable[] = []
  for (const it of items) {
    if (!it?.id || it.tipo === 'CONTENEDOR') continue
    const P = pesoItem(it)
    if (!(P > 0)) continue
    const muestras = porItem.get(it.id) ?? []
    if (!muestras.length) continue

    let perdidos = 0
    for (const valor of muestras) {
      if (tieneSeleccionResponsables(valor)) {
        const propio = contribucionNueva(it as ItemRespLigero, P, valor).get(responsable)
        if (propio) perdidos += propio.pos - propio.log
        continue
      }
      const rs = responsablesDelItem(it)
      if (!rs.includes(responsable)) continue
      const prop = proporcionItem(it as { tipo: string }, valor)
      if (prop == null) continue
      perdidos += redondear3(P / rs.length) * (1 - prop)
    }
    if (perdidos <= 0) continue

    const fallados = checksDeFalla(it, responsable, muestras)
    salida.push({
      item_id: it.id,
      tipo: it.tipo ?? '',
      texto: it.texto?.trim() || 'Ítem sin texto',
      modulo_id: it.modulo_id ?? null,
      perdidos: redondear3(perdidos),
      checks: [...new Set(fallados.map((c) => c.nombre).filter(Boolean))],
      checkIds: fallados.map((c) => c.id)
    })
  }
  // El que más puntos cuesta arriba: es el primero que hay que mirar.
  return salida.sort((a, b) => b.perdidos - a.perdidos)
}

/**
 * Checks que fallaron y se atribuyen a este responsable, con su id y su nombre.
 *
 * Reusa `responsablesDeFalla` para no abrir un segundo criterio de atribución:
 * el contador de fallas y este listado tienen que salir de la misma decisión.
 *
 * El **id** es el que abre la evidencia del punto (sus fotos viven en
 * `evidencias[id]`); el **nombre** es el que se imprime. Se deduplica por id —
 * no por nombre— porque dos puntos distintos pueden llamarse igual.
 */
function checksDeFalla(it: ItemFalla, responsable: string, muestras: unknown[]): { id: string; nombre: string }[] {
  const esChecklist = it.tipo === 'CHECKLIST' || it.tipo === 'LISTA_COLABORADORES' || it.tipo === 'UNIDAD_CHECKLIST'
  const opts = ((it.opciones ?? []) as OpcionConTexto[]).filter((o) => o.id)
  const vistos = new Map<string, string>()
  const agregar = (id: string, texto: string) => {
    if (!vistos.has(id)) vistos.set(id, texto.trim())
  }
  const nombre = (o: OpcionConTexto) => o.etiqueta?.trim() || 'Punto sin nombre'

  for (const valor of muestras) {
    const v = valor as { responsablesPorOpcion?: Record<string, string[]>; responsablesGerente?: string | null } | null
    const record =
      esChecklist && v?.responsablesPorOpcion != null && typeof v.responsablesPorOpcion === 'object' && !Array.isArray(v.responsablesPorOpcion)
        ? v.responsablesPorOpcion
        : null
    const gerente = typeof v?.responsablesGerente === 'string' && v.responsablesGerente ? v.responsablesGerente : null
    if (!esChecklist) continue

    if (it.tipo === 'CHECKLIST') {
      const informative = ((valor as ValorChecklist | null)?.informativos) ?? []
      for (const o of opts) {
        if (informative.includes(o.id as string)) continue
        if (opcionCumplida(o as { tipo_respuesta?: 'CHECK' | 'RANGO'; minimo?: number }, valor as ValorChecklist, o.id as string)) continue
        if (responsablesDeFalla(it, o, record, gerente).includes(responsable)) agregar(o.id as string, nombre(o))
      }
    } else if (it.tipo === 'UNIDAD_CHECKLIST') {
      for (const u of (valor as ValorUnidadChecklist | null)?.unidades ?? []) {
        for (const o of opts) {
          // Los puntos «no aplica» de esa unidad no son fallas: no se esperan.
          if ((u.informativos ?? []).includes(o.id as string)) continue
          if (checkMarcado(u, o.id as string)) continue
          if (responsablesDeFalla(it, o, record, gerente).includes(responsable)) agregar(o.id as string, nombre(o))
        }
      }
    } else {
      // LISTA_COLABORADORES: los checks sin marcar en algún trabajador revisado.
      const v2 = valor as ValorListaColaboradores | null
      const modoPorTrabajador = (v2?.colaboradores ?? []).some((c) => c.responsablesPorOpcion)
      for (const c of colaboradoresQueCuentan(v2?.colaboradores)) {
        const sel = c.selected ?? []
        for (const o of opts) {
          const id = o.id as string
          if (sel.includes(id) || (c.noAplica ?? []).includes(id)) continue
          // Con selección por trabajador manda la del propio trabajador: es la
          // que quiso decir "este check falló en esta persona y el responsable es
          // tal". Sin eso, la del ítem y, en último caso, el gerente o los
          // configurados del check.
          const propia = modoPorTrabajador ? c.responsablesPorOpcion?.[id] : undefined
          const rs = propia?.length
            ? propia
            : record?.[id]?.length
              ? record[id]
              : record
                ? gerente
                  ? [gerente]
                  : []
                : gerente
                  ? [gerente]
                  : responsablesDeOpcion(o)
          if (rs.includes(responsable)) agregar(id, nombre(o))
        }
      }
    }
  }
  return [...vistos.entries()].map(([id, nom]) => ({ id, nombre: nom }))
}

export interface RespuestaItem {
  item: {
    tipo: string
    opciones?: string[] | { id: string }[] | null
    puntaje?: number | null
    id?: string
    padre_id?: string | null
  }
  valor: unknown
}

export interface BinarioConPuntaje {
  item: { id?: string; tipo?: string; padre_id?: string | null; puntaje?: number | null }
  /** Cumplimiento booleano (0/1) o proporción 0..1 para CHECKLIST con puntos por opción. null = sin puntuar (reservado para secciones ponderadas). */
  cumple: boolean | number | null
}

export interface EntradaPuntaje {
  item: BinarioConPuntaje['item']
  cumple: boolean | number | null
}

function normCumple(c: boolean | number | null | undefined): number {
  if (typeof c === 'number') return Number.isFinite(c) ? c : 0
  return c ? 1 : 0
}

/**
 * Agrega los puntajes de una lista de entradas (0-100). Reglas:
 * - Si nada tiene puntaje, cada entrada pesa 1 (porcentaje por cantidad de ítems).
 * - Secciones CONTENEDOR con puntaje > 0 y al menos un hijo respondido participan
 *   como grupo: su peso es el puntaje de la sección y su cumplimiento es el promedio
 *   ponderado del cumplimiento de sus hijos (puntaje del hijo × proporción).
 *   Los hijos de una sección ponderada no se cuentan por separado.
 * - Si la sección no aparece o no tiene peso, sus hijos se cuentan como ítems
 *   directos (comportamiento previo), para no perder puntos en datos existentes.
 */
export function agregarPuntaje(entradas: EntradaPuntaje[]): number | null {
  const hijosPorPadre = new Map<string, EntradaPuntaje[]>()
  for (const e of entradas) {
    if (e.item.padre_id && e.item.tipo !== 'CONTENEDOR') {
      const arr = hijosPorPadre.get(e.item.padre_id) ?? []
      arr.push(e)
      hijosPorPadre.set(e.item.padre_id, arr)
    }
  }

  const seccionIds = new Set<string>()
  for (const e of entradas) {
    if (e.item.tipo === 'CONTENEDOR' && e.item.id && pesoItem(e.item) > 0) {
      const hijos = hijosPorPadre.get(e.item.id) ?? []
      if (hijos.some((h) => h.cumple != null)) seccionIds.add(e.item.id)
    }
  }

  const modoPonderado = seccionIds.size > 0 || entradas.some((e) => e.item.tipo !== 'CONTENEDOR' && pesoItem(e.item) > 0)
  const peso = (item: { puntaje?: number | null }): number => (modoPonderado ? pesoItem(item) : 1)

  const unidades: { peso: number; cumple: number }[] = []
  const seccionesProcesadas = new Set<string>()
  for (const e of entradas) {
    const it = e.item
    if (it.tipo === 'CONTENEDOR') {
      if (!it.id || !seccionIds.has(it.id) || seccionesProcesadas.has(it.id)) continue
      seccionesProcesadas.add(it.id)
      const hijos = (hijosPorPadre.get(it.id) ?? []).filter((h) => h.cumple != null)
      if (!hijos.length) continue
      const tot = hijos.reduce((a, h) => a + peso(h.item), 0)
      const ganado = hijos.reduce((a, h) => a + peso(h.item) * normCumple(h.cumple), 0)
      unidades.push({ peso: peso(it), cumple: tot > 0 ? Math.min(1, ganado / tot) : 0 })
      continue
    }
    if (it.padre_id && seccionIds.has(it.padre_id)) continue
    if (e.cumple == null) continue
    unidades.push({ peso: peso(it), cumple: normCumple(e.cumple) })
  }

  const tot = unidades.reduce((a, u) => a + u.peso, 0)
  if (!(tot > 0)) return null
  const ok = unidades.reduce((a, u) => a + u.peso * u.cumple, 0)
  return Math.round((ok / tot) * 10000) / 100
}

export function puntajePonderado(binarios: BinarioConPuntaje[]): number | null {
  return agregarPuntaje(binarios)
}

/** Promedia por igual los puntajes de los módulos que sí tienen respuestas puntuables. */
export function promedioPuntajesModulos(puntajes: (number | null)[]): number | null {
  const puntuables = puntajes.filter((puntaje): puntaje is number => puntaje !== null && Number.isFinite(puntaje))
  if (!puntuables.length) return null
  return Math.round((puntuables.reduce((suma, puntaje) => suma + puntaje, 0) / puntuables.length) * 100) / 100
}

/**
 * Agrega a la lista de binarios las secciones ponderadas que no la tengan pero sí
 * tengan hijos respondidos, para que participen como grupo en el puntaje agregado.
 * Útil en reportes (indicadores), donde las secciones no generan respuestas.
 */
export function conSeccionesPonderadas(
  items: { id?: string; tipo?: string; puntaje?: number | null }[] | undefined,
  binarios: BinarioConPuntaje[]
): BinarioConPuntaje[] {
  const secciones = (items ?? []).filter((i) => i.tipo === 'CONTENEDOR' && !!i.id && pesoItem(i) > 0)
  if (!secciones.length) return binarios
  const porId = new Map<string, { id?: string; tipo?: string; puntaje?: number | null }>(secciones.map((s) => [s.id as string, s]))
  const presentes = new Set(binarios.map((b) => b.item.id).filter(Boolean))
  const aAgregar: BinarioConPuntaje[] = []
  for (const [id, seccion] of porId) {
    if (presentes.has(id)) continue
    const tieneHijos = binarios.some((b) => b.item.padre_id === id && b.cumple != null)
    if (tieneHijos) aAgregar.push({ item: { id, tipo: seccion.tipo, puntaje: seccion.puntaje, padre_id: null }, cumple: null })
  }
  return aAgregar.length ? [...binarios, ...aAgregar] : binarios
}

export function calcularPuntaje(respuestas: RespuestaItem[]): number | null {
  return agregarPuntaje(
    respuestas.map((r) => ({
      item: r.item,
      cumple: r.item.tipo === 'CONTENEDOR' ? null : proporcionItem(r.item, r.valor)
    }))
  )
}