import { describe, expect, it } from 'vitest'
import { jsPDF } from 'jspdf'
import type { CierreIndicador, PromedioAutomatico } from '../data/cierres'
import type { ResultadoMetasSucursales } from '../cierresCompras'
import type { ResultadoTH } from '../cierresTalento'
import { matrizPorSucursal, pintarPaginaPorSucursal } from './cierrePorSucursal'

/** El PDF crudo, con los paréntesis que jsPDF escapa (mismo truco que en cierreKpi). */
function texto(pdf: jsPDF): string {
  return pdf.output().replace(/\\\(/g, '(').replace(/\\\)/g, ')')
}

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
    expect(m.filas[0].celdas).toMatchObject([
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
    expect(m.filas).toMatchObject([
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
    expect(m.filas).toMatchObject([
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
    expect(m.filas[0].celdas).toMatchObject([{ texto: '96', ok: true }])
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
    // catálogo — ni «ACACIAS» ni «Las Acacias» sueltas. El ORDEN es de
    // mayor a menor puntaje: la VERDE se lleva el peso completo y sube,
    // y los dos IPSFA —que no traen metas— se van al final.
    expect(m.filas.map((f) => f.sucursal)).toEqual([
      'Circulo Militar',
      'El Bosque',
      'El Castaño',
      'La Mora',
      'Las Acacias',
      'Euromaxx Villas de Aragua',
      'IPSFA Barquisimeto',
      'IPSFA Maracay'
    ])
    // …y sus datos cayeron en la fila OFICIAL.
    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))
    expect(por.get('Las Acacias')).toMatchObject({ texto: '75', ok: true })
    expect(por.get('El Bosque')).toMatchObject({ texto: '75', ok: true })
    expect(por.get('El Castaño')).toMatchObject({ texto: '75', ok: true })
    expect(por.get('Circulo Militar')).toMatchObject({ texto: '75', ok: true })
    // EUROMAXX y VILLAS DE ARAGUA son la MISMA tienda del catálogo: gana
    // la última fila cargada de esa tienda.
    expect(por.get('Euromaxx Villas de Aragua')).toMatchObject({ texto: '75', ok: false })
    expect(por.get('La Mora')).toMatchObject({ texto: '75', ok: true })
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
    // Las dos IPSFA son las ÚNICAS con dato: van arriba (la VERDE con el
    // peso completo primero); el resto, que no trae metas, se queda sin
    // puntaje y se lista en alfabético.
    expect(m.filas.map((f) => f.sucursal)).toEqual([
      'IPSFA Maracay',
      'IPSFA Barquisimeto',
      'Circulo Militar',
      'El Bosque',
      'El Castaño',
      'Euromaxx Villas de Aragua',
      'La Mora',
      'Las Acacias'
    ])
    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))
    // «IPSFA» es Maracay (alias) y «BARQUISIMETO»/«BQTO» son Barquisimeto
    // (alias el uno, contenido el otro)…
    expect(por.get('IPSFA Maracay')).toMatchObject({ texto: '75', ok: true })
    expect(por.get('IPSFA Barquisimeto')).toMatchObject({ texto: '75', ok: false })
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
    expect(por.get('San Diego')).toMatchObject({ texto: '75', ok: true })
    // …y VILLAS DE ARAGUA en Euromaxx Villas de Aragua (por contenido).
    expect(por.get('Euromaxx Villas de Aragua')).toMatchObject({ texto: '75', ok: false })
    // Con una fila por oficial, sin abrirlas de más. San Diego está
    // VERDE (peso completo) y se adelanta a Euromaxx, que está en rojo y
    // sólo prorratea; La Mora, sin datos, se va al final.
    expect(m.filas.map((f) => f.sucursal)).toEqual([
      'San Diego',
      'Euromaxx Villas de Aragua',
      'La Mora'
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
    // Rotación: el número de SU fila… y la VERDE aporta su peso aunque el
    // número no llegue al objetivo — la roja no aporta nada.
    expect(por.get('Acacias')?.[0]).toMatchObject({ texto: '3', ok: true, puntos: 10 })
    expect(por.get('La Mora')?.[0]).toMatchObject({ texto: '7', ok: false, puntos: 0 })
    // Permisos: sin número → el % de SUS filas (1 de 2 = 50 %)…
    expect(por.get('Acacias')?.[1]).toMatchObject({ texto: '50', ok: false, puntos: 0 })
    expect(por.get('La Mora')?.[1]).toMatchObject({ texto: '100', ok: true, puntos: 10 })
    // …y el presupuesto (áreas) no se mezcla con ninguna tienda.
    expect(por.get('Acacias')?.[2]).toMatchObject({ texto: '—', ok: null })
    expect(por.get('La Mora')?.[2]).toMatchObject({ texto: '—', ok: null })
    // Sin filas de más: las DOS jalan ahora (10 c/u) y el desempate es el
    // alfabético.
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
    // …y la VERDE aporta su peso aunque el número no llegue al objetivo
    // (la roja, en cambio, no aporta nada).
    expect(por.get('San Diego')).toMatchObject({ texto: '3', ok: true, puntos: 10 })
    expect(por.get('Euromaxx Villas de Aragua')).toMatchObject({ texto: '4', ok: true, puntos: 10 })
    expect(por.get('IPSFA Maracay')).toMatchObject({ texto: '2', ok: false, puntos: 0 })
    expect(por.get('IPSFA Barquisimeto')).toMatchObject({ texto: '1', ok: true, puntos: 10 })
    // …sin abrir filas de más: las tres que jalan (10 c/u) van primero en
    // orden alfabético y la que no, al final.
    expect(m.filas.map((f) => f.sucursal)).toEqual([
      'Euromaxx Villas de Aragua',
      'IPSFA Barquisimeto',
      'San Diego',
      'IPSFA Maracay'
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
    expect(por.get('San Diego')?.[1]).toMatchObject({ texto: '3,8', ok: true })
    expect(por.get('La Mora')?.[1]).toMatchObject({ texto: '4,6', ok: true })
    expect(por.get('San Diego')?.[0]).toMatchObject({ texto: '91', ok: false })
    // …con los nombres oficiales de la evaluación, sin filas de más. El
    // orden es por puntaje y San Diego evaluó mejor (91 vs 88).
    expect(m.filas.map((f) => f.sucursal)).toEqual(['San Diego', 'La Mora'])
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
      porSucursal: { reporte_monitores: { Acacias: 85, 'San Diego': 100 } }
    })
    // La columna deja de ser «manual»: tiene de dónde leer.
    expect(m.columnas[0].fuente).toBe('desglose')
    expect(m.sinDesglose).toBe(0)

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))
    // La que cargó sale con SU número, juzgada contra el objetivo…
    expect(por.get('Acacias')).toMatchObject({ texto: '85', ok: false })
    expect(por.get('San Diego')).toMatchObject({ texto: '100', ok: true })
    // …y la que no cargó se marca «S/D»: sin número, pero se ve que falta.
    expect(por.get('La Mora')).toMatchObject({ texto: 'S/D', ok: null })

    // Sin nada cargado, la columna vuelve a «—» como cualquier manual.
    const vacia = matrizPorSucursal({ ...entrada, porSucursal: {} })
    expect(vacia.columnas[0].fuente).toBe('manual')
    expect(vacia.sinDesglose).toBe(1)
    expect(vacia.filas[0].celdas[0]).toMatchObject({ texto: '—', ok: null })
  })

  it('cada celda trae los PUNTOS de su % con la MISMA regla de la nota', () => {
    // Uno PRORRATEA y el otro es «todo o nada»: los dos casos de la nota.
    const PROPORCIONAL = ind({
      id: 'p1',
      clave: 'distribucion_carnes',
      nombre: 'Distribución de carnes',
      fuente: 'MANUAL',
      proporcional: true,
      peso: 10,
      objetivo: 0 // ← como los puntos reales: sin meta, prorratea siempre
    })
    const BINARIO = ind({
      id: 'b1',
      clave: 'gestion_operativa',
      nombre: 'Gestión operativa',
      fuente: 'EVALUACION',
      proporcional: false,
      peso: 30,
      objetivo: 95
    })

    const m = matrizPorSucursal({
      indicadores: [PROPORCIONAL, BINARIO],
      valores: { p1: '40', b1: '96' },
      promedios: {
        gestion_operativa: prom([
          { sucursal: 'Acacias', promedio: 96 }, // llega a95 → peso entero
          { sucursal: 'El Bosque', promedio: 70 } // no llega →0
        ])
      },
      metas: null,
      delivery: null,
      sucursales: ['Acacias', 'El Bosque'],
      porSucursal: { distribucion_carnes: { Acacias: 40, 'El Bosque': 65 } }
    })

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas]))
    // PRORRATEA sin meta:10 ×40/100 =4 y10 ×65/100 =6,5. El color es
    // contra el PROMEDIO de la columna (52,5): Acacias abajo, El Bosque
    // arriba.
    expect(por.get('Acacias')?.[0]).toEqual({ texto: '40', ok: false, puntos: 4 })
    expect(por.get('El Bosque')?.[0]).toEqual({ texto: '65', ok: true, puntos: 6.5 })
    // BINARIO: quien llega se lleva el peso ENTERO (30, no 28,8)…
    expect(por.get('Acacias')?.[1]).toEqual({ texto: '96', ok: true, puntos: 30 })
    // …y quien no,0 puntos aunque tenga70 %.
    expect(por.get('El Bosque')?.[1]).toEqual({ texto: '70', ok: false, puntos: 0 })

    // La fila «Corte» lleva los puntos del % DECLARADO, con la misma regla.
    expect(m.columnas.map((c) => [c.declarado, c.puntos])).toEqual([
      [40, 4],
      [96, 30]
    ])

    // LOS PUNTOS TOTALES POR SUCURSAL: la suma de sus celdas.
    const porTienda = new Map(m.filas.map((f) => [f.sucursal, f.puntos]))
    expect(porTienda.get('Acacias')).toBe(34) //4 (carnes) +30 (gestión)
    expect(porTienda.get('El Bosque')).toBe(6.5) //6,5 +0
  })

  it('sin dato no hay puntos: la celda no promete lo que no se calculó', () => {
    const m = matrizPorSucursal({
      indicadores: [GESTION],
      valores: { g1: '' },
      promedios: { gestion_operativa: prom([{ sucursal: 'Acacias', promedio: null }]) },
      metas: null,
      delivery: null,
      sucursales: ['Acacias']
    })
    expect(m.filas[0].celdas[0]).toEqual({ texto: '—', ok: null, puntos: null })
    expect(m.columnas[0].puntos).toBeNull()
  })

  it('Inventario rellena TODAS sus celdas con el % declarado', () => {
    // Sus columnas son o de evaluación (con tiendas sin evaluaciones) o
    // importadas sin desglose: de cualquier forma, parte de la tabla
    // salía en «—» mientras el punto sí tenía número.
    const SALDOS = ind({
      id: 's1',
      clave: 'saldos_negativos',
      nombre: 'Saldos negativos',
      departamento: 'Inventario',
      fuente: 'CSV',
      peso: 15,
      objetivo: 100
    })
    const BOTES = ind({
      id: 'b1',
      clave: 'conciliacion_botes',
      nombre: 'Gestión de botes',
      departamento: 'Inventario',
      fuente: 'EVALUACION',
      proporcional: true,
      peso: 15,
      objetivo: 70
    })
    const CARNES = ind({
      id: 'c1',
      clave: 'distribucion_carnes',
      nombre: 'Distribución de carnes',
      departamento: 'Red de sucursales',
      fuente: 'MANUAL',
      peso: 10
    })

    const m = matrizPorSucursal({
      indicadores: [SALDOS, BOTES, CARNES],
      // Saldos en0, botes en20, carnes sin declarar.
      valores: { s1: '0', b1: '20', c1: '' },
      promedios: {
        // Sólo La Mora trae evaluación de botes.
        conciliacion_botes: prom([{ sucursal: 'La Mora', promedio: 100 }])
      },
      metas: null,
      delivery: null,
      sucursales: ['Acacias', 'La Mora']
    })

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas]))
    // La columna CSV sin desglose: el declarado en AMBAS tiendas.
    expect(por.get('Acacias')?.[0]).toEqual({ texto: '0', ok: false, puntos: 0 })
    expect(por.get('La Mora')?.[0]).toEqual({ texto: '0', ok: false, puntos: 0 })
    // La de evaluación: el relleno donde no hay dato —20 % con meta de70
    // no llega, así que0 puntos…
    expect(por.get('Acacias')?.[1]).toEqual({ texto: '20', ok: false, puntos: 0 })
    // …y el número de la tienda donde sí lo hay (100 % de un peso de15).
    expect(por.get('La Mora')?.[1]).toEqual({ texto: '100', ok: true, puntos: 15 })

    // Red NO se toca: su columna sin declarar sigue en «—».
    expect(por.get('Acacias')?.[2]).toEqual({ texto: '—', ok: null, puntos: null })
    // Y sólo la de Red cuenta como «sin desglose» para la nota.
    expect(m.sinDesglose).toBe(1)
  })

  it('Botes y Devoluciones muestran SU % declarado en cada tienda, no «—»', () => {
    const BOTES = ind({
      id: 'b1',
      clave: 'botes_red',
      nombre: 'Botes',
      fuente: 'EVALUACION',
      proporcional: true,
      objetivo: 70,
      peso: 5
    })
    const DEVOLUCIONES = ind({
      id: 'd1',
      clave: 'devoluciones_red',
      nombre: 'Devoluciones',
      fuente: 'EVALUACION',
      objetivo: 95,
      peso: 10
    })
    const CARNES = ind({
      id: 'c1',
      clave: 'distribucion_carnes',
      nombre: 'Distribución de carnes',
      fuente: 'MANUAL',
      peso: 10
    })

    const m = matrizPorSucursal({
      indicadores: [BOTES, DEVOLUCIONES, CARNES],
      // Botes sin declarar, Devoluciones en60, carnes sin nada.
      valores: { b1: '', d1: '60', c1: '' },
      promedios: {
        // Sólo La Mora trae evaluación de Botes: su número manda sobre el
        // relleno; Acacias se queda con el declarado.
        botes_red: prom([{ sucursal: 'La Mora', promedio: 90 }])
      },
      metas: null,
      delivery: null,
      sucursales: ['Acacias', 'La Mora']
    })

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas]))
    // Botes sin declarar →0% /0 en la tienda sin evaluación…
    expect(por.get('Acacias')?.[0]).toEqual({ texto: '0', ok: false, puntos: 0 })
    // …y la que SÍ trae evaluación manda SU número (90 % de un peso de5).
    expect(por.get('La Mora')?.[0]).toEqual({ texto: '90', ok: true, puntos: 4.5 })
    // Devoluciones declaró60 →60% /0 (no llega a95, así que0 puntos).
    expect(por.get('Acacias')?.[1]).toEqual({ texto: '60', ok: false, puntos: 0 })
    // Las demás columnas siguen en «—»: sólo éstas dos se rellenan.
    expect(por.get('Acacias')?.[2]).toEqual({ texto: '—', ok: null, puntos: null })
  })

  it('los prorrateados sin meta se colorean contra el PROMEDIO de su columna', () => {
    // No hay objetivo que juzgar, así que la única regla posible es
    // relativa: arriba del promedio de la columna, verde; abajo, rojo.
    const CARNES = ind({
      id: 'c1',
      clave: 'distribucion_carnes',
      nombre: 'Distribución de carnes',
      fuente: 'MANUAL',
      proporcional: true,
      peso: 10,
      objetivo: 0 // ← sin meta
    })
    const m = matrizPorSucursal({
      indicadores: [CARNES],
      valores: { c1: '50' },
      promedios: {},
      metas: null,
      delivery: null,
      // La Delta no carga: su celda no se colorea.
      sucursales: ['Alfa', 'Beta', 'Gamma', 'Delta'],
      porSucursal: { distribucion_carnes: { Alfa: 80, Beta: 50, Gamma: 20 } }
    })

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))
    // El promedio de la columna es50: Alfa y Beta quedan en verde…
    expect(por.get('Alfa')?.ok).toBe(true)
    expect(por.get('Beta')?.ok).toBe(true) // en el promedio exacto, entra
    // …y Gamma, por debajo, en rojo.
    expect(por.get('Gamma')?.ok).toBe(false)
    // Sin dato no hay nada que comparar: sigue gris.
    expect(por.get('Delta')?.ok).toBeNull()
  })

  it('las sucursales salen de MAYOR a MENOR puntaje, y las sin dato al final', () => {
    // El ORDEN de la tabla es el ranking: arriba la que más aporta,
    // abajo la que no tiene nada. Con el mismo puntaje (o sin ninguno)
    // manda el alfabético.
    const PROPORCIONAL = ind({
      id: 'p1',
      clave: 'distribucion_carnes',
      nombre: 'Distribución de carnes',
      fuente: 'MANUAL',
      proporcional: true,
      peso: 10,
      objetivo: 0
    })
    const m = matrizPorSucursal({
      indicadores: [PROPORCIONAL],
      valores: { p1: '50' },
      promedios: {},
      metas: null,
      delivery: null,
      // La Zeta no carga nada; Acacias y Beta empatan en8.
      sucursales: ['Zeta', 'Acacias', 'Beta', 'Gamma'],
      porSucursal: {
        distribucion_carnes: { Acacias: 80, Beta: 80, Gamma: 20 }
      }
    })

    expect(m.filas.map((f) => [f.sucursal, f.puntos])).toEqual([
      // Acacias y Beta empatan en8 → alfabético…
      ['Acacias', 8],
      ['Beta', 8],
      // …Gamma con menos…
      ['Gamma', 2],
      // …y la que no cargó, sin puntaje, al final.
      ['Zeta', null]
    ])
  })
})

