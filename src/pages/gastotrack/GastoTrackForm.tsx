import { useEffect, useState, type FormEvent } from 'react'
import {
  guardarGasto,
  type CatalogosGastos,
  type GastoTrack,
  type SesionGastoTrack,
} from '../../lib/data/gastotrack'
import { Button, Field, Input, Modal, Textarea } from '../../components/ui'

/**
 * EL FORMULARIO DE UN GASTO — alta y edición con la misma pieza.
 *
 * Los campos son los del CSV de AppSheet (los derivados DIA/MES/Año no:
 * se calculan de la fecha), salvo PROVEEDOR, que es nuevo: el sistema
 * viejo no lo traía como columna, así que las filas migradas lo traen
 * vacío y se completan desde acá. Los números se tipean como se leen en
 * Venezuela —«1.234,56»— y viajan como número; el TOTAL, si se deja en
 * blanco, se calcula solo como en la app vieja (monto ÷ tasa), que es
 * exactamente la cuenta que hace la columna TOTAL del CSV.
 */

interface Campos {
  fecha: string
  fecha_factura: string
  fecha_registro: string
  departamento: string
  sucursal: string
  concepto: string
  proveedor: string
  razon_social: string
  numero_factura: string
  metodo_pago: string
  monto_bs: string
  tasa_cambio: string
  conversion: string
  divisa: string
  total: string
  documento_adjunto: string
  observaciones: string
}

const VACIO: Campos = {
  fecha: new Date().toISOString().slice(0, 10),
  fecha_factura: '',
  fecha_registro: '',
  departamento: '',
  sucursal: '',
  concepto: '',
  proveedor: '',
  razon_social: '',
  numero_factura: '',
  metodo_pago: '',
  monto_bs: '',
  tasa_cambio: '',
  conversion: '',
  divisa: '',
  total: '',
  documento_adjunto: '',
  observaciones: '',
}

/**
 * Número a la venezolana: el separador que va ÚLTIMO es el decimal
 * («1.234,56» = mil doscientos treinta y cuatro con cincenta y seis), y
 * también acepta el formato plano («1234.56») por si se pega de otro lado.
 */
function aNumero(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, '')
  if (!t) return null
  let normal: string
  if (t.includes(',')) {
    normal = t.replace(/\./g, '').replace(',', '.')
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) {
    normal = t.replace(/\./g, '') // «1.234» sin coma = mil doscientos
  } else {
    normal = t
  }
  const n = Number(normal)
  return Number.isFinite(n) ? n : null
}

function deGasto(g: GastoTrack): Campos {
  return {
    ...VACIO,
    fecha: g.fecha ?? '',
    fecha_factura: g.fecha_factura ?? '',
    fecha_registro: g.fecha_registro ?? '',
    departamento: g.departamento,
    sucursal: g.sucursal,
    concepto: g.concepto,
    proveedor: g.proveedor,
    razon_social: g.razon_social,
    numero_factura: g.numero_factura,
    metodo_pago: g.metodo_pago,
    monto_bs: g.monto_bs ? String(g.monto_bs) : '',
    tasa_cambio: g.tasa_cambio ? String(g.tasa_cambio) : '',
    conversion: g.conversion ? String(g.conversion) : '',
    divisa: g.divisa,
    total: g.total ? String(g.total) : '',
    documento_adjunto: g.documento_adjunto,
    observaciones: g.observaciones,
  }
}

