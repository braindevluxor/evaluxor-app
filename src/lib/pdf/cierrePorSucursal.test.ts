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
    sinMeta: 0,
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

describe('cruce de nombres · las fuentes traen la misma tienda con distinto formato', () => {
  /** Los OFICIALES, tal como están en el catálogo de la base. */
  const CATALOGO = [
    'Circulo Militar',
    'El Bosque',
    'El Castaño',
    'Euromaxx Villas de Aragua',
    'IPSFA Barquisimeto',
    'IPSFA Maracay',
    'La Mora',
    'Las Acacias'
  ]

  it('los nombres recortados de metas caen en la fila del OFICIAL, con su nombre', () => {
    const m = matrizPorSucursal({
      indicadores: [METAS],
      valores: { m1: '50' },
      promedios: {},
      // Así vienen en el CSV de metas: en mayúsculas y sin artículo.
      metas: metasTiendas([
        { sucursal: 'ACACIAS', departamentos: 4, cumple: 3, cumpleUmbral: true },
        { sucursal: 'BOSQUE', departamentos: 4, cumple: 3, cumpleUmbral: true },
        { sucursal: 'CASTAÑO', departamentos: 4, cumple: 3, cumpleUmbral: true },
        { sucursal: 'CIRCULO MILITAR', departamentos: 4, cumple: 3, cumpleUmbral: true },
        { sucursal: 'EUROMAXX', departamentos: 4, cumple: 3, cumpleUmbral: true },
        { sucursal: 'VILLAS DE ARAGUA', departamentos: 4, cumple: 3, cumpleUmbral: false },
        { sucursal: 'LA MORA', departamentos: 4, cumple: 3, cumpleUmbral: true }
      ]),
      delivery: null,
      sucursales: CATALOGO
    })

    // UNA FILA POR OFICIAL (el catálogo completo), con el nombre del
    // catálogo — ni «ACACIAS» ni «Las Acacias» sueltas.
    expect(m.filas.map((f) => f.sucursal)).toEqual([
      'Circulo Militar',
      'El Bosque',
      'El Castaño',
      'Euromaxx Villas de Aragua',
      'IPSFA Barquisimeto',
      'IPSFA Maracay',
      'La Mora',
      'Las Acacias'
    ])
    // …y sus datos cayeron en la fila OFICIAL.
    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))
    expect(por.get('Las Acacias')).toEqual({ texto: '75', ok: true })
    expect(por.get('El Bosque')).toEqual({ texto: '75', ok: true })
    expect(por.get('El Castaño')).toEqual({ texto: '75', ok: true })
    expect(por.get('Circulo Militar')).toEqual({ texto: '75', ok: true })
    // EUROMAXX y VILLAS DE ARAGUA son la MISMA tienda del catálogo: gana
    // la última fila cargada de esa tienda.
    expect(por.get('Euromaxx Villas de Aragua')).toEqual({ texto: '75', ok: false })
    expect(por.get('La Mora')).toEqual({ texto: '75', ok: true })
    // Los dos IPSFA no traen metas en este archivo: quedan en «—», que es
    // lo esperado — lo que NO pasa es que se abran filas de más.
    expect(por.get('IPSFA Barquisimeto')?.texto).toBe('—')
    expect(por.get('IPSFA Maracay')?.texto).toBe('—')
    expect(m.filas.filter((f) => f.celdas[0].texto === '—')).toHaveLength(2)
  })

  it('los alias resuelven lo que era ambiguo para el cruce', () => {
    const m = matrizPorSucursal({
      indicadores: [METAS],
      valores: { m1: '50' },
      promedios: {},
      metas: metasTiendas([
        // El CSV de metas trae «IPSFA» a secas y «BARQUISIMETO»; el
        // Excel de delivery trae «BQTO». Los tres son Barquisimeto o
        // Maracay según el alias decidido a mano.
        { sucursal: 'IPSFA', departamentos: 4, cumple: 3, cumpleUmbral: true },
        { sucursal: 'BARQUISIMETO', departamentos: 4, cumple: 3, cumpleUmbral: true },
        { sucursal: 'BQTO', departamentos: 4, cumple: 3, cumpleUmbral: false }
      ]),
      delivery: null,
      sucursales: CATALOGO
    })
    expect(m.filas.map((f) => f.sucursal)).toEqual([
      'Circulo Militar',
      'El Bosque',
      'El Castaño',
      'Euromaxx Villas de Aragua',
      'IPSFA Barquisimeto',
      'IPSFA Maracay',
      'La Mora',
      'Las Acacias'
    ])
    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))
    // «IPSFA» es Maracay (alias) y «BARQUISIMETO»/«BQTO» son Barquisimeto
    // (alias el uno, contenido el otro)…
    expect(por.get('IPSFA Maracay')).toEqual({ texto: '75', ok: true })
    expect(por.get('IPSFA Barquisimeto')).toEqual({ texto: '75', ok: false })
    // …y ninguna fila se abrió de más.
    expect(m.filas).toHaveLength(8)
  })

  it('la puntuación del export no abre filas nuevas', () => {
    const m = matrizPorSucursal({
      indicadores: [METAS],
      valores: { m1: '50' },
      promedios: {},
      metas: metasTiendas([
        { sucursal: 'La Mora.', departamentos: 4, cumple: 3, cumpleUmbral: true },
        { sucursal: '  El  Bosque ', departamentos: 4, cumple: 3, cumpleUmbral: true }
      ]),
      delivery: null,
      sucursales: ['La Mora', 'El Bosque']
    })
    expect(m.filas.map((f) => f.sucursal)).toEqual(['El Bosque', 'La Mora'])
    expect(m.filas.every((f) => f.celdas[0].texto === '75')).toBe(true)
  })

  it('los grupos unen en las DOS direcciones: EUROMAXX (metas) es San Diego (catálogo)', () => {
    const m = matrizPorSucursal({
      indicadores: [METAS],
      valores: { m1: '50' },
      promedios: {},
      metas: metasTiendas([
        // En el archivo de metas salen con estos nombres…
        { sucursal: 'EUROMAXX', departamentos: 4, cumple: 3, cumpleUmbral: true },
        { sucursal: 'VILLAS DE ARAGUA', departamentos: 4, cumple: 3, cumpleUmbral: false }
      ]),
      delivery: null,
      // …y el catálogo (los oficiales, que son los que se imprimen) con
      // estos otros.
      sucursales: ['San Diego', 'Euromaxx Villas de Aragua', 'La Mora']
    })
    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))

    // EUROMAXX cae en San Diego…
    expect(por.get('San Diego')).toEqual({ texto: '75', ok: true })
    // …y VILLAS DE ARAGUA en Euromaxx Villas de Aragua (por contenido).
    expect(por.get('Euromaxx Villas de Aragua')).toEqual({ texto: '75', ok: false })
    // Con una fila por oficial, sin abrirlas de más.
    expect(m.filas.map((f) => f.sucursal)).toEqual([
      'Euromaxx Villas de Aragua',
      'La Mora',
      'San Diego'
    ])
  })

  it('las API de Talento Humano llenan sus columnas con su fila por tienda', () => {
    const ROTACION = ind({ id: 't1', clave: 'rotacion_personal', nombre: 'Rotación de personal', fuente: 'API' })
    const PERMISOS = ind({ id: 't2', clave: 'permisos_vigencia', nombre: 'Vigencia de los permisos', fuente: 'API' })
    const PRESUPUESTO = ind({ id: 't3', clave: 'presupuesto', nombre: 'Control del presupuesto', fuente: 'CSV' })

    const m = matrizPorSucursal({
      indicadores: [ROTACION, PERMISOS, PRESUPUESTO],
      valores: { t1: '50', t2: '100', t3: '0' },
      promedios: {},
      metas: null,
      delivery: null,
      sucursales: ['Acacias', 'La Mora'],
      importes: {
        rotacion_personal: {
          tipo: 'th',
          // UNA FILA POR TIENDA con su número.
          r: { filas: [
            { nombre: 'ACACIAS', valor: 3, ok: true },
            { nombre: 'La Mora', valor: 7, ok: false }
          ] }
        },
        permisos_vigencia: {
          tipo: 'th',
          // SIN número: el nombre viene concatenado con lo que es el permiso.
          r: { filas: [
            { nombre: 'ACACIAS · Permiso · INSOPESCA · Vigente', valor: null, ok: true },
            { nombre: 'ACACIAS · Permiso · Bomberos · Vencido', valor: null, ok: false },
            { nombre: 'La Mora · Permiso · INSOPESCA · Vigente', valor: null, ok: true }
          ] }
        },
        presupuesto: {
          tipo: 'th',
          // Trae ÁREAS: no cruzan con ninguna tienda.
          r: { filas: [{ nombre: 'RRHH', valor: null, ok: true }] }
        }
      }
    })

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas]))
    // Rotación: el número de SU fila…
    expect(por.get('Acacias')?.[0]).toEqual({ texto: '3', ok: true })
    expect(por.get('La Mora')?.[0]).toEqual({ texto: '7', ok: false })
    // Permisos: sin número → el % de SUS filas (1 de 2 = 50 %)…
    expect(por.get('Acacias')?.[1]).toEqual({ texto: '50%', ok: false })
    expect(por.get('La Mora')?.[1]).toEqual({ texto: '100%', ok: true })
    // …y el presupuesto (áreas) no se mezcla con ninguna tienda.
    expect(por.get('Acacias')?.[2]).toEqual({ texto: '—', ok: null })
    expect(por.get('La Mora')?.[2]).toEqual({ texto: '—', ok: null })
    // Sin filas de más, y las tres columnas con fuente real.
    expect(m.filas.map((f) => f.sucursal)).toEqual(['Acacias', 'La Mora'])
    expect(m.sinDesglose).toBe(0)
  })

  it('los NOMBRES REALES de las API cruzan con el catálogo (los4 que faltaban)', () => {
    const ROTACION = ind({ id: 'r1', clave: 'rotacion_personal', nombre: 'Rotación de personal', fuente: 'API' })
    // Así los trae la API / el Excel, y así están en el catálogo.
    const CATALOGO = ['San Diego', 'Euromaxx Villas de Aragua', 'IPSFA Maracay', 'IPSFA Barquisimeto']

    const m = matrizPorSucursal({
      indicadores: [ROTACION],
      valores: { r1: '100' },
      promedios: {},
      metas: null,
      delivery: null,
      sucursales: CATALOGO,
      importes: {
        rotacion_personal: {
          tipo: 'th',
          r: { filas: [
            { nombre: 'EUROMAXX (SAN DIEGO)', valor: 3, ok: true },
            { nombre: 'EUROMAXX (VILLAS)', valor: 4, ok: true },
            { nombre: 'I.P.S.F.A', valor: 2, ok: false },
            { nombre: 'BARQUISIMETO', valor: 1, ok: true }
          ] }
        }
      }
    })

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))
    // Las cuatro caen en SU fila oficial con el nombre del catálogo…
    expect(por.get('San Diego')).toEqual({ texto: '3', ok: true })
    expect(por.get('Euromaxx Villas de Aragua')).toEqual({ texto: '4', ok: true })
    expect(por.get('IPSFA Maracay')).toEqual({ texto: '2', ok: false })
    expect(por.get('IPSFA Barquisimeto')).toEqual({ texto: '1', ok: true })
    // …sin abrir filas de más (en orden alfabético, como se imprimen).
    expect(m.filas.map((f) => f.sucursal)).toEqual([
      'Euromaxx Villas de Aragua',
      'IPSFA Barquisimeto',
      'IPSFA Maracay',
      'San Diego'
    ])
  })

  it('SIN catálogo el cruce no se cae: las sucursales de la evaluación hacen de oficiales', () => {
    // El bug real de TH: el catálogo sólo lo cargaba Red de sucursales, en
    // Talento Humano llegaba VACÍO y —sin oficiales contra qué comparar—
    // `canonica` devolvía la llave tal cual: «EUROMAXX (SAN DIEGO)» no
    // resolvía «San Diego» y TODA la columna salía en «—».
    const ROTACION = ind({ id: 'r1', clave: 'rotacion_personal', nombre: 'Rotación de personal', fuente: 'API' })
    const EVAL = ind({ id: 'e1', clave: 'evaluacion_sucursal', nombre: 'Evaluación en sucursal' })

    const m = matrizPorSucursal({
      indicadores: [EVAL, ROTACION],
      valores: { e1: '90', r1: '50' },
      // La única fuente de nombres oficiales que sí está: la evaluación.
      promedios: { evaluacion_sucursal: prom([
        { sucursal: 'San Diego', promedio: 91 },
        { sucursal: 'La Mora', promedio: 88 }
      ]) },
      metas: null,
      delivery: null,
      sucursales: [], // ← el catálogo NO llegó (RPC caída o no-Red)
      importes: {
        rotacion_personal: {
          tipo: 'th',
          r: { filas: [
            { nombre: 'EUROMAXX (SAN DIEGO)', valor: 3.76, ok: true },
            { nombre: 'MORA', valor: 4.55, ok: true }
          ] }
        }
      }
    })

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas]))
    // Las dos columnas cruzan aunque no haya catálogo…
    expect(por.get('San Diego')?.[1]).toEqual({ texto: '3,8', ok: true })
    expect(por.get('La Mora')?.[1]).toEqual({ texto: '4,6', ok: true })
    expect(por.get('San Diego')?.[0]).toEqual({ texto: '91', ok: false })
    // …con los nombres oficiales de la evaluación, sin filas de más.
    expect(m.filas.map((f) => f.sucursal)).toEqual(['La Mora', 'San Diego'])
  })

  it('Reporte de monitores imprime EL % que cargó el Líder, por tienda', () => {
    const MONITORES = ind({
      id: 'r1',
      clave: 'reporte_monitores',
      nombre: 'Reporte de monitores',
      fuente: 'MANUAL',
      objetivo: 100
    })
    const entrada = {
      indicadores: [MONITORES],
      valores: { r1: '90' },
      promedios: {},
      metas: null,
      delivery: null,
      sucursales: ['Acacias', 'La Mora', 'San Diego']
    }

    const m = matrizPorSucursal({
      ...entrada,
      manuales: { reporte_monitores: { Acacias: 85, 'San Diego': 100 } }
    })
    // La columna deja de ser «manual»: tiene de dónde leer.
    expect(m.columnas[0].fuente).toBe('desglose')
    expect(m.sinDesglose).toBe(0)

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))
    // La que cargó sale con SU número, juzgada contra el objetivo…
    expect(por.get('Acacias')).toEqual({ texto: '85', ok: false })
    expect(por.get('San Diego')).toEqual({ texto: '100', ok: true })
    // …y la que no cargó sigue en «—»: no se le inventa un 0.
    expect(por.get('La Mora')).toEqual({ texto: '—', ok: null })

    // Sin nada cargado, la columna vuelve a «—» como cualquier manual.
    const vacia = matrizPorSucursal({ ...entrada, manuales: {} })
    expect(vacia.columnas[0].fuente).toBe('manual')
    expect(vacia.sinDesglose).toBe(1)
    expect(vacia.filas[0].celdas[0]).toEqual({ texto: '—', ok: null })
  })
})
