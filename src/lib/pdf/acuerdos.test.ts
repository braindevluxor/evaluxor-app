import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { jsPDF } from 'jspdf'
import type { AcuerdoConRelacion, Proveedor } from '../data/acuerdos'

/** Nombres de archivo con los que se intentó guardar. */
const guardados: string[] = []
/** Todo lo que el documento escribió, en orden (autoTable también pasa por acá). */
const textos: string[] = []

vi.mock('jspdf', async (importOriginal) => {
  const real = await importOriginal<typeof import('jspdf')>()
  // En `jspdf`, `save` se cuelga en cada instancia y cae a `fs.writeFileSync`
  // cuando no hay navegador: sin esto el test escribe un PDF en el disco.
  class JsPDFDePrueba extends real.jsPDF {
    constructor(...args: ConstructorParameters<typeof real.jsPDF>) {
      super(...args)
      const escribir = this.text.bind(this)
      this.text = ((...args: Parameters<jsPDF['text']>) => {
        const contenido = args[0]
        textos.push(Array.isArray(contenido) ? contenido.join(' ') : String(contenido))
        return escribir(...args)
      }) as jsPDF['text']
      this.save = ((nombre?: string) => {
        guardados.push(nombre ?? '')
      }) as jsPDF['save']
    }
  }
  return { ...real, jsPDF: JsPDFDePrueba }
})

const { buildContratoAcuerdo, buildRelacionPendientes, datosDeContrato, descargarContratoAcuerdo, descargarRelacionPendientes } =
  await import('./acuerdos')

// ---------------------------------------------------------------------------
// Datos de ejemplo: un acuerdo con corte el día 15, vigente.
// ---------------------------------------------------------------------------

const acuerdo: AcuerdoConRelacion = {
  id: 'ac-abcdef123456',
  espacio_id: 'esp-1',
  proveedor_id: 'prov-1',
  fecha_inicio: '2026-09-01',
  fecha_fin: '2027-01-31',
  monto_usd: 250,
  frecuencia: 'Mensual',
  dias_corte: [15, 30],
  tipo_pago: 'Nota de crédito',
  contrato: 'contratos/ac-1.pdf',
  created_at: '2026-09-01T10:00:00',
  activo: true,
  espacio: { id: 'esp-1', codigo: 'CM-010', detalle: 'Esquina', sucursal_id: 'suc-1', tipo_id: 'tipo-1' },
  proveedor: { id: 'prov-1', nombre: '100% HECHO EN VENEZUELA', color: '#2e6ab0' }
}

const proveedor: Proveedor = {
  id: 'prov-1',
  nombre: '100% HECHO EN VENEZUELA',
  rif: 'J-30123456-7',
  contacto: 'María González',
  telefono: '0414-1234567',
  correo: 'ventas@hechoenvenezuela.com',
  color: '#2e6ab0',
  activo: true,
  externo_id: null,
  termino_pago: '',
  n_contactos: 0,
  ultima_orden: null
}

const contrato = () =>
  datosDeContrato({
    acuerdo,
    proveedor,
    sucursalNombre: 'Las Mercedes',
    tipoEspacio: 'Góndola',
    fechaEmision: '2026-12-01'
  })

const relacion = {
  proveedor: {
    nombre: proveedor.nombre,
    rif: proveedor.rif,
    contacto: proveedor.contacto,
    telefono: proveedor.telefono,
    correo: proveedor.correo
  },
  fechaEmision: '2026-12-01',
  alcance: 'todas' as const,
  totales: { atrasado: 750, atrasadoCuotas: 3, hoy: 0, hoyCuotas: 0, exigible: 750, exigibleCuotas: 3 },
  futuras: { cantidad: 2, monto: 500 },
  filas: [
    { corte: '2026-09-15', diasAtraso: 77, espacio: 'CM-010', acuerdo: { desde: '2026-09-01', hasta: '2027-01-31' }, tipoPago: 'Nota de crédito', monto: 250 },
    { corte: '2026-10-15', diasAtraso: 47, espacio: 'CM-010', acuerdo: { desde: '2026-09-01', hasta: '2027-01-31' }, tipoPago: 'Nota de crédito', monto: 250 },
    { corte: '2026-11-15', diasAtraso: 16, espacio: 'CM-010', acuerdo: { desde: '2026-09-01', hasta: '2027-01-31' }, tipoPago: 'Nota de crédito', monto: 250 }
  ]
}

beforeEach(() => {
  guardados.length = 0
  textos.length = 0
})

