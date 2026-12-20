import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * SUBIR Y ABRIR EL PLANO
 *
 * El PDF se sube TAL CUAL (no se convierte a imagen): así la vista lo
 * dibuja desde su vector y el zoom no pierde nitidez. Una imagen sube como
 * siempre, y lo que no es ninguna de las dos ni siquiera llega a tocar el
 * storage.
 *
 * El cliente de Supabase se mockea: el real hablaría con la nube.
 */
const upload = vi.hoisted(() => vi.fn())
const download = vi.hoisted(() => vi.fn())
const upsertTabla = vi.hoisted(() => vi.fn())

vi.mock('../supabase', () => ({
  supabase: {
    storage: { from: vi.fn(() => ({ upload, download })) },
    from: vi.fn(() => ({ upsert: upsertTabla }))
  }
}))

import { descargarPlano, subirPlano } from './acuerdos'

beforeEach(() => {
  upload.mockReset().mockResolvedValue({ error: null })
  download.mockReset().mockResolvedValue({ data: new Blob(['%PDF']), error: null })
  upsertTabla.mockReset().mockResolvedValue({ error: null })
})

describe('subirPlano · el archivo que se SUBE', () => {
  it('un PDF sube TAL CUAL, con extensión de PDF (para dibujarlo nítido)', async () => {
    const archivo = new File(['%PDF-1.4'], 'plano.pdf', { type: 'application/pdf' })

    const ruta = await subirPlano('suc-1', archivo)

    expect(upload).toHaveBeenCalledWith(
      expect.stringMatching(/^planos\/suc-1\/\d+\.pdf$/),
      archivo,
      { upsert: true }
    )
    expect(ruta).toMatch(/\.pdf$/)
    expect(upsertTabla).toHaveBeenCalledWith(expect.objectContaining({ sucursal_id: 'suc-1', imagen: ruta }))
  })

  it('una imagen sube tal cual, con su extensión', async () => {
    const archivo = new File(['jpeg'], 'plano.jpg', { type: 'image/jpeg' })

    const ruta = await subirPlano('suc-1', archivo)

    expect(upload).toHaveBeenCalledWith(expect.stringMatching(/\.jpg$/), archivo, { upsert: true })
    expect(ruta).toMatch(/\.jpg$/)
  })

  it('lo que no es ni PDF ni imagen ni siquiera llega al bucket', async () => {
    const archivo = new File(['notas'], 'notas.txt', { type: 'text/plain' })

    await expect(subirPlano('suc-1', archivo)).rejects.toThrow(/Sólo se aceptan/)
    expect(upload).not.toHaveBeenCalled()
  })

  it('si el bucket rechaza, el error llega a la pantalla y el plano no se registra', async () => {
    upload.mockResolvedValue({ error: { message: 'Payload too large' } })
    const archivo = new File(['jpeg'], 'plano.jpg', { type: 'image/jpeg' })

    await expect(subirPlano('suc-1', archivo)).rejects.toEqual({ message: 'Payload too large' })
    expect(upsertTabla).not.toHaveBeenCalled()
  })
})

describe('descargarPlano · abrirlo para dibujarlo', () => {
  it('baja el archivo del bucket tal cual (pdf.js necesita los datos)', async () => {
    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' })
    download.mockResolvedValue({ data: blob, error: null })

    const baja = await descargarPlano('planos/suc-1/123.pdf')

    expect(download).toHaveBeenCalledWith('planos/suc-1/123.pdf')
    expect(baja).toBe(blob)
  })

  it('si el bucket no lo entrega, el error es para quien lo sube', async () => {
    download.mockResolvedValue({ data: null, error: { message: 'not found' } })

    await expect(descargarPlano('planos/suc-1/perdido.pdf')).rejects.toThrow(/No se pudo abrir el plano/)
  })
})
