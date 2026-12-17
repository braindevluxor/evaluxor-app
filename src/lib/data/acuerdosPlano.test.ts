import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * SUBIR EL PLANO: LA IMAGEN O EL PDF CONVERTIDO
 *
 * El plano del módulo es un BITMAP (los espacios se posicionan en % sobre
 * él), así que un PDF no puede subirse tal cual. Este test protege el
 * contrato de `subirPlano`: el PDF pasa por el conversor y al bucket llega
 * SIEMPRE una imagen con su extensión; una imagen sube tal cual; y lo que
 * no es ninguna de las dos ni siquiera llega a tocar el storage.
 *
 * El conversor y el cliente de Supabase se mockean: el real abriría un
 * worker de pdf.js y hablaría con la nube.
 */
const upload = vi.hoisted(() => vi.fn())
const upsertTabla = vi.hoisted(() => vi.fn())
const convertir = vi.hoisted(() => vi.fn())

vi.mock('../supabase', () => ({
  supabase: {
    storage: { from: vi.fn(() => ({ upload })) },
    from: vi.fn(() => ({ upsert: upsertTabla }))
  }
}))
vi.mock('../pdfPlano', () => ({ pdfAPrimeraImagen: convertir }))

import { subirPlano } from './acuerdos'

beforeEach(() => {
  upload.mockReset().mockResolvedValue({ error: null })
  upsertTabla.mockReset().mockResolvedValue({ error: null })
  convertir.mockReset()
})

describe('subirPlano · el archivo que se SUBE', () => {
  it('un PDF se convierte en imagen ANTES de tocar el bucket', async () => {
    const convertida = new Blob(['png'], { type: 'image/png' })
    convertir.mockResolvedValue(convertida)
    const archivo = new File(['%PDF-1.4'], 'plano.pdf', { type: 'application/pdf' })

    const ruta = await subirPlano('suc-1', archivo)

    expect(convertir).toHaveBeenCalledTimes(1)
    expect(convertir).toHaveBeenCalledWith(archivo)
    // Lo que sube es la IMAGEN CONVERTIDA, con extensión de imagen.
    expect(upload).toHaveBeenCalledWith(
      expect.stringMatching(/^planos\/suc-1\/\d+\.png$/),
      convertida,
      { upsert: true }
    )
    expect(ruta).toMatch(/\.png$/)
    expect(upsertTabla).toHaveBeenCalledWith(expect.objectContaining({ sucursal_id: 'suc-1', imagen: ruta }))
  })

  it('una imagen sube tal cual, sin pasar por el conversor', async () => {
    const archivo = new File(['jpeg'], 'plano.jpg', { type: 'image/jpeg' })

    const ruta = await subirPlano('suc-1', archivo)

    expect(convertir).not.toHaveBeenCalled()
    expect(upload).toHaveBeenCalledWith(expect.stringMatching(/\.jpg$/), archivo, { upsert: true })
    expect(ruta).toMatch(/\.jpg$/)
  })

  it('lo que no es ni PDF ni imagen ni siquiera llega al bucket', async () => {
    const archivo = new File(['notas'], 'notas.txt', { type: 'text/plain' })

    await expect(subirPlano('suc-1', archivo)).rejects.toThrow(/Sólo se aceptan/)
    expect(upload).not.toHaveBeenCalled()
    expect(convertir).not.toHaveBeenCalled()
  })

  it('si el conversor falla, no se sube nada', async () => {
    convertir.mockRejectedValue(new Error('No se pudo leer el PDF: probá con otro archivo.'))
    const archivo = new File(['roto'], 'plano.pdf', { type: 'application/pdf' })

    await expect(subirPlano('suc-1', archivo)).rejects.toThrow(/No se pudo leer el PDF/)
    expect(upload).not.toHaveBeenCalled()
  })

  it('si el bucket rechaza, el error llega a la pantalla', async () => {
    upload.mockResolvedValue({ error: { message: 'Payload too large' } })
    const archivo = new File(['jpeg'], 'plano.jpg', { type: 'image/jpeg' })

    await expect(subirPlano('suc-1', archivo)).rejects.toEqual({ message: 'Payload too large' })
    // La fila del plano no se toca si la imagen no entró.
    expect(upsertTabla).not.toHaveBeenCalled()
  })
})