export function GastoTrackForm({
  open,
  sesion,
  gasto,
  catalogos,
  onClose,
  onGuardado,
}: {
  open: boolean
  sesion: SesionGastoTrack
  /** null = alta; con valor = edición. */
  gasto: GastoTrack | null
  catalogos: CatalogosGastos
  onClose: () => void
  onGuardado: () => void
}) {
  const [campos, setCampos] = useState<Campos>(VACIO)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Al abrir, la caja se llena con el gasto (o queda en la fecha de hoy y,
  // si el usuario tiene departamento asignado, en EL SUYO — que es lo único
  // que la base le va a dejar guardar igual).
  useEffect(() => {
    if (!open) return
    setCampos(
      gasto
        ? deGasto(gasto)
        : { ...VACIO, departamento: sesion.departamento }
    )
    setError(null)
  }, [open, gasto, sesion.departamento])

  const set = (clave: keyof Campos) => (valor: string) =>
    setCampos((c) => ({ ...c, [clave]: valor }))

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (cargando) return
    setError(null)

    if (!campos.fecha) {
      setError('La fecha es obligatoria.')
      return
    }
    if (!campos.concepto.trim()) {
      setError('Escribí el concepto del gasto.')
      return
    }

    const monto = aNumero(campos.monto_bs)
    const tasa = aNumero(campos.tasa_cambio)
    let total = aNumero(campos.total)
    // La cuenta de la app vieja: TOTAL = monto ÷ tasa. Sólo si el total
    // quedó en blanco y los dos lados están cargados.
    if (total === null && monto !== null && tasa !== null && tasa > 0) {
      total = Math.round((monto / tasa) * 100) / 100
    }

    const paraGuardar: Partial<GastoTrack> = {
      fecha: campos.fecha,
      fecha_factura: campos.fecha_factura || null,
      fecha_registro: campos.fecha_registro || null,
      departamento: campos.departamento.trim(),
      sucursal: campos.sucursal.trim(),
      concepto: campos.concepto.trim(),
      proveedor: campos.proveedor.trim(),
      razon_social: campos.razon_social.trim(),
      numero_factura: campos.numero_factura.trim(),
      metodo_pago: campos.metodo_pago.trim(),
      divisa: campos.divisa.trim(),
      documento_adjunto: campos.documento_adjunto.trim(),
      observaciones: campos.observaciones.trim(),
      ...(monto !== null ? { monto_bs: monto } : {}),
      ...(tasa !== null ? { tasa_cambio: tasa } : {}),
      ...(aNumero(campos.conversion) !== null ? { conversion: aNumero(campos.conversion)! } : {}),
      ...(total !== null ? { total } : {}),
    }

    setCargando(true)
    try {
      const r = await guardarGasto(sesion, paraGuardar, gasto?.id)
      if (!r.ok) {
        setError(
          r.motivo === 'sesion'
            ? 'Tu sesión expiró. Cierra y vuelve a entrar.'
            : r.motivo === 'fecha'
              ? 'La fecha no es válida.'
              : 'No se pudo guardar. Revisa los datos e intenta de nuevo.'
        )
        return
      }
      onGuardado()
    } finally {
      setCargando(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={gasto ? 'Editar gasto' : 'Nuevo gasto'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={cargando}>
            Cancelar
          </Button>
          <Button type="submit" form="gt-formo-gasto" disabled={cargando}>
            {cargando ? 'Guardando…' : 'Guardar gasto'}
          </Button>
        </div>
      }
    >
      <form id="gt-formo-gasto" onSubmit={enviar} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Fecha *">
            <Input type="date" value={campos.fecha} onChange={(e) => set('fecha')(e.target.value)} required />
          </Field>
          <Field label="Fecha de factura">
            <Input
              type="date"
              value={campos.fecha_factura}
              onChange={(e) => set('fecha_factura')(e.target.value)}
            />
          </Field>

          <Field label="Departamento *">
            <Input
              value={campos.departamento}
              onChange={(e) => set('departamento')(e.target.value)}
              disabled={Boolean(sesion.departamento)}
              list="gt-departamentos"
              placeholder="NOMINA, TRANSPORTE…"
              required
            />
            <datalist id="gt-departamentos">
              {catalogos.departamentos.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </Field>
          <Field label="Sucursal">
            <Input
              value={campos.sucursal}
              onChange={(e) => set('sucursal')(e.target.value)}
              list="gt-sucursales"
              placeholder="LUXOR (OFICINA), GUACARA…"
            />
            <datalist id="gt-sucursales">
              {catalogos.sucursales.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          <Field label="Concepto *" className="sm:col-span-2">
            <Input
              value={campos.concepto}
              onChange={(e) => set('concepto')(e.target.value)}
              placeholder="Centro médico, papelería, combustible…"
              required
            />
          </Field>

          <Field label="Proveedor" hint="Quién cobró el gasto">
            <Input
              value={campos.proveedor}
              onChange={(e) => set('proveedor')(e.target.value)}
              placeholder="CENTRO MÉDICO OCUPACIONAL LUISLAR, C.A."
            />
          </Field>
          <Field label="Razón social" hint="Quién pagó el gasto">
            <Input
              value={campos.razon_social}
              onChange={(e) => set('razon_social')(e.target.value)}
              placeholder="SUPERMERCADOS LUXOR, C.A."
            />
          </Field>

          <Field label="N° de factura">
            <Input
              value={campos.numero_factura}
              onChange={(e) => set('numero_factura')(e.target.value)}
              inputMode="numeric"
            />
          </Field>
          <Field label="Método de pago">
            <Input
              value={campos.metodo_pago}
              onChange={(e) => set('metodo_pago')(e.target.value)}
              list="gt-metodos"
              placeholder="Bolívares (Bs.)"
            />
            <datalist id="gt-metodos">
              {catalogos.metodos.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Field>

          <Field label="Monto en Bs." hint="Formato 1.234,56">
            <Input
              value={campos.monto_bs}
              onChange={(e) => set('monto_bs')(e.target.value)}
              inputMode="decimal"
              placeholder="0,00"
            />
          </Field>
          <Field label="Tasa de cambio">
            <Input
              value={campos.tasa_cambio}
              onChange={(e) => set('tasa_cambio')(e.target.value)}
              inputMode="decimal"
              placeholder="0,00"
            />
          </Field>

          <Field label="Conversión">
            <Input
              value={campos.conversion}
              onChange={(e) => set('conversion')(e.target.value)}
              inputMode="decimal"
              placeholder="0,00"
            />
          </Field>
          <Field label="Divisa">
            <Input
              value={campos.divisa}
              onChange={(e) => set('divisa')(e.target.value)}
              placeholder="US$ / vacío"
            />
          </Field>

          <Field label="Total (USD)" hint="Vacío = monto ÷ tasa, como la app vieja">
            <Input
              value={campos.total}
              onChange={(e) => set('total')(e.target.value)}
              inputMode="decimal"
              placeholder="0,00"
            />
          </Field>
          <Field label="Fecha de registro">
            <Input
              type="date"
              value={campos.fecha_registro}
              onChange={(e) => set('fecha_registro')(e.target.value)}
            />
          </Field>

          <Field label="Documento adjunto" className="sm:col-span-2" hint="Referencia o enlace del comprobante">
            <Input
              value={campos.documento_adjunto}
              onChange={(e) => set('documento_adjunto')(e.target.value)}
            />
          </Field>

          <Field label="Observaciones" className="sm:col-span-2">
            <Textarea
              rows={3}
              value={campos.observaciones}
              onChange={(e) => set('observaciones')(e.target.value)}
              placeholder="Nota libre sobre el gasto…"
            />
          </Field>
        </div>

        {error ? (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  )
}

export default GastoTrackForm
