import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  NOTA_VISITAS,
  buildPlanificacionVisitas,
  filasPlanificacion
} from './pdf/planificacionVisitas'
import type { PlanSucursal, PlanVisita } from './data/visitas'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const pantalla = fuente('../pages/visitas/PlanificadorVisitas.tsx')
const src = fuente('./pdf/planificacionVisitas.ts')

function sucursal(serie: Partial<PlanSucursal>): PlanSucursal {
  return {
    sucursalId: 's1',
    sucursalNombre: 'Norte',
    evaluadores: [],
    ...serie
  }
}

function plan(serie: Partial<PlanVisita>): PlanVisita {
  return {
    fecha: '2026-12-16',
    horaSalida: null,
    horaRetorno: null,
    sucursales: [sucursal({})],
    motivo: null,
    detalle: '',
    ...serie
  }
}

describe('planificación · las filas del PDF', () => {
  it('es UNA FILA POR SUCURSAL, en orden de fecha', () => {
    const planes = [
      plan({
        fecha: '2026-12-20',
        sucursales: [sucursal({ sucursalNombre: 'Túcases' })]
      }),
      plan({
        fecha: '2026-12-14',
        sucursales: [
          // VARIOS evaluadores en la misma sucursal.
          sucursal({
            sucursalNombre: 'IPSFA',
            evaluadores: [
              { id: 'u1', nombre: 'Ana' },
              { id: 'u3', nombre: 'Carlos' }
            ]
          }),
          sucursal({
            sucursalNombre: 'Santa Rita',
            evaluadores: [{ id: 'u2', nombre: 'Luis' }]
          }),
          // Sin asignar todavía.
          sucursal({ sucursalNombre: 'La Mora' })
        ]
      })
    ]
    const filas = filasPlanificacion(planes)
    // Un día con TRES sucursales da TRES renglones, y el 14 antes del 20.
    expect(filas.map((f) => `${f.fecha} ${f.sucursal}`)).toEqual([
      '2026-12-14 IPSFA',
      '2026-12-14 Santa Rita',
      '2026-12-14 La Mora',
      '2026-12-20 Túcases'
    ])
    // VARIOS evaluadores en UNA celda, uno por renglón…
    expect(filas[0].evaluador).toBe('Ana\nCarlos')
    expect(filas[1].evaluador).toBe('Luis')
    // …y sin asignar, un guion (no una celda vacía).
    expect(filas[2].evaluador).toBe('-')
  })

  it('sólo entra lo PLANIFICADO: sin plan, no hay renglones', () => {
    expect(filasPlanificacion([])).toEqual([])
    expect(filasPlanificacion([plan({ sucursales: [] })])).toEqual([])
  })
})

describe('planificación · el PDF', () => {
  it('el botón de la barra baja el MES VISIBLE', () => {
    expect(pantalla).toContain('<FileDown className="h-4 w-4" />')
    expect(pantalla).toContain('descargarPlanificacionVisitas({')
    expect(pantalla).toContain('filasPlanificacion(delMes)')
    expect(pantalla).toContain('mes: `${MESES[mes.mes]} ${mes.anio}`')
  })

  it('la tabla tiene SÓLO tres columnas y la nota de Gerencia', () => {
    // FECHA - SUCURSAL - EVALUADOR, ni una más.
    expect(src).toContain("head: [['FECHA', 'SUCURSAL', 'EVALUADOR']]")
    // Y el bloque de NOTA con el texto pedido.
    expect(src).toContain('pdf.text(nota, MARGEN, y)')
    expect(NOTA_VISITAS).toContain('cumplimiento estricto')
    expect(NOTA_VISITAS).toContain('indicadores de gestión')
    expect(NOTA_VISITAS).toContain('Presidencia')
    expect(NOTA_VISITAS).toContain('Gerencia de Recursos Humanos')
  })

  it('se arma con al menos una hoja', () => {
    const pdf = buildPlanificacionVisitas({
      mes: 'Diciembre 2026',
      generado: '2026-12-17',
      filas: filasPlanificacion([plan({})])
    })
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(1)
  })
})
