/**
 * EL ORDEN DE LAS PLANILLAS
 * -------------------------
 * El mismo ciclo de cualquier hoja de cálculo: tocás el encabezado y la
 * columna ordena ASC; otra vez, DESC; y vuelta a empezar. Vive aparte de
 * las tablas porque lo usan DOS (la de proveedores y la de espacios) y
 * porque la regla de comparar —números como números, texto como texto—
 * es la que hace que «10 contactos» no quede después de «2».
 */

/** El estado de orden de una tabla: qué columna y hacia dónde. */
export type Orden<T extends string = string> = { campo: T; dir: 'asc' | 'desc' }

/**
 * La próxima orden al tocar un encabezado: la primera vez ASC, después
 * DESC y vuelta a empezar. Tocar OTRA columna arranca en ASC.
 */
export function alternarOrden<T extends string>(actual: Orden<T>, campo: T): Orden<T> {
  return actual.campo === campo
    ? { campo, dir: actual.dir === 'asc' ? 'desc' : 'asc' }
    : { campo, dir: 'asc' }
}

/**
 * Ordena una COPIA de las filas por el valor de cada una. Los números
 * comparan como números y los textos como texto (en español): el valor
 * que devuelva la función es el que manda, así que hay que devolver `''`
 * y no `null` para lo que no tenga dato (si no, ordenaría como «null»).
 */
export function ordenarPor<T>(
  filas: readonly T[],
  valor: (fila: T) => string | number,
  dir: 'asc' | 'desc'
): T[] {
  const factor = dir === 'asc' ? 1 : -1
  return [...filas].sort((a, b) => {
    const va = valor(a)
    const vb = valor(b)
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * factor
    return String(va).localeCompare(String(vb), 'es') * factor
  })
}
