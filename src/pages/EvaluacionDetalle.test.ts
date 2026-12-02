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

/**
 * BORRAR FOTOS: sólo el Líder, y sólo desde el detalle.
 *
 * El permiso real es el RLS (`fotos_delete` + `evidencias_delete`, ver
 * `permisos-sql.test.ts`). Acá está el otro lado del corte: la pantalla no
 * le ofrece la papelera a nadie más, y siempre pasa por confirmación.
 */
describe('detalle de evaluación · borrar fotos', () => {
  it('la galería sólo recibe el handler si el rol es LIDER', () => {
    expect(pagina).toContain("profile?.rol === 'LIDER' ? setFotoAEliminar : undefined")
    // Las DOS galerías del detalle (la del ítem y la de ValorRespuesta).
    expect(pagina).toContain('<Fotogaleria fotos={fotosRespuesta} onEliminar={onEliminarFoto} />')
    expect(pagina).toContain('onEliminarFoto={onEliminarFoto}')
  })

  it('borrar pasa por confirmación y recarga el detalle', () => {
    expect(pagina).toContain('textoConfirmar={borrandoFoto')
    expect(pagina).toContain('await eliminarFotoDeEvaluacion(evaluacionId, path)')
    // Sin recarga la miniatura quedaría colgada de una URL de un archivo ya borrado.
    expect(pagina).toContain('await recargar()')
  })

  it('la papelera no se pinta en la galería sin handler', () => {
    // Fotogaleria sólo pinta el botón si vino `onEliminar`: el evaluador y
    // las pantallas públicas siguen viendo la galería de sólo lectura.
    const galeria = fuente('../components/dashboard/Fotogaleria.tsx')
    expect(galeria).toContain('{onEliminar ? (')
    expect(galeria).toContain('aria-label="Eliminar foto"')
    // El handler vive en la galería, no en la imagen: no se anida un button en otro.
    expect(galeria).toContain('e.stopPropagation()')
  })
})
