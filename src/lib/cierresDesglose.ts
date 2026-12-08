import { leerPorcentaje } from './data/cierres'
import { llaveSucursal } from './sucursalesNombres'

/**
 * EL DESGLOSE POR SUCURSAL DE UN PUNTO DECLARADO A MANO
 * -----------------------------------------------------
 * «Reporte de monitores» no sale de ninguna fuente: es la lista de
 * sucursales del catálogo con un % por tienda que carga el Líder. El % del
 * PUNTO —el que va a la nota— es el PROMEDIO SIMPLE de las tiendas que
 * trajeron número: cada tienda pesa lo mismo y las que quedaron en blanco
 * no cuentan (cargar 8 de 15 promedia esas 8). Oficina Central ni entra:
 * no es una tienda y no se le pide número (ver `SUCURSALES_EXCLUIDAS`).
 *
 * Como el punto es `proporcional`, la nota le da `peso × % / 100`: si
 * Reporte de monitores vale 5 y las tiendas promedian 85, aporta 4,25.
 *
 * La lista de sucursales NO vive acá: la manda el catálogo (el mismo que
 * usa la tabla «Por sucursal»), que es quien fija qué tiendas existen.
 */

/** Las claves que se declaran con un % por sucursal. */
export const CLAVES_DESGLOSE_MANUAL = ['reporte_monitores'] as const

/** ¿Este punto se carga con un % por tienda? */
export function esDesgloseManual(clave: string): boolean {
  return (CLAVES_DESGLOSE_MANUAL as readonly string[]).includes(clave)
}

/** El % de cada sucursal, tal cual lo teclea la pantalla (texto crudo). */
export type PorcentajePorSucursal = Record<string, string>

/**
 * SUCURSALES QUE NO SE EVALÚAN en este punto: **Oficina Central no es una
 * tienda** —no tiene % que cargar— pero está en el catálogo, así que
 * aparece en las demás tablas del cierre. Se queda FUERA de la lista de
 * Reporte de monitores: no se le pide número, no entra al promedio y no
 * aparece en su desglose.
 */
export const SUCURSALES_EXCLUIDAS: readonly string[] = ['Oficina Central']

/** ¿Esta sucursal del catálogo queda FUERA de las tablas por tienda? */
export function esSucursalExcluida(sucursal: string): boolean {
  const llave = llaveSucursal(sucursal)
  return SUCURSALES_EXCLUIDAS.some((s) => llaveSucursal(s) === llave)
}

/**
 * Las sucursales que SÍ entran: a la lista de Reporte de monitores y a la
 * tabla «Por sucursal» del PDF — Oficina Central no es tienda y no se
 * muestra en ninguna de las dos.
 */
export function sucursalesEvaluadas(sucursales: readonly string[]): string[] {
  return sucursales.filter((s) => !esSucursalExcluida(s))
}

/**
 * EL PROMEDIO DEL PUNTO: las tiendas de la lista con número, sin las
 * blancas y sin inventar un 0. `null` si todavía no hay ninguna — con eso
 * el punto queda «Sin declarar» en vez de un 0 % que no cargó nadie.
 */
export function promedioDeDesglose(
  sucursales: readonly string[],
  porcentajes: Readonly<PorcentajePorSucursal>
): number | null {
  const numeros = sucursalesEvaluadas(sucursales)
    .map((s) => leerPorcentaje(porcentajes[s] ?? ''))
    .filter((n): n is number => n !== null)
  if (numeros.length === 0) return null
  const suma = numeros.reduce((a, b) => a + b, 0)
  return Math.round((suma / numeros.length) * 100) / 100
}

/** Cuántas tiendas traen número y cuántas de la lista faltan. */
export function cuentaDeDesglose(
  sucursales: readonly string[],
  porcentajes: Readonly<PorcentajePorSucursal>
): { conDato: number; faltan: number } {
  const lista = sucursalesEvaluadas(sucursales)
  const conDato = lista.filter((s) => leerPorcentaje(porcentajes[s] ?? '') !== null).length
  return { conDato, faltan: lista.length - conDato }
}

/** Lo que se guarda en el bucket para volver a ver el desglose. */
export interface EvidenciaDesglose {
  tipo: 'por_sucursal'
  periodo: string
  porcentajes: PorcentajePorSucursal
}

/** El desglose listo para subir al bucket. */
export function serializarDesglose(
  periodo: string,
  porcentajes: Readonly<PorcentajePorSucursal>
): string {
  const evidencia: EvidenciaDesglose = {
    tipo: 'por_sucursal',
    periodo,
    porcentajes: { ...porcentajes }
  }
  return JSON.stringify(evidencia)
}

/**
 * El desglose guardado, de vuelta: sólo si es de ESTE período y trae el
 * formato esperado — un archivo de otro mes o de otro punto no llena la
 * lista con números que no son de acá.
 */
export function parsearDesglose(texto: string, periodo: string): PorcentajePorSucursal | null {
  try {
    const dato = JSON.parse(texto) as Partial<EvidenciaDesglose> | null
    if (!dato || dato.tipo !== 'por_sucursal' || dato.periodo !== periodo) return null
    if (!dato.porcentajes || typeof dato.porcentajes !== 'object') return null
    return { ...dato.porcentajes }
  } catch {
    return null
  }
}