describe('contrato de arrendamiento', () => {
  it('arma los datos con el MISMO cronograma que la app', () => {
    const datos = contrato()
    expect(datos.cronograma.length).toBeGreaterThan(0)
    // 15 y 30 de cada mes entre 01/09/2026 y 31/01/2027, sin repetir.
    expect(datos.cronograma[0]).toBe('2026-09-15')
    expect(new Set(datos.cronograma).size).toBe(datos.cronograma.length)
    expect(datos.codigo).toBe('ac-abcde')
    expect(datos.tieneAdjunto).toBe(true)
  })

  it('trae las partes, el espacio y la vigencia', () => {
    buildContratoAcuerdo(contrato())
    const cuerpo = textos.join('\n')

    expect(cuerpo).toContain('Contrato de arrendamiento de espacio comercial')
    expect(cuerpo).toContain('SUPERMERCADOS LUXOR')
    expect(cuerpo).toContain('100% HECHO EN VENEZUELA')
    expect(cuerpo).toContain('J-30123456-7')
    expect(cuerpo).toContain('CM-010 - Esquina')
    expect(cuerpo).toContain('Las Mercedes')
    expect(cuerpo).toContain('Góndola')
    expect(cuerpo).toContain('01/09/2026 al 31/01/2027')
  })

  it('escribe las condiciones, los días de corte en prosa y el cronograma', () => {
    buildContratoAcuerdo(contrato())
    const cuerpo = textos.join('\n')

    expect(cuerpo).toContain('1. OBJETO.')
    expect(cuerpo).toContain('3. MONTO Y FORMA DE PAGO.')
    // Los dos días de corte, ordenados y en palabras.
    expect(cuerpo).toContain('los días 15 y 30 de cada mes')
    expect(cuerpo).toContain('el viernes anterior')
    expect(cuerpo).toContain('Nota de crédito')
    expect(cuerpo).toContain('4. CRONOGRAMA DE PAGOS.')
    expect(cuerpo).toContain('15/09/2026')
    expect(cuerpo).toContain('6. TERMINACION.')
    expect(cuerpo).toContain('7. DOCUMENTACION.')
    // Y las dos firmas, con su renglón.
    expect(cuerpo).toContain('EL PROVEEDOR')
    expect(cuerpo).toContain('POR EL ARRENDADOR')
    expect(cuerpo).toContain('(Firma)')
  })

  it('un solo día de corte se escribe en singular', () => {
    buildContratoAcuerdo({
      ...contrato(),
      diasCorte: [10],
      cronograma: ['2026-12-10'],
      tieneAdjunto: false
    })
    const cuerpo = textos.join('\n')
    expect(cuerpo).toContain('el día 10 de cada mes')
    // Sin adjunto no se promete ningún documento escaneado.
    expect(cuerpo).not.toContain('obra el documento firmado')
  })

  it('con más de 30 cortes el cronograma se acota y lo dice', () => {
    const fechas: string[] = []
    for (let i = 0; i < 60; i++) {
      const mes = String((i % 12) + 1).padStart(2, '0')
      fechas.push(`202${6 + Math.floor(i / 12)}-${mes}-15`)
    }
    buildContratoAcuerdo({ ...contrato(), cronograma: fechas })
    const cuerpo = textos.join('\n')
    expect(cuerpo).toContain('... 40 corte(s) mas ...')
  })

  it('el nombre del archivo lleva el espacio y el proveedor', async () => {
    await descargarContratoAcuerdo(contrato())
    expect(guardados[0]).toBe('contrato-cm-010-100-hecho-en-venezuela-ac-abcde.pdf')
  })
})

describe('relación de pendientes por cobrar', () => {
  it('trae al proveedor, el alcance y los tres totales', () => {
    buildRelacionPendientes(relacion)
    const cuerpo = textos.join('\n')

    expect(cuerpo).toContain('Relacion de pendientes por cobrar')
    expect(cuerpo).toContain('100% HECHO EN VENEZUELA')
    expect(cuerpo).toContain('J-30123456-7')
    expect(cuerpo).toContain('Todas las cuotas exigibles')
    expect(cuerpo).toContain('Atrasado (vencido sin cobrar)')
    expect(cuerpo).toContain('Vence hoy')
    expect(cuerpo).toContain('Total exigible a la fecha')
    expect(cuerpo).toContain('750,00')
  })

  it('lista cada cuota con su atraso, su espacio y su monto, y cierra con el total', () => {
    buildRelacionPendientes(relacion)
    const cuerpo = textos.join('\n')

    expect(cuerpo).toContain('Detalle de las cuotas exigibles')
    expect(cuerpo).toContain('15/09/2026')
    expect(cuerpo).toContain('77 dia(s)')
    expect(cuerpo).toContain('CM-010')
    expect(cuerpo).toContain('01/09/2026 al 31/01/2027')
    expect(cuerpo).toContain('Total exigible: 750,00 USD en 3 cuota(s).')
    // Lo que queda afuera se informa, para que el número no se sienta raro.
    expect(cuerpo).toContain('Quedan afuera 2 cuota(s) futura(s) por 500,00 USD')
    expect(cuerpo).toContain('dolares (USD)')
  })

  it('con el filtro en atrasadas dice el alcance y las que vencen hoy quedan en Hoy', () => {
    buildRelacionPendientes({
      ...relacion,
      alcance: 'atrasadas',
      totales: { atrasado: 750, atrasadoCuotas: 3, hoy: 0, hoyCuotas: 0, exigible: 750, exigibleCuotas: 3 },
      filas: [{ ...relacion.filas[0], diasAtraso: null }]
    })
    const cuerpo = textos.join('\n')
    expect(cuerpo).toContain('Sólo cuotas atrasadas')
    expect(cuerpo).toContain('Hoy')
  })

  it('sin cuotas no se rompe: avisa en vez de dejar la hoja vacía', () => {
    expect(() => buildRelacionPendientes({ ...relacion, filas: [] })).not.toThrow()
    expect(textos.join('\n')).toContain('Sin cuotas exigibles a la fecha')
    expect(guardados).toHaveLength(0)
  })

  it('el nombre del archivo lleva el proveedor y la fecha', async () => {
    await descargarRelacionPendientes(relacion)
    expect(guardados[0]).toBe('relacion-pendientes-100-hecho-en-venezuela-2026-12-01.pdf')
  })
})
