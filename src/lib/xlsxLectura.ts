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

/** Lee un `.xlsx` y devuelve la matriz de SU hoja con datos. */
export async function leerMatrizXlsx(archivo: Blob): Promise<unknown[][]> {
  const hojas = await readXlsxFile(archivo)
  return hojas.find((h) => h.data?.length)?.data ?? []
}
