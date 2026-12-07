import { describe, expect, it } from 'vitest'
import type { CierreIndicador, PromedioAutomatico } from '../data/cierres'
import type { ResultadoMetasSucursales } from '../cierresCompras'
import type { ResultadoTH } from '../cierresTalento'
import { matrizPorSucursal } from './cierrePorSucursal'

/**
 * LA TABLA POR SUCURSAL del cierre: una fila por tienda y una columna por
 * indicador. Lo que se prueba acá es el ARMADO de la matriz — de dónde
 * sale cada celda, qué pasa sin dato y qué filas entran—, porque el papel
 * sólo la pinta tal cual.
 */

const SKU = { escaneados: 0, conciliados: 0, faltantes: 0, sobrantes: 0, sinDatos: 0, noMatch: 0 }

function ind(parcial: Partial<CierreIndicador> & { id: string; clave: string; nombre: string }): CierreIndicador {
  return {
    departamento: 'Red de sucursales',
    fuente: 'EVALUACION',
    modulo: null,
    item: null,
    modulos: null,
    peso: 10,
    objetivo: 95,
    banda_min: null,
    banda_max: null,
    sku_departamento: null,
    proporcional: false,
    config: null,
    crecimiento_min: null,
    orden: 1,
    activo: true,
    ...parcial
  }
}

/** Un promedio con sus sucursales (la forma que manda `promediosDe`). */
function prom(sucursales: { sucursal: string; promedio: number | null }[]): PromedioAutomatico {
  return {
    promedio: 90,
    items: 1,
    evaluaciones: sucursales.length,
    tipoItem: 'MODULO',
    sku: { ...SKU },
    sucursales: sucursales.map((s, i) => ({
      id: `s-${i}`,
      sucursal: s.sucursal,
      promedio: s.promedio,
      evaluaciones: 1,
      sku: { ...SKU }
    }))
  }
}

const GESTION = ind({
  id: 'g1',
  clave: 'gestion_operativa',
  nombre: 'Gestión operativa',
  fuente: 'EVALUACION',
  objetivo: 95
})
const METAS = ind({
  id: 'm1',
  clave: 'metas_ventas',
  nombre: 'Metas por ventas',
  fuente: 'CSV',
  proporcional: true,
  objetivo: 1
})
const DELIVERY = ind({ id: 'd1', clave: 'delivery_red', nombre: 'Delivery', fuente: 'CSV' })
const CARNES = ind({
  id: 'c1',
  clave: 'distribucion_carnes',
  nombre: 'Distribución de carnes',
  fuente: 'MANUAL'
})

function metasTiendas(
  tiendas: { sucursal: string; departamentos: number; cumple: number; cumpleUmbral: boolean }[]
): ResultadoMetasSucursales {
  return {
    porcentaje: 50,
    sucursales: tiendas.length,
    cumplen: tiendas.filter((t) => t.cumpleUmbral).length,
    departamentos: tiendas.reduce((s, t) => s + t.departamentos, 0),
    departamentosCumplen: tiendas.reduce((s, t) => s + t.cumple, 0),
    tiendas: tiendas.map((t) => ({ ...t, detalle: [] })),
    resumen: ''
  }
}

function delivery(filas: { nombre: string; valor: number | null; ok: boolean }[]): ResultadoTH {
  return {
    porcentaje: filas.some((f) => !f.ok) ? 0 : 100,
    total: filas.length,
    cumplen: filas.filter((f) => f.ok).length,
    resumen: '',
    filas
  }
}