describe('pintarPaginaPorSucursal · la columna que no se imprime', () => {
  const ROTACION = ind({
    id: 'th1',
    clave: 'rotacion',
    nombre: 'Rotación de personal',
    departamento: 'Talento Humano',
    fuente: 'CSV',
    objetivo: 95
  })
  const PRESUPUESTO = ind({
    id: 'th2',
    clave: 'presupuesto',
    nombre: 'Control del presupuesto',
    departamento: 'Talento Humano',
    fuente: 'CSV',
    peso: 15,
    objetivo: 100
  })

  it('saca Control del presupuesto de los títulos y de las celdas, pero no de los totales', () => {
    const m = matrizPorSucursal({
      indicadores: [ROTACION, PRESUPUESTO],
      // Los DOS llegan a su objetivo: 10 + 15 = 25 puntos en el pie.
      valores: { th1: '100', th2: '100' },
      promedios: {},
      metas: null,
      delivery: null,
      sucursales: ['Luxor Central'],
      porSucursal: {
        rotacion: { 'Luxor Central': 100 },
        presupuesto: { 'Luxor Central': 100 }
      }
    })

    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    pintarPaginaPorSucursal(pdf, m, {
      departamento: 'Talento Humano',
      periodo: '2026-11',
      cerradoEn: null,
      hoy: '22/12/2026'
    })
    const t = texto(pdf)

    // La columna NO se pinta: ni su título ni sus celdas…
    expect(t).not.toContain('100% / 15')
    // …mientras la otra sigue igual.
    expect(t).toContain('100% / 10')
    expect(t).toContain('Puntos totales')
    // Y el pie aclara que sus puntos SIGUEN en los totales: son la misma
    // cuenta con la que sale la nota.
    expect(t).toContain('no se muestra en esta cara')
  })

  it('la celda VERDE aporta el PESO COMPLETO, y la columna del pie sigue con la nota', () => {
    const ROTACION = ind({
      id: 'th9',
      clave: 'rotacion',
      nombre: 'Rotación de personal',
      departamento: 'Talento Humano',
      fuente: 'CSV',
      peso: 20,
      objetivo: 70,
      // Como la REAL de Talento Humano: proporcional, así que sin este
      // arreglo la verde daría 20 × 3 % = 0,6 en vez de sus 20.
      proporcional: true
    })
    const m = matrizPorSucursal({
      indicadores: [ROTACION],
      // El % declarado NO llega al objetivo: la columna no aporta…
      valores: { th9: '50' },
      promedios: {},
      metas: null,
      delivery: null,
      sucursales: ['Luxor Central'],
      importes: {
        rotacion: {
          tipo: 'th',
          // …pero la tienda está VERDE según su fuente.
          r: { filas: [{ nombre: 'Luxor Central', valor: 3, ok: true }] }
        }
      }
    })

    // La CELDA verde se lleva el PESO COMPLETO (20), no el prorrateo…
    expect(m.filas[0].celdas[0]).toMatchObject({ texto: '3', ok: true, puntos: 20 })
    expect(m.filas[0].puntos).toBe(20)
    // …y la columna del pie —la de la nota— sigue en 0.
    expect(m.columnas[0].puntos).toBe(0)
  })

  it('Evaluación en sucursal reparte los 25 de «presupuesto», prorrateados y sólo desde la tolerancia', () => {
    const EVALUACION = ind({
      id: 'ev1',
      clave: 'evaluacion_sucursal',
      nombre: 'Evaluación en sucursal',
      departamento: 'Talento Humano',
      fuente: 'EVALUACION',
      peso: 0,
      objetivo: 70,
      // La tolerancia que se carga en «Pesos y objetivos»: el mínimo.
      config: { tolerancia: 65 }
    })
    const PRESUPUESTO = ind({
      id: 'pr1',
      clave: 'presupuesto',
      nombre: 'Control del presupuesto',
      departamento: 'Talento Humano',
      fuente: 'CSV',
      peso: 25,
      objetivo: 100
    })
    const m = matrizPorSucursal({
      indicadores: [EVALUACION, PRESUPUESTO],
      valores: { ev1: '80', pr1: '0' },
      promedios: {
        evaluacion_sucursal: prom([
          { sucursal: 'Luxor Central', promedio: 80 },
          { sucursal: 'La Mora', promedio: 40 }
        ])
      },
      metas: null,
      delivery: null,
      sucursales: ['Luxor Central', 'La Mora']
    })

    const por = new Map(m.filas.map((f) => [f.sucursal, f.celdas[0]]))
    // La que llega a la tolerancia (80 ≥ 65) prorratea los 25: 20 puntos.
    expect(por.get('Luxor Central')).toMatchObject({ texto: '80', puntos: 20 })
    // La que se queda por debajo (40 < 65) no aporta nada.
    expect(por.get('La Mora')).toMatchObject({ texto: '40', puntos: 0 })
    // Y la columna del pie sigue con el peso del punto (0): la nota no
    // cambia — esto es sólo para esta cara.
    expect(m.columnas[0].puntos).toBe(0)
  })
})
