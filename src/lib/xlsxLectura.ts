/**
 * LECTOR DE `.xlsx` PARA LOS CIERRES
 * -----------------------------------
 * `readXlsxFile` (read-excel-file 9.x) devuelve `Sheet[]` — `{sheet, data}`—
 * y NO la matriz cruda: si se le pasa eso a un parser, la fila 1 es un
 * objeto y no encuentra sus columnas. Acá se normaliza a la matriz de SU
 * hoja con datos — el mismo patrón que usaba la pantalla de Cierres.
 *
 * Vive en su propio módulo porque la pantalla de Cierres ya no importa
 * `read-xlsx-file` directamente (los Excel de Talento Humano pasaron a la
 * API y un test de fuente lo verifica): sólo el de Órdenes de compra
 * necesita abrir una planilla, y lo hace a través de ésta.
 */

import readXlsxFile from 'read-excel-file/browser'

/**
 * Lee un `.xlsx` y devuelve la matriz de SU hoja con datos.
 *
 * Con `hoja` se pide UNA en concreta (por nombre): los Excel con varias
 * hojas —como el de Compras— traen la primera de puro relleno, y quien
 * la necesita quiere LA SUYA. Si no está, se corta con el nombre en el
 * mensaje en vez de caer en otra hoja a ciegas.
 */
export async function leerMatrizXlsx(archivo: Blob, hoja?: string): Promise<unknown[][]> {
  const hojas = await readXlsxFile(archivo)
  if (hoja !== undefined) {
    const buscada = hojas.find((h) => h.sheet === hoja)
    if (!buscada || !buscada.data?.length) {
      throw new Error(
        `El archivo no tiene la hoja «${hoja}»: revisá que sea el reporte correcto.`
      )
    }
    return buscada.data
  }
  return hojas.find((h) => h.data?.length)?.data ?? []
}

/**
 * TODAS las hojas del archivo, por nombre: `{ espacios: [...], posiciones: [...] }`.
 *
 * Para los Excel de VARIAS hojas que se cruzan entre sí —como el de
 * Acuerdos comerciales, donde la hoja «posiciones» apunta a los espacios de
 * la hoja «espacios»—: leerlas por separado abriría el archivo dos veces y
 * nadie garantizaría que las dos lecturas sean de la misma planilla.
 */
export async function leerHojasXlsx(archivo: Blob): Promise<Record<string, unknown[][]>> {
  const hojas = await readXlsxFile(archivo)
  const salida: Record<string, unknown[][]> = {}
  for (const hoja of hojas) salida[hoja.sheet] = hoja.data ?? []
  return salida
}