describe('matrizPorSucursal · una fila por tienda, una columna por indicador', () => {
  it('arma las columnas de los indicadores activos, con su fuente y su declarado', () => {
    const m = matrizPorSucursal({
      indicadores: [GESTION, METAS, DELIVERY, CARNES],
      valores: { g1: '92', m1: '50', d1: '0', c1: '' },
      promedios: { gestion_operativa: prom([]) },
      metas: null,
      delivery: null,
      sucursales: []
    })
    expect(m.columnas.map((c) => [c.nombre, c.fuente, c.declarado])).toEqual([
      ['Gestión operativa', 'evaluacion', 92],
      ['Metas por ventas', 'metas', 50],
      ['Delivery', 'delivery', 0],
      ['Distribución de carnes', 'manual', null]
    ])
    // Las dos manuales son las que no traen desglose por tienda.
    expect(m.sinDesglose).toBe(1)
  })

  it('cruza por nombre normalizado y el universo es catálogo + fuentes', () => {
    const m = matrizPorSucursal({
      indicadores: [GESTION, CARNES],
      valores: { g1: '100', c1: '80' },
      // La fuente lo escribe con tilde y la pantalla con mayúsculas:
      // tienen que caer en la MISMA fila.
      promedios: { gestion_operativa: prom([{ sucursal: 'Acacías', promedio: 96 }]) },
      metas: metasTiendas([{ sucursal: 'ACACIAS', departamentos: 4, cumple: 3, cumpleUmbral: true }]),
      delivery: delivery([{ nombre: 'El Bosque', valor: 80, ok: true }]),
      sucursales: ['Naguánagua', 'ACACIAS']
    })
    // El catálogo manda el nombre de la fila: ACACIAS fue la primera vez
    // que se vio, aunque la fuente lo traiga «Acacías».
    expect(m.filas.map((f) => f.sucursal)).toEqual(['ACACIAS', 'El Bosque', 'Naguánagua'])
    // La de Acacias tiene dato de evaluación (96 contra el objetivo 95:
    // cumple); Metas y Delivery son OTRAS columnas.
    expect(m.filas[0].celdas).toEqual([
      { texto: '96', ok: true },
      { texto: '—', ok: null }
    ])
    // Naguánagua está en el catálogo pero no trae nada: «—».
    expect(m.filas[2].celdas.every((c) => c.texto === '—')).toBe(true)
  })

  it('Metas por ventas: el % de departamentos de la tienda y el umbral como regla', () => {
    const m = matrizPorSucursal({
      indicadores: [METAS],
      valores: { m1: '50' },
      promedios: {},
      metas: metasTiendas([
        // 3 de 4 departamentos llegaron → 75 %, y JUNTA el umbral de 70.
        { sucursal: 'Acacias', departamentos: 4, cumple: 3, cumpleUmbral: true },
        // 1 de 4 → 25 %, NO junta el umbral.
        { sucursal: 'El Bosque', departamentos: 4, cumple: 1, cumpleUmbral: false }
      ]),
      delivery: null,
      sucursales: []
    })
    expect(m.filas).toEqual([
      { sucursal: 'Acacias', celdas: [{ texto: '75', ok: true }] },
      { sucursal: 'El Bosque', celdas: [{ texto: '25', ok: false }] }
    ])
  })

  it('Delivery pone su % por tienda; lo manual queda en «—»', () => {
    const m = matrizPorSucursal({
      indicadores: [DELIVERY, CARNES],
      valores: { d1: '100', c1: '90' },
      promedios: {},
      metas: null,
      delivery: delivery([
        { nombre: 'Acacias', valor: 92.5, ok: true },
        { nombre: 'El Bosque', valor: null, ok: false }
      ]),
      sucursales: ['Acacias']
    })
    expect(m.filas).toEqual([
      { sucursal: 'Acacias', celdas: [{ texto: '92,5', ok: true }, { texto: '—', ok: null }] },
      { sucursal: 'El Bosque', celdas: [{ texto: '—', ok: null }, { texto: '—', ok: null }] }
    ])
  })

  it('el indicador inactivo no abre columna', () => {
    const inactivo = ind({ id: 'x', clave: 'x', nombre: 'X', activo: false })
    const m = matrizPorSucursal({
      indicadores: [GESTION, inactivo],
      valores: { g1: '100' },
      promedios: { gestion_operativa: prom([{ sucursal: 'Acacias', promedio: 96 }]) },
      metas: null,
      delivery: null,
      sucursales: []
    })
    expect(m.columnas).toHaveLength(1)
    expect(m.filas[0].celdas).toEqual([{ texto: '96', ok: true }])
  })
})
