import { leerPorcentaje, type CierreIndicador } from '../data/cierres'
import { llaveDeDepartamento, resumenDeCompradores } from '../cierresCompras'
import {
  puntosDe,
  type CeldaPorSucursal,
  type ColumnaPorSucursal,
  type MatrizPorSucursal
} from './cierrePorSucursal'

/**
 * EL CIERRE DE COMPRAS, POR COMPRADOR — la segunda cara del PDF.
 *
 * UNA FILA POR COMPRADOR y UNA COLUMNA POR INDICADOR, con el MISMO papel
 * que la cara «Por sucursal» de Red (misma forma de matriz, misma tabla,
 * mismos colores): la única diferencia es quién agrupa.
 *
 * QUÉ MUESTRA CADA CELDA, según lo que el indicador traiga —la regla que
 * se eligió—:
 *
 *  · CON NÚMERO (Rentabilidad y Comparativa de precios): el PROMEDIO de
 *    sus departamentos; verde si TODOS cumplen.
 *  · BINARIO (Objetivos en las ventas y Devoluciones del Centro): el %
 *    de SUS departamentos que cumplen; verde si son el100 %.
 *  · SIN DEPARTAMENTO (Frecuencia, Órdenes de compra, lo manual): «—»,
 *    que es lo mismo que hace la cara por sucursal.
 *
 * Los departamentos salen de los MISMOS resultados que ya se importaron
 * —nadie recalcula— y el mapa departamento → comprador es el de
 * «Distribución por comprador» (el `config` de Rentabilidad).
 */

/** Un departamento, con su número y si cumple la regla del indicador. */
export interface DepartamentoComprador {
  departamento: string
  /** El número del departamento (utilidad %, % de precios); null = binario. */
  valor: number | null
  /** ¿Cumple la regla del indicador en ESTE departamento? */
  cumple: boolean
}

/** Lo que hace falta para armar la tabla. */
export interface EntradaPorComprador {
  indicadores: readonly CierreIndicador[]
  /** Los % declarados, como los guarda la pantalla. */
  valores: Record<string, string>
  /** Por CLAVE de indicador, sus departamentos con su número. */
  porIndicador: Record<string, readonly DepartamentoComprador[]>
  /** departamento (llave normalizada) → nombre del comprador. */
  compradores: Record<string, string>
}

/** La tabla por comprador tiene la MISMA forma que la por sucursal. */
export type MatrizPorComprador = MatrizPorSucursal

/** Cómo se reduce un indicador a UNA celda del comprador. */
type Modo = 'promedio' | 'cumplen'

/** La regla de cada columna (las que no están acá no tienen departamento). */
const MODO_POR_CLAVE: Record<string, Modo> = {
  rentabilidad_deptos: 'promedio',
  comparativa_precios: 'promedio',
  objetivos_ventas: 'cumplen',
  devoluciones_centro_depto: 'cumplen',
  frecuencia_despacho: 'cumplen'
}

/**
 * Lo que NO entra a la tabla: las Órdenes de compra son de los ANALISTAS,
 * no de los compradores — no llevan su columna ni en «—».
 */
const FUERA_DE_COMPRADORES = new Set(['oc_abiertas', 'oc_no_programadas'])

/** `85.5` → `85,5` / `85,55` → `85,55`: el % como se escribe en el repo. */
function pct(n: number): string {
  return `${n.toLocaleString('es-VE', { maximumFractionDigits: 2 })}%`
}

/**
 * LA MATRIZ: los indicadores activos en su orden y los compradores en el
 * orden del modal de «Distribución por comprador» —los asignados primero,
 * «Sin asignar» al final—.
 */
export function matrizPorComprador(entrada: EntradaPorComprador): MatrizPorComprador {
  const activos = entrada.indicadores.filter(
    (i) => i.activo && !FUERA_DE_COMPRADORES.has(i.clave)
  )
  const columnas: ColumnaPorSucursal[] = activos.map((i) => {
    const declarado = leerPorcentaje(entrada.valores[i.id] ?? '')
    return {
      clave: i.clave,
      nombre: i.nombre.split(' · ')[0],
      fuente: MODO_POR_CLAVE[i.clave] ? 'departamento' : 'manual',
      declarado,
      puntos: puntosDe(i, declarado)
    }
  })

  // Los departamentos que traen ALGÚN indicador, y quién los lleva.
  const departamentos = [
    ...new Set(Object.values(entrada.porIndicador).flat().map((d) => d.departamento))
  ]
  const grupos = resumenDeCompradores(departamentos, entrada.compradores)

  const sinDato: CeldaPorSucursal = { texto: '—', ok: null, puntos: null }
  const filas = grupos.map((g) => {
    const celdas = activos.map((i) => {
      const modo = MODO_POR_CLAVE[i.clave]
      // Los departamentos DE ESTE comprador que trae el indicador.
      const mios = (entrada.porIndicador[i.clave] ?? []).filter((d) =>
        g.departamentos.some((dep) => llaveDeDepartamento(dep) === llaveDeDepartamento(d.departamento))
      )
      if (!modo || mios.length === 0) return sinDato

      if (modo === 'promedio') {
        const numeros = mios.map((d) => d.valor).filter((v): v is number => v !== null)
        if (numeros.length === 0) return sinDato
        const promedio = Math.round((numeros.reduce((a, b) => a + b, 0) / numeros.length) * 100) / 100
        return { texto: pct(promedio), ok: mios.every((d) => d.cumple), puntos: puntosDe(i, promedio) }
      }

      const cumplen = mios.filter((d) => d.cumple).length
      const porcentaje = Math.round((cumplen / mios.length) * 100)
      return { texto: pct(porcentaje), ok: porcentaje === 100, puntos: puntosDe(i, porcentaje) }
    })
    // LOS PUNTOS TOTALES de la fila: la suma de sus celdas —el mismo
    // cálculo que en la tabla por sucursal—.
    const conDato = celdas.filter((c) => c.puntos !== null)
    const puntos =
      conDato.length === 0
        ? null
        : Math.round(conDato.reduce((s, c) => s + (c.puntos ?? 0), 0) * 100) / 100
    return { sucursal: g.comprador || 'Sin asignar', celdas, puntos }
  })

  return {
    columnas,
    filas,
    sinDesglose: columnas.filter((c) => c.fuente === 'manual').length
  }
}

/** Las notas al pie de la página: qué significa cada número. */
export function notasPorComprador(matriz: MatrizPorComprador): string[] {
  return [
    'Cada indicador en su columna: verde cumple, rojo no cumple y «—» es sin dato para ese comprador en este período.',
    'Rentabilidad y Comparativa muestran el PROMEDIO de sus departamentos; Objetivos, Devoluciones y Frecuencia, el % de departamentos que cumplen.',
    matriz.sinDesglose > 0
      ? `${matriz.sinDesglose} indicador(es) no tienen departamento (Falla de mercancía y Pagos según factura): quedan en «—».`
      : ''
  ].filter(Boolean)
}
