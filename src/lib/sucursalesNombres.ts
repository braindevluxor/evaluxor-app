/**
 * NOMBRES DE SUCURSALES: UN SOLO CRUCE PARA TODAS LAS FUENTES
 * ----------------------------------------------------------
 * La misma tienda viene con nombres distintos según de dónde salga:
 *
 *  · catálogo de la base: `Santa Rita`, `La Mora`, `Las Acacias`
 *  · CSV de metas:        `SANTA RITA`, `LA MORA`, `ACACIAS`
 *  · reporte de ventas:   `003 Supermercados Luxor, C.A. (Sta. Rita)`
 *  · Excel de delivery:   `BQTO`
 *
 * Acá viven las tres piezas con las que se cruzan: `llaveSucursal`
 * (la forma de comparar), `nucleoSucursal` (lo que queda del nombre del
 * reporte cuando se le saca el rótulo) y `canonica` (qué nombre oficiales
 * —el del catálogo— le corresponde). Las mismas funciones las usan la
 * tabla «Por sucursal» del PDF y el cruce ventas × metas de Compras.
 */

/**
 * GRUPOS: nombres con los que OTRAS fuentes llaman a la MISMA tienda.
 *
 * Van en llaves normalizadas y a mano porque son decisiones del negocio,
 * no deducibles: «IPSFA» cabe en las dos tiendas IPSFA, «BQTO» no está
 * contenido en ninguna y «Sta. Rita» es una abreviatura que nunca
 * contendrá a «santa rita».
 *
 * El grupo se lee en las DOS direcciones —si alguno de sus nombres es
 * el oficial del catálogo, ése manda—: así `EUROMAXX` (como está en el
 * archivo de metas) y `San Diego` (como está en el catálogo y en el
 * reporte de ventas) caen en la misma fila.
 */
const GRUPOS_SUCURSALES: readonly (readonly string[])[] = [
  // Abreviaturas del reporte de ventas.
  ['sta. rita', 'santa rita'],
  ['sta rita', 'santa rita'],
  // Decididos con el equipo.
  ['bqto', 'ipsfa barquisimeto'],
  ['ipsfa', 'ipsfa maracay'],
  ['euromaxx', 'san diego'],
  ['villas', 'villas de aragua']
]

/** `Acacías` / `ACACIAS` / `La Mora. ` → la misma llave para cruzar. */
export function llaveSucursal(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // La puntuación se ELIMINA —sin dejar espacio—: «La Mora.» queda
    // «La mora» y, sobre todo, «I.P.S.F.A» queda «ipsfa»: si los puntos
    // se reemplazaran por espacio, la sigla quedaría «i p s f a» y no
    // cruzaría con ninguna tienda.
    .replace(/[.,;:'"()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    // El artículo no cambia de qué tienda se habla: «Las Acacias» es
    // «ACACIAS» y «El Bosque» es «BOSQUE» — el mismo export en mayúsculas
    // y sin artículo.
    .replace(/^(el|la|los|las)\s+/, '')
}

/**
 * LO QUE QUEDA DEL NOMBRE de un reporte cuando se le saca el rótulo: el
 * número de tienda, la cadena y su «C.A.» — que son de la cabecera, no de
 * la tienda.
 *
 * Si el nombre trae el de la tienda ENTRE PARÉNTESIS, ése manda:
 * `005 Supermercados Luxor, C.A (San Diego)` → `san diego`. Si no, se
 * limpia lo que sobre: `002 Supermercado Casa San Juan C.A.` →
 * `casa san juan`.
 */
export function nucleoSucursal(texto: string): string {
  const crudo = String(texto ?? '').trim()
  const entreParentesis = crudo.match(/\(([^)]+)\)/)
  const elegido = entreParentesis ? entreParentesis[1] : crudo
  return llaveSucursal(
    elegido
      .replace(/^\d+[\s.)-]*/, '')
      .replace(/\b(supermercados?|luxor|c\.a|ca)\b\.?/gi, ' ')
  )
}

/**
 * LA LLAVE CANÓNICA contra los oficiales (el catálogo de la base o los
 * nombres del archivo de metas, según quién llame).
 *
 * En orden: el oficial directo; el GRUPO —si alguno de sus nombres es
 * oficial, ése manda, que es cómo se resuelven `EUROMAXX` ≡ `San Diego`
 * y `VILLAS` ≡ `Villas de Aragua`—; y recién por CONTENIDO —«mora» está
 * dentro de «la mora»— sólo con UN ÚNICO candidato: con dos no se mezcla
 * nada. Una fila de más es preferible a sumarle los números de una
 * tienda a otra.
 */
export function canonica(llave: string, oficiales: readonly string[]): string {
  if (!llave) return llave
  if (oficiales.includes(llave)) return llave
  for (const grupo of GRUPOS_SUCURSALES) {
    if (grupo.includes(llave)) {
      const oficial = grupo.find((m) => oficiales.includes(m))
      if (oficial) return oficial
    }
  }
  if (llave.length < 4) return llave
  const candidatos = oficiales.filter((o) => o.includes(llave) || llave.includes(o))
  return candidatos.length === 1 ? candidatos[0] : llave
}
