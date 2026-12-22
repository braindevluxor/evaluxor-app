/**
 * EL RANGO DE FECHAS DEL DASHBOARD de Métricas Dev.
 *
 * Piezas que el tablero usa juntas: `enRango` decide si un caso cae
 * dentro del «desde / hasta» —es el que alimenta TODO el tablero—. El
 * gráfico «Tickets por Concepto» ya NO tiene eje de tiempo (su eje X son
 * los conceptos), así que `semanasEntre`/`etiquetaSemana`/`lunesDe` y
 * `mesesEntre`/`etiquetaMes` quedan acá como helpers disponibles, sin
 * consumirlos en la pantalla.
 *
 * Todo el formato es 'YYYY-MM-DD' / 'YYYY-MM', que se compara
 * lexicográficamente — con la sola excepción de `lunesDe`, que necesita
 * el día de la semana (usa `Date` en UTC para que la zona horaria no
 * corra el día).
 */

/**
 * El caso cae dentro del RANGO. `desde`/`hasta` vienen del input date
 * ('YYYY-MM-DD') y vacío = sin límite de ese lado; por defecto los dos
 * están vacíos, así que el histórico completo entra.
 */
export function enRango(iso: string, desde: string, hasta: string): boolean {
  if (!iso) return false;
  const dia = iso.slice(0, 10);
  if (desde && dia < desde) return false;
  if (hasta && dia > hasta) return false;
  return true;
}

/**
 * Las claves 'YYYY-MM' de un mes a otro, inclusive — el eje del gráfico.
 *
 * `desde`/`hasta` se cortan al mes (si vienen completos, 'YYYY-MM-DD').
 * Si falta un extremo se corta en el otro —el componente es quien
 * rellena el hueco con el primer/último caso—; con los dos vacíos no
 * hay eje (devuelve []). El techo de 600 meses evita que un «desde»
 * absurdo pinte medio siglo.
 */
export function mesesEntre(desde: string, hasta: string): string[] {
  const ini = desde.slice(0, 7);
  const fin = hasta.slice(0, 7);
  const actual = ini || fin;
  if (!actual) return [];

  const claves: string[] = [];
  let mes = actual;
  for (let i = 0; i < 600; i++) {
    claves.push(mes);
    // Sin «hasta» el eje termina acá mismo: no hay hacia dónde seguir.
    if (!fin || mes >= fin) break;
    const [anio, numero] = mes.split('-').map(Number);
    const siguiente = numero === 12 ? `${anio + 1}-01` : `${anio}-${String(numero + 1).padStart(2, '0')}`;
    if (siguiente === mes) break;
    mes = siguiente;
  }
  return claves;
}

/** Los meses cortos en español: fijos, para que el eje NO dependa del ICU. */
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** 'YYYY-MM' → 'ene 26' (corto, con el año para no confundir). */
export function etiquetaMes(clave: string): string {
  const [anio, mes] = clave.split('-').map(Number);
  const corto = MESES_CORTOS[(mes || 1) - 1] ?? '';
  return `${corto} ${String(anio).slice(2)}`;
}

/**
 * El LUNES de la semana a la que pertenece el día ('YYYY-MM-DD').
 *
 * Se hace en UTC para que la zona horaria no corra el día: un caso
 * registrado el domingo de noche sigue cayendo en SU semana.
 */
export function lunesDe(dia: string): string {
  const [anio, mes, diaDelMes] = dia.split('-').map(Number);
  if (!anio || !mes || !diaDelMes) return dia;
  const fecha = new Date(Date.UTC(anio, mes - 1, diaDelMes));
  // getUTCDay():0 = domingo … 6 = sábado → el lunes es el0.
  const alLunes = (fecha.getUTCDay() + 6) % 7;
  fecha.setUTCDate(fecha.getUTCDate() - alLunes);
  return fecha.toISOString().slice(0, 10);
}

/**
 * Los LUNES de las semanas entre dos fechas, inclusive — el paso por
 * SEMANA de cualquier eje temporal. Hoy el gráfico de conceptos no lo
 * usa (su eje X son los conceptos); queda como helper, como `mesesEntre`.
 *
 * Mismo criterio que `mesesEntre`: con un extremo vacío se corta en el
 * otro, y el techo de 260 semanas (cinco años) evita un «desde» absurdo.
 */
export function semanasEntre(desde: string, hasta: string): string[] {
  const ini = desde ? lunesDe(desde) : '';
  const fin = hasta ? lunesDe(hasta) : '';
  const actual = ini || fin;
  if (!actual) return [];

  const claves: string[] = [];
  let semana = actual;
  for (let i = 0; i < 260; i++) {
    claves.push(semana);
    if (!fin || semana >= fin) break;
    const [anio, mes, dia] = semana.split('-').map(Number);
    const siguiente = new Date(Date.UTC(anio, mes - 1, dia + 7)).toISOString().slice(0, 10);
    if (siguiente === semana) break;
    semana = siguiente;
  }
  return claves;
}

/** 'YYYY-MM-DD' (un lunes) → '03 nov' (día y mes corto, sin año). */
export function etiquetaSemana(lunes: string): string {
  const [, mes, dia] = lunes.split('-').map(Number);
  if (!mes || !dia) return lunes;
  return `${String(dia).padStart(2, '0')} ${MESES_CORTOS[mes - 1] ?? ''}`;
}
