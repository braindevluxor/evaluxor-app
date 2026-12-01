import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const pagina = fuente('./EvaluacionDetalle.tsx')

/**
 * EL RESULTADO POR ÍTEM.
 *
 * El detalle mostraba el general del módulo (el `% (ok/total)` de la
 * cabecera de cada módulo) y, por ítem, sólo el veredicto binario
 * «Completo / Incompleto». Estos tests son la red de la fila con el
 * porcentaje de CADA ítem — la misma proporción que aporta al puntaje.
 */
describe('detalle de evaluación · el resultado por ítem', () => {
  it('cada fila muestra SU porcentaje, no sólo el del módulo', () => {
    // Sale de `proporcionItem`, la MISMA función con la que se arma el
    // puntaje del módulo: no hay una segunda regla que pueda divergir.
    expect(pagina).toContain('proporcionItem(aplicarOpciones(item), res.valor)')
    expect(pagina).toContain('const pctItem')
    // Y se pinta en la fila, con su rótulo.
    expect(pagina).toContain('Resultado del ítem')
  })

  it('el semáforo del resultado distingue cumple, parcial y no cumple', () => {
    expect(pagina).toContain('pctItem >= 100')
    expect(pagina).toContain('pctItem > 0')
    expect(pagina).toContain('{pctItem}%')
  })

  it('en conciliación muestra el Total de conciliación, no el veredicto binario', () => {
    // Un ítem de conciliación con 84% de Match INCUMPLE (veredicto 0), pero
    // el número que se quiere ver es el 84 — no un 0%.
    expect(pagina).toContain("item.tipo === 'CONCILIACION'")
    expect(pagina).toContain('totalConciliacion(res.valor as ValorConciliacion)')
  })

  it('el módulo sigue mostrando SU puntaje en la cabecera', () => {
    expect(pagina).toContain('puntajeModuloDeRespuestas')
    expect(pagina).toContain('${punteo}%')
  })
})
