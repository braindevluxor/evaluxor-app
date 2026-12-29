import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { alcanzaElPunto, comoObtenerDe, notaDeCierre, type CierreIndicador } from './data/cierres'
import { VISTAS_MENU, vistaDeRuta } from './data/accesos'
import { ordenDeImportacion } from './cierresCompras'

function fuente(rel: string): string {
  // Los finales se NORMALIZAN: con `core.autocrlf=true` el archivo llega
  // con CRLF y una aserción con '\n' literal («'delivery'\n] as const»)
  // fallaría sólo en unas máquinas.
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
}

const pagina = fuente('../pages/Cierres.tsx')
const datos = fuente('./data/cierres.ts')
const merc = fuente('./cierresMercadeo.ts')
const form = fuente('../components/FormularioCierre.tsx')
const th = fuente('./cierresTalento.ts')
const consola = fuente('../components/layouts/ConsoleLayout.tsx')
const app = fuente('../App.tsx')
const sql = fuente('../../supabase/schema.sql')

/** Tres puntos de mentira: 25 + 15 + 60 = 100. El primero es automático. */
const indicadores: CierreIndicador[] = [
  { id: 'i1', departamento: 'Inventario', clave: 'conciliacion', nombre: 'Conciliación', fuente: 'EVALUACION', modulo: 'Movimientos del Inventario en sucursal', item: 'Muestra de conciliación', modulos: null, peso: 25, objetivo: 95, proporcional: false, banda_min: null, banda_max: null, sku_departamento: null, config: null, crecimiento_min: null, orden: 1, activo: true },
  { id: 'i2', departamento: 'Inventario', clave: 'saldos', nombre: 'Saldos negativos', fuente: 'CSV', modulo: null, item: null, modulos: null, peso: 15, objetivo: 100, proporcional: false, banda_min: null, banda_max: null, sku_departamento: null, config: null, crecimiento_min: null, orden: 2, activo: true },
  { id: 'i3', departamento: 'Inventario', clave: 'botes', nombre: 'Botes', fuente: 'EVALUACION', modulo: null, item: null, modulos: null, peso: 60, objetivo: 95, proporcional: false, banda_min: null, banda_max: null, sku_departamento: null, config: null, crecimiento_min: null, orden: 3, activo: true }
]

/** Los valores declarados, por CLAVE (que es como los guarda la pantalla). */
function declarados(valores: Record<string, number>): Record<string, number> {
  const mapa: Record<string, number> = {}
  for (const i of indicadores) if (valores[i.clave] !== undefined) mapa[i.id] = valores[i.clave]
  return mapa
}

describe('cierres · la regla de la nota', () => {
  it('suma los PESOS de los puntos que llegan a su objetivo', () => {
    // Los tres llegan: 25 + 15 + 60 = 100.
    const r = notaDeCierre(indicadores, declarados({ conciliacion: 100, saldos: 100, botes: 95 }))
    expect(r).toMatchObject({ nota: 100, aprobados: 3, faltantes: 0, pesosTotal: 100 })

    // Sólo los que llegan: la conciliación (25) y los botes (60).
    const parcial = notaDeCierre(indicadores, declarados({ conciliacion: 95, saldos: 99, botes: 96 }))
    expect(parcial).toMatchObject({ nota: 85, aprobados: 2 })
    // El de saldos quedó en 99 con objetivo 100: no aporta su peso.
    expect(parcial.nota).not.toBe(100)
  })

  it('un punto SIN DECLARAR no aprueba ni desaprueba: es faltante', () => {
    const r = notaDeCierre(indicadores, declarados({ conciliacion: 100, saldos: 100 }))
    expect(r.faltantes).toBe(1)
    expect(r.nota).toBe(40)
    expect(r.aprobados).toBe(2)
  })

  it('un campo en blanco o inválido no aprueba por accidente', () => {
    // NaN es lo que llega de un campo vacío o con una letra.
    expect(notaDeCierre(indicadores, { ...declarados({ conciliacion: 100 }), i2: Number.NaN }).faltantes).toBe(2)
    expect(notaDeCierre(indicadores, {}).faltantes).toBe(3)
    // Un cero declarado SÍ está declarado (y no aprueba si el objetivo es mayor).
    const cero = notaDeCierre(indicadores, declarados({ conciliacion: 0, saldos: 100, botes: 95 }))
    expect(cero.faltantes).toBe(0)
    // La conciliación declaró cero (objetivo 95) y no aporta; los otros dos
    // sí: 15 + 60.
    expect(cero.nota).toBe(75)
  })

  it('la suma de los pesos se muestra para poder exigir que dé 100', () => {
    expect(notaDeCierre(indicadores, {}).pesosTotal).toBe(100)
    const rotos = indicadores.map((i) => (i.clave === 'botes' ? { ...i, peso: 10 } : i))
    expect(notaDeCierre(rotos, {}).pesosTotal).toBe(50)
    // Los inactivos no cuentan ni en la nota ni en la suma.
    const sinBotes = indicadores.map((i) => (i.clave === 'botes' ? { ...i, activo: false } : i))
    expect(notaDeCierre(sinBotes, {}).pesosTotal).toBe(40)
  })

  it('un punto PROPORCIONAL aporta peso × %/100, y sólo si llega al objetivo', () => {
    // El caso de «Gestión de botes»: peso 9, objetivo 70.
    const gestor = indicadores.map((i) =>
      i.clave === 'botes' ? { ...i, nombre: 'Gestión de botes', peso: 9, objetivo: 70, proporcional: true } : i
    )
    const declarar = (botes: number) => notaDeCierre(gestor, { [gestor[2].id]: botes })

    // 85% de un peso 9 → 7,65 (no el peso completo).
    expect(declarar(85)).toMatchObject({ nota: 7.65, aprobados: 1 })
    // En el objetivo exacto → 70% del peso.
    expect(declarar(70).nota).toBe(6.3)
    // Por debajo del objetivo → 0, igual que cualquier otro punto.
    expect(declarar(69)).toMatchObject({ nota: 0, aprobados: 0 })
    // Los demás siguen con la regla de siempre: un punto NO proporcional de
    // peso 60 que llega aporta 60, no 60 × %/100.
    const mixto = gestor.map((i) => (i.clave === 'conciliacion' ? i : i))
    expect(notaDeCierre(mixto, { [mixto[0].id]: 100, [mixto[2].id]: 85 }).nota).toBe(25 + 7.65)
  })

  it('un punto con BANDA aprueba por DENTRO del rango, no por el objetivo', () => {
    // Rentabilidad de Importados: banda 80–95 (el objetivo 95 queda de
    // referencia, pero con banda no se usa).
    const conBanda = indicadores.map((i) =>
      i.clave === 'conciliacion' ? { ...i, banda_min: 80, banda_max: 95 } : i
    )
    const declarar = (v: number) => notaDeCierre(conBanda, { [conBanda[0].id]: v })

    // Dentro de la banda (y en los dos extremos) → aprueba: 25.
    expect(declarar(85)).toMatchObject({ nota: 25, aprobados: 1 })
    expect(declarar(80)).toMatchObject({ nota: 25 })
    expect(declarar(95)).toMatchObject({ nota: 25 })
    // FUERA de la banda → 0, aunque el objetivo (95) lo habría aprobado.
    expect(declarar(96)).toMatchObject({ nota: 0, aprobados: 0 })
    expect(declarar(79)).toMatchObject({ nota: 0, aprobados: 0 })
  })

  it('un extremo sólo de BANDA no es banda: manda el objetivo', () => {
    const unExtremo = indicadores.map((i) =>
      i.clave === 'conciliacion' ? { ...i, banda_min: 80, banda_max: null } : i
    )
    // Con la mitad de la banda cargada sigue la regla de siempre (95).
    expect(notaDeCierre(unExtremo, { [unExtremo[0].id]: 96 })).toMatchObject({ nota: 25 })
    expect(notaDeCierre(unExtremo, { [unExtremo[0].id]: 90 })).toMatchObject({ nota: 0 })
  })

  it('alcanzaElPunto: la banda manda sólo con LOS DOS extremos', () => {
    expect(alcanzaElPunto({ objetivo: 95, banda_min: 80, banda_max: 95 }, 85)).toBe(true)
    expect(alcanzaElPunto({ objetivo: 95, banda_min: 80, banda_max: 95 }, 96)).toBe(false)
    // Un extremo sólo no es banda: manda el objetivo (95), así que 90 no
    // llega — un dato a medias no puede dejar al punto sin forma de aprobar.
    expect(alcanzaElPunto({ objetivo: 95, banda_min: 80, banda_max: null }, 90)).toBe(false)
    expect(alcanzaElPunto({ objetivo: 95, banda_min: null, banda_max: 95 }, 90)).toBe(false)
    // Sin banda: la regla de siempre.
    expect(alcanzaElPunto({ objetivo: 95, banda_min: null, banda_max: null }, 95)).toBe(true)
    expect(alcanzaElPunto({ objetivo: 95, banda_min: null, banda_max: null }, 94)).toBe(false)
  })
})

describe('cierres · dónde vive', () => {
  it('tiene entrada en el menú (dentro de Resultados), ruta propia y se puede vetar por persona', () => {
    expect(consola).toContain("to: '/cierres'")
    expect(consola).toContain("roles: ['LIDER', 'EVALUADOR']")
    expect(consola).toContain("'/cierres': {")
    // El enlace es un HIJO de Resultados con el nombre nuevo; la sección
    // «Cierres» (que era un solo enlace) ya no existe en el menú.
    expect(consola).toContain("label: 'Cierre de KPI'")
    expect(consola).toMatch(/seccion: 'Resultados', items: \[[\s\S]{0,700}to: '\/cierres'/)
    expect(consola).not.toContain("seccion: 'Cierres'")
    expect(consola).not.toContain("label: 'Indicadores', icon: <ClipboardCheck")
    expect(app).toContain('path="/cierres"')
    // Los MISMOS dos roles que la RLS del bloque.
    expect(app).toMatch(/path="\/cierres"[\s\S]{0,200}roles=\{\[\s*'LIDER',\s*'EVALUADOR'\s*\]/)
    // La clave de acceso, para poder vetar la sección desde Usuarios.
    expect(vistaDeRuta('/cierres')).toBe('cierres')
    expect(VISTAS_MENU.map((v) => v.clave)).toContain('cierres')
  })

  it('la pantalla declara punto por punto, muestra la nota y la aplica al cerrar', () => {
    expect(pagina).toContain('notaDeCierre')
    expect(pagina).toContain('Cerrar y aplicar al bono')
    expect(pagina).toContain('cerrarCierre')
    // Antes de cerrar pregunta cuántos pagos recibirían la nota.
    expect(pagina).toContain('pagosPendientesDe')
    expect(pagina).toContain('No hay pagos de bono pendientes')
    // Y no deja cerrar con puntos sin declarar.
    expect(pagina).toContain('faltan para poder cerrar')
    // Los pesos y objetivos los edita sólo el Líder.
    expect(pagina).toContain('guardarPesoObjetivo')
    expect(pagina).toContain("puedeEditarPesos = rol === 'LIDER'")
    // La misma cerradura que la RLS.
    expect(pagina).toContain('puedeEvaluar(rol)')
  })

  it('el desglose se llama «Detalles» y un punto a nivel de módulo abre columnas por ÍTEM', () => {
    // La etiqueta: ya no dice «Por sucursal» (una evaluación de departamento
    // no es de ninguna sucursal). Se protege el STRING del botón: la frase
    // vive en los comentarios de la página del PDF por sucursal.
    expect(pagina).toContain('Detalles')
    expect(pagina).not.toContain("'Por sucursal'")
    expect(pagina).toContain('aria-label={`Ver detalle de ${i.nombre}`}')
    // Un punto MODULO no tiene SKU: sus columnas son los ítems del módulo.
    // Hay DOS formas de llegar —`MODULO` (un módulo con item null) y
    // `MODULOS` (un array, el de «Evaluación del CENDIS» de Almacén)— y
    // las DOS abren columnas: sin aceptar las dos, el CENDIS de Almacén
    // seguía saliendo sin ningún desglose por ítem.
    expect(pagina).toContain("prom?.tipoItem === 'MODULO' || prom?.tipoItem === 'MODULOS'")
    expect(pagina).toContain('columnasModulo')
    expect(pagina).toContain('por_item')
    expect(pagina).toContain('celdaModulo')
    // Y la fila trae el % de cada ítem, con «—» si esa unidad no lo puntuó.
    expect(pagina).toContain('s.por_item?.[c]')
    expect(pagina).toContain('prom?.por_item?.[c]')
    // El título de la tabla ya no dice «por sucursal».
    expect(pagina).toContain('Detalle · {etiquetaPeriodo(periodo)}')
    expect(pagina).not.toContain('Resultado por sucursal')
  })

  it('Gestión operativa desglosa por EVALUACIÓN (sucursal, fecha, puntaje), no por ítem', () => {
    // Su módulo «Operaciones de sucursal» tiene TREINTA ítems: una tabla de
    // treinta columnas no se lee, así que el punto pide una fila por
    // evaluación — y esa es la única forma de traer la FECHA.
    expect(pagina).toContain('function detalleDeModulo(')
    expect(pagina).toContain(`indicador.config?.detalle === 'evaluaciones' ? 'evaluaciones' : 'item'`)
    expect(pagina).toContain("const esPorItem = esModulo && detalleModulo === 'item'")
    expect(pagina).toContain('<th className="py-1 pr-4">Fecha de evaluación</th>')
    expect(pagina).toContain('<th className="py-1 pr-4 text-right">Puntaje final</th>')
    // El total sigue siendo el del punto (promedio por sucursal), y el pie
    // lo explica en vez de decir «promedio simple de esta lista».
    expect(pagina).toContain('{esPorEvaluacion ? null : esModulo ? (')
    // La RPC trae la fila por evaluación…
    expect(datos).toContain('por_evaluacion?: { sucursal: string; fecha: string; puntaje: number }[]')
    // …y la semilla marca los DOS puntos que la piden.
    expect(sql).toContain(`('Red de sucursales', 'gestion_operativa')`)
    expect(sql).toContain(`('Talento Humano', 'evaluacion_sucursal')`)
    // El CENDIS NO: sus tres ítems sí se leen y su detalle sigue por ítem.
    expect(sql).not.toContain(`('Almacén y logistica', 'evaluacion_cendis')`)
  })

  it('el corte (período, departamento y la acción) vive en la BARRA, no en la página', () => {
    // Los dos selectores y el botón del cierre se cuelgan por portal del
    // header de la consola: la página queda sólo con los indicadores.
    expect(pagina).toContain('<PortalCabecera>')
    expect(pagina).toContain("from '../components/PortalCabecera'")
    expect(pagina).toContain('aria-label="Período del cierre"')
    expect(pagina).toContain('aria-label="Departamento del cierre"')
    // Los dos anulan el estilo de FOCO del componente Select (trae
    // `focus:border-primary` y con eso quedaba el CUADRO MARCADO al
    // enfocar el selector); el foco por teclado se sigue viendo con
    // el outline.
    expect(pagina.split('focus:border-transparent focus:bg-transparent').length - 1).toBe(2)
    expect(pagina).toContain('focus-visible:outline-2')
    // La tarjeta superior de la página ya no existe.
    expect(pagina).not.toContain('EL CORTE: período y departamento')
  })

  it('el SQL trae el bloque, los seis de Inventario y la RPC que escribe la nota', () => {
    expect(sql).toContain('Archivo consolidado: cierres-indicadores.sql')
    // La regla vive en la base, no sólo en la pantalla.
    expect(sql).toContain('create or replace function public.cerrar_indicadores(p_periodo text, p_departamento text)')
    expect(sql).toContain('create or replace function public.cierre_pagos_pendientes(p_periodo text, p_departamento text)')
    // El trigger que hace que un cerrado no se toque.
    expect(sql).toContain('create trigger cierre_cerrado_abierta')
    expect(sql).toContain('create trigger cierre_valor_cerrado')
    // Los seis puntos, con sus fuentes y pesos que suman 100.
    for (const clave of [
      'conciliacion_inventario',
      'saldos_negativos',
      'conciliacion_devoluciones',
      'devoluciones_25_dias',
      'conciliacion_botes',
      'transferencias_abiertas'
    ]) {
      expect(sql, clave).toContain(`'${clave}'`)
    }
    // Y la nota a los pagos del período y departamento.
    expect(sql).toContain('and departamento = p_departamento')
    expect(sql).toContain("and estado = 'PENDIENTE'")
  })

  it('los datos cargan y guardan por la RLS del bloque, no por una tabla abierta', () => {
    expect(datos).toContain(".from('cierre')")
    expect(datos).toContain(".from('cierre_valor')")
    expect(datos).toContain(".from('cierre_indicador')")
    // El cierre va por RPC: es la única que puede tocar `bonos_pago`.
    expect(datos).toContain("supabase.rpc('cerrar_indicadores'")
    expect(datos).toContain("supabase.rpc('cierre_pagos_pendientes'")
  })

  it('el punto de conciliación sale de las evaluaciones, no de la mano', () => {
    // El catálogo guarda de QUÉ módulo e ítem se toma el promedio…
    expect(sql).toContain('add column if not exists modulo text')
    expect(sql).toContain('add column if not exists item text')
    expect(sql).toContain("'Movimientos del Inventario en sucursal'")
    expect(sql).toContain('Muestra de conciliación del inventario')
    // LA SEGUNDA conciliación —devoluciones— va por el MISMO mecanismo, con
    // su propio puntero al ítem «Devoluciones» del mismo módulo.
    expect(sql).toContain("and clave = 'conciliacion_devoluciones'")
    expect(sql).toContain("item = 'Devoluciones'")
    // …y la RPC promedia por FECHA de evaluación, con la misma cuenta que
    // la app (Match / Total SKU sobre los productos escaneados).
    expect(sql).toContain('create or replace function public.cierre_promedios(p_periodo text, p_departamento text)')
    expect(sql).toContain("e.fecha < v_desde + interval '1 month'")
    expect(sql).toContain("jsonb_array_elements(r.valor -> 'productos')")
    expect(datos).toContain("supabase.rpc('cierre_promedios'")
    // La pantalla lo pinta como automático y lo declara sola al cargar.
    expect(pagina).toContain('promediosDe')
    expect(pagina).toContain('esAutomatico')
    expect(pagina).toContain('Automático')
    expect(pagina).toContain('detalleAutomatico')
  })

  it('el punto automático se DESPLIEGA con el detalle', () => {
    // El botón en la fila y la fila extendida con la tabla por tienda.
    // La etiqueta ya no dice «Por sucursal»: una evaluación de departamento
    // no es de ninguna sucursal (la frase del PDF es OTRA cosa, y ésta
    // protege el string del botón).
    expect(pagina).toContain('Detalles')
    expect(pagina).not.toContain("'Por sucursal'")
    expect(pagina).toContain('aria-expanded={desplegado === i.clave}')
    expect(pagina).toContain('Detalle · {etiquetaPeriodo(periodo)}')
    expect(pagina).toContain('sucursalesDelPeriodo')
    // La RPC trae el desglose JUNTO con el promedio del período: una sola
    // ida a la base, y las dos lecturas no pueden discordarse.
    expect(sql).toContain("'sucursales', v_sucursales")
    expect(sql).toContain('por_sucursal as (')
    expect(datos).toContain('sucursales: {')
    // El desglose por tienda trae LOS SKU en sus cinco cubetas (la MISMA
    // regla que `desgloseSku` de la app) y la pantalla los pinta.
    expect(sql).toContain("'conciliados', ps.conciliados")
    expect(sql).toContain("'sku', v_sku")
    expect(pagina).toContain('SKU escaneados')
    expect(pagina).toContain('Conciliados')
    expect(pagina).toContain('Sobrantes')
    expect(pagina).toContain('Faltantes')
    expect(pagina).toContain('celdaSku')
    // Y aclara el criterio: el total es el PROMEDIO SIMPLE de la lista de
    // tiendas (cada una pesa lo mismo) — así lo calcula la RPC.
    expect(pagina).toContain('Total del período')
    expect(pagina).toContain('promedio simple')
    expect(sql).toContain('round(avg(promedio), 2)')
    // Además sólo cuentan las evaluaciones CON información del ítem: el caso
    // de dos evaluaciones de la misma tienda con una sola con datos.
    expect(sql).toContain('having count(*) filter')
    expect(sql).toContain("'informativo'")
    expect(pagina).toContain('sin información')
  })

  it('el punto de saldos negativos se importa de su CSV', () => {
    // El botón en la fila del punto (con el cierre abierto) y la regla pura
    // en su propio archivo, con la cabecera del reporte real.
    expect(pagina).toContain('Importar CSV')
    expect(pagina).toContain('saldosNegativosDelCsv')
    expect(pagina).toContain("'saldos_negativos'")
    const csv = fuente('./cierresCsv.ts')
    expect(csv).toContain("'Cantidad en Mano'")
    expect(csv).toContain("'Ult. Cant. Recibida'")
    // LA REGLA binaria: 100 sólo sin rezagados; con fecha vacía, nada.
    expect(csv).toContain('rezagados === 0 ? 100 : 0')
    expect(csv).toContain('conFecha === 0 ? null')
    // SIN tag en ESTA fila: lo dicen el botón (con color) y la línea de
    // resultado, con cuántos no cumplen y la fecha de la importación.
    expect(pagina).toContain('bg-primary px-2.5 py-1')
    expect(pagina).toContain('registros no cumplen')
    expect(pagina).toContain('Descargar')
    // El % de este punto NO se teclea: queda pegado al resultado de la
    // importación (mismo tratamiento visual que un punto automático).
    expect(pagina).toContain('const importable')
    expect(pagina).toContain('no se edita a mano')
    // El punto de API tampoco tiene campo: su % sale de la consulta y no
    // se teclea (la condición de sólo-lectura lo incluye).
    // El campo % declarado es de sólo lectura para los que NO se
    // teclean: automático, importado, API, formulario, fuente externa y
    // (desde ahora) el desglose por sucursal — SALVO en modo MODIFICAR,
    // donde todos se vuelven campo (es lo que pide quien corrige un
    // corte). Va en varias líneas, por eso el regex y no un `toContain`.
    expect(pagina).toMatch(
      /!modificando &&\s*\(esAutomatico\(i\) \|\|\s*importable \|\|\s*esApi \|\|\s*esFormulario \|\|\s*saleDeFuenteExterna \|\|\s*esDesgloseManual\(i\.clave\)\) \? \(/
    )
    // Y la fila DESPLEGABLE por localización —el mismo modelo del detalle
    // por sucursal de las conciliaciones—: SKU, unidades, no cumplen y
    // resultado, con el total del período arriba.
    expect(csv).toContain('localizaciones')
    expect(pagina).toContain('Por localización')
    expect(pagina).toContain('Desglose por localización')
    expect(pagina).toContain('Total del período')
    expect(pagina).toContain('unidades en negativo')
    // El archivo queda en el bucket privado `cierres` y baja desde ahí.
    expect(datos).toContain("from('cierres')")
    expect(datos).toContain('subirCsvCierros')
    expect(datos).toContain('leerCsvCierros')
    expect(datos).toContain('descargarCsvCierros')
    expect(sql).toContain("values ('cierres', 'cierres', false)")
    expect(sql).toContain("bucket_id = 'cierres' and (public.es_lider() or public.es_evaluador())")
  })

  it('Devoluciones con más de 25 días se importa de su CSV, con corte al fin del período', () => {
    // La MISMA máquina de importación, con SU regla: el parser vive en el
    // archivo puro y la pantalla sólo lo despacha por clave.
    expect(pagina).toContain('devoluciones25DelCsv')
    expect(pagina).toContain('finDePeriodo')
    expect(pagina).toContain("'devoluciones_25_dias'")
    expect(pagina).toContain('pasan de 25 días')
    expect(pagina).toContain('Desglose por sucursal')
    const csv = fuente('./cierresCsv.ts')
    // La cabecera REAL del reporte y la unidad: un N° agrupa sus renglones.
    expect(csv).toContain("'N° Devolución'")
    expect(csv).toContain('porNumero')
    // El corte es el ÚLTIMO DÍA del período y la regla es binaria.
    expect(csv).toContain('dias > 25')
    expect(csv).toContain('vencidas === 0 ? 100 : 0')
    // Y el reporte sale en ANSI: se decodifica con respaldo a Windows-1252.
    expect(csv).toContain('windows-1252')
  })

  it('Transferencias abiertas se importa de su CSV: vacío de recepción = falta', () => {
    // La MISMA máquina, con SU regla: una transferencia es un «N°
    // Transferencia» —los renglones que comparten número son la misma y se
    // cuentan una sola vez— y el punto es binario.
    expect(pagina).toContain('transferenciasAbiertasDelCsv')
    expect(pagina).toContain("'transferencias_abiertas'")
    expect(pagina).toContain('transferencias abiertas')
    const csv = fuente('./cierresCsv.ts')
    expect(csv).toContain("'Fecha Recepción'")
    // LA AGRUPACIÓN POR NÚMERO: es la regla nueva.
    expect(csv).toContain("'N° Transferencia'")
    expect(csv).toContain('const porNumero = new Map')
    expect(csv).toContain('const transferencias = porNumero.size')
    expect(csv).toContain('porcentaje: transferencias === 0 ? null : faltas === 0 ? 100 : 0')
    // Y el DESGLOSE por «Localizacion Origen» — la misma máquina
    // desplegable de los otros dos puntos.
    expect(csv).toContain("'Localizacion Origen'")
    expect(csv).toContain('SucursalTransferencias')
    // El desglose CSV abre con el MISMO botón que los automáticos.
    expect(pagina).toContain('Detalles')
    expect(pagina).toContain('Sin fecha de recepción')
    // La línea de la fila y la tabla cuentan TRANSFERENCIAS, no renglones.
    expect(pagina).toContain('{imp.r.transferencias ?? imp.r.filas}')
    expect(pagina).toContain('{s.transferencias ?? s.filas}')
  })

  it('Rotación del inventario se importa de su CSV: stock fuera de tope = falta', () => {
    // Mismo reporte que Saldos, OTRA regla: sólo `Cantidad en Mano` > 0 y su
    // `Ult. Cant. Recibida` no puede pasar de 90 días hasta el corte.
    const csv = fuente('./cierresCsv.ts')
    expect(csv).toContain('export function rotacionDelCsv')
    expect(csv).toContain("'Cantidad en Mano'")
    expect(csv).toContain("'Ult. Cant. Recibida'")
    // El TOPE depende de la localización: 30 en las sucursales, 90 en el CD.
    expect(csv).toContain('const UMBRAL_DIAS = 30')
    expect(csv).toContain('const UMBRAL_DIAS_CENTRO = 90')
    expect(csv).toContain("nombre.includes(LOCALIZACION_DE_CENTRO) ? UMBRAL_DIAS_CENTRO : UMBRAL_DIAS")
    expect(csv).toContain('vencidos === 0 ? 100 : 0')
    // Sin stock no se mira; con stock y sin fecha queda fuera del cálculo.
    expect(csv).toContain('if (!(numeroDe(c[colStock] ?? \'\') > 0)) continue')
    // Las que NO traen fecha (la migración no cargó la recepción) también
    // cuentan como fuera de tope: no se puede probar que estén al día.
    expect(csv).toContain('08/12/2025')
    expect(pagina).toContain('no traen fecha')
    // La pantalla lo importa, lo resume y lo despliega por localización.
    expect(pagina).toContain("'rotacion_importados'")
    expect(pagina).toContain('rotacionDelCsv(')
    expect(pagina).toContain("imp.tipo === 'rotacion'")
    expect(pagina).toContain('Por localización')
  })

  it('el pie de la Rotación del CENTRO dice 14 días y los departamentos que quedan fuera', () => {
    /* El pie compartido decía «30 días en las sucursales y 90 en el Centro»,
       que es la regla del otro punto. El de Almacén y logística mide 14 y
       sólo CD, con IMPORTADOS, SERVICIOS GENERALES y MERCADEO afuera: si el
       texto no cambia con la clave, el que importa el archivo se lleva una
       explicación de una regla que no se aplicó. */
    expect(pagina).toContain("i.clave === 'rotacion_centro'")
    // LA RAMA DEL CENTRO: 14 días y los tres departamentos afuera.
    expect(pagina).toContain('<b>14 días</b>')
    expect(pagina).toContain('IMPORTADOS, SERVICIOS GENERALES')
    expect(pagina).toContain('sólo las localizaciones de Centro de')
    // Y LA DEL PUNTO DE SIEMPRE, que sigue con 30/90: los dos textos viven.
    expect(pagina).toContain('<b>30 días</b> en las sucursales')
    expect(pagina).toContain('90 en el Centro')
    expect(pagina.match(/Sólo se miran los renglones con/g)?.length).toBe(2)
  })

  it('la BANDA vive en la base y en la MISMA función que cierra', () => {
    // Las columnas: el alter es idempotente, como el resto del bloque.
    expect(sql).toContain('add column if not exists banda_min numeric(5,2)')
    expect(sql).toContain('add column if not exists banda_max numeric(5,2)')
    // La regla, DENTRO de `cerrar_indicadores`: con los dos extremos, el %
    // tiene que caer dentro del rango; sin banda, el objetivo de siempre.
    const desde = sql.indexOf('create or replace function public.cerrar_indicadores')
    const cerrar = sql.slice(desde, sql.indexOf('$$;', desde))
    expect(cerrar).toContain('i.banda_min is not null and i.banda_max is not null')
    expect(cerrar).toContain('v.porcentaje >= i.banda_min and v.porcentaje <= i.banda_max')
    expect(cerrar).toContain('v.porcentaje >= i.objetivo')
    // Los puntos que se teclean tienen su propia fuente, y la pantalla usa
    // la MISMA función en vez de repetir la regla. Talento Humano usa API
    // (antes EXCEL: los tres Excel pasaron a consultar la API — la
    // migración de las filas viejas vive en el propio schema), Compras
    // volvió a usar EXCEL (los dos puntos de OC) y Mercadeo agrega
    // FORMULARIO: el % sale de los datos del panel, no de un archivo.
    expect(sql).toContain("check (fuente in ('EVALUACION', 'CSV', 'MANUAL', 'EXCEL', 'API', 'FORMULARIO'))")
    expect(sql).toContain('add column if not exists crecimiento_min numeric(5,2)')
    expect(pagina).toContain('alcanzaElPunto(i, numero)')
    expect(pagina).toContain("i.fuente === 'MANUAL'")
    // La columna se llama igual en la base y en el tipo: el listado no mapea.
    expect(sql).toContain('add column if not exists banda_min numeric(5,2)')
  })

  it('el desglose de Talento Humano muestra TODAS las filas: cumplen y no cumplen', () => {
    // El botón NO depende de los importables: el punto de permisos se
    // declara por API y también tiene que desplegarse (sin esto, se
    // declaraba y no había forma de ver el vencido).
    expect(pagina).toContain('const desplegadoImportacion = !!imp && desplegado === i.clave')
    // El usuario necesitaba ver LOS DOS lados: el detalle mapea las filas
    // COMPLETAS con su badge por renglón (antes sólo filtraba las que
    // fallaban y la que cumplía ni se veía).
    expect(pagina).not.toContain('.filter((f) => !f.ok)')
    expect(pagina).toContain('<Badge color={2}>Cumple</Badge>')
    expect(pagina).toContain('<Badge color={4}>No cumple</Badge>')
    expect(pagina).toContain('La lista muestra <b>todas</b> las filas')
    // El total de arriba sigue mostrando el porqué (cumplen de total).
    expect(pagina).toContain('{imp.r.cumplen} de {imp.r.total}')
    // Rotación y Ausentismo llevan su TOLERANCIA editable en el `config`:
    // un campo en «Pesos y objetivos» que guarda y redeclara con el
    // umbral nuevo (sin volver a consultar la API).
    expect(pagina).toContain('guardarTolerancia')
    expect(pagina).toContain('aria-label={`Tolerancia de ${i.nombre}`}')
    expect(pagina).toContain("toleranciaDe('rotacion_personal', indicador?.config)")
    expect(pagina).toContain("toleranciaDe('ausentismo', indicador?.config)")
    // La fila muestra la tolerancia vigente (la del config o la semilla).
    expect(pagina).toContain('const tolerancia = toleranciaDe(i.clave, i.config)')
    // EVALUACIÓN EN SUCURSAL TAMBIÉN la edita: es el mínimo desde el que
    // prorratea sus puntos en la cara «Por sucursal», y no trae semilla.
    expect(pagina).toContain("tolerancia !== null || i.clave === 'evaluacion_sucursal'")
  })

  it('Talento Humano: Cobertura, Rotación y Ausentismo se PRORRATEAN', () => {
    // Los TRES declaran la PROPORCIÓN de sucursales que pasan (8 de 16 =
    // 50), no el 100/0 binario que perdía el punto entero por una sucursal.
    expect(th).toContain('const porcentaje = Math.round((cumplen / total) * 10000) / 100')
    expect(th).toContain('function proporcionPasan')
    expect(th).not.toContain('todasPasan')
    // La vieja regla «todas o ninguna» ya no existe: el mínimo lo pone el
    // OBJETIVO del indicador, así que cambiar la meta no obliga a tocar el
    // parser.
    expect(th).not.toContain('PROPORCION_COBERTURA')
    // Y los tres quedan marcados proporcional en el catálogo: el peso se
    // paga a proporción —peso × %/100— sólo si llegan al mínimo (70).
    expect(sql).toContain("clave = 'cobertura_plantilla'")
    expect(sql).toContain("clave in ('rotacion_personal', 'ausentismo')")
    expect(sql).toContain('set proporcional = true, updated_at = now()')
  })

  it('Almacén y logistica: cinco indicadores con sus reglas', () => {
    // El cuarto departamento: tres CSV —rotación y devoluciones ACOTADAS
    // al Centro de Distribución, y el cronograma semanal de despachos—,
    // uno declarado a mano y el de evaluación apuntando al módulo entero.
    expect(sql).toContain(
      "('Almacén y logistica', 'evaluacion_cendis', 'Evaluación del CENDIS', 'EVALUACION', 30, 95, 1)"
    )
    expect(sql).toContain("('Almacén y logistica', 'permisos_vigencia', 'Vigencia de los permisos', 'MANUAL'")
    expect(sql).toContain("('Almacén y logistica', 'rotacion_centro'")
    expect(sql).toContain("('Almacén y logistica', 'devoluciones_centro'")
    expect(sql).toContain("('Almacén y logistica', 'cronograma_despachos'")
    // El CENDIS no es un ítem: el puntero va en `modulos` (como el de TH).
    expect(sql).toContain("set modulos = array['Operaciones del CENDIS']")
    // Los tres CSV nuevos son importables y cada uno despacha a SU parser.
    expect(pagina).toContain("'rotacion_centro'")
    expect(pagina).toContain("'devoluciones_centro'")
    expect(pagina).toContain("'cronograma_despachos'")
    expect(pagina).toContain('rotacionCentroDelCsv(')
    expect(pagina).toContain('devolucionesCentroDelCsv(')
    expect(pagina).toContain('cronogramaDespachosDelCsv(')
    // La cadena de parsers es UNA SOLA para importar Y restaurar: era la
    // duplicación que dejó a `presupuesto` sólo en la importación.
    expect(pagina).toContain('function importadoDeCsv')
    // Se DECLARA por la FUENTE, no por la clave: Almacén tiene «Vigencia
    // de los permisos» a mano con la MISMA clave que la API de Talento
    // Humano, y con la lista de claves le salía el botón de consultar.
    expect(pagina).toContain('const esApi = i.fuente')
    // El desglose del cronograma es la matriz sucursal × semanas.
    expect(pagina).toContain('Desglose por sucursal y semana')
    expect(pagina).toContain('despachos de perecederos / no perecederos')
  })

  it('Mercadeo: diez indicadores — nueve con formulario y Delivery importado', () => {
    // El SEXTO departamento de cierre: NUEVE declarados con un formulario
    // y DELIVERY activo, importado de un Excel con una fila por sucursal.
    expect(sql).toContain(
      "('Mercadeo', 'redes_cuentas', 'Redes sociales · Cuentas alcanzadas', 'FORMULARIO', 8, 100, false, 5, 1, true)"
    )
    expect(sql).toContain(
      "('Mercadeo', 'acuerdos_negociacion', 'Acuerdos comerciales · Negociación', 'FORMULARIO', 10, 100, false, 3, 6, true)"
    )
    // Recaudación va con crecimiento_min = 0: «que no baje».
    expect(sql).toContain(
      "('Mercadeo', 'acuerdos_recaudacion', 'Acuerdos comerciales · Recaudación', 'FORMULARIO', 10, 100, false, 0, 7, true)"
    )
    expect(sql).toContain("('Mercadeo', 'marca_propia', 'Marca propia', 'FORMULARIO', 12, 100, false, null, 8, true)")
    expect(sql).toContain("('Mercadeo', 'diseno_publicidad', 'Diseño y publicidad', 'FORMULARIO', 10, 100, false, null, 9, true)")
    // DELIVERY: activo, en EXCEL, PROPORCIONAL y sin mínimo real (objetivo 1,
    // el menor que deja pasar el check `objetivo > 0`).
    expect(sql).toContain("('Mercadeo', 'delivery', 'Servicio de Delivery', 'EXCEL', 18, 1, true, null, 10, true)")
    // …y el update idempotente que normaliza la semilla VIEJA (que lo
    // dejaba inactivo y en CSV) sin pisar un objetivo ya ajustado.
    expect(sql).toContain(
      "set fuente = 'EXCEL', objetivo = 1, proporcional = true, activo = true"
    )
    expect(sql).toContain("and clave = 'delivery' and fuente = 'CSV'")
    // REDES SOCIALES son CINCO indicadores con UN solo formulario, no uno
    // con cinco ni cinco paneles: el grupo lo decide el catálogo de grupos.
    expect(merc).toContain("claves: ['redes_cuentas', 'redes_interacciones', 'redes_likes'")
    expect(merc).toContain("claves: ['acuerdos_negociacion', 'acuerdos_recaudacion']")
    // EL % NO SE TECLEA: sale de los datos del panel, contra la meta de
    // `crecimiento_min`, y el campo queda de sólo lectura en la tabla.
    expect(pagina).toContain('const esFormulario = i.fuente')
    expect(pagina).toContain('<FormularioCierre')
    expect(pagina).toContain('void abrirFormulario(')
    // UNA FILA POR GRUPO: «Redes sociales» (y Acuerdos) se listan UNA sola
    // vez con la SUMA de pesos y el PROMEDIO de sus %; los miembros sólo
    // se listan uno por uno en modo «Pesos y objetivos».
    expect(pagina).toContain('UNA FILA POR GRUPO')
    expect(pagina).toContain('if (gForm && !esPrimeroDeGrupo && !editandoPesos) return null')
    expect(pagina).toContain('const pesoFila')
    expect(pagina).toContain('const nombreFila')
    // El borrador de lo tecleado vive en el equipo: un F5 no lo pierde.
    expect(pagina).toContain('function llaveBorrador')
    expect(pagina).toContain('EL BORRADOR de los formularios')
    // La fila de grupo tiene SU «Detalles» (abre el panel del formulario)…
    expect(pagina).toContain('DESGLOSE DEL FORMULARIO')
    // …y las capturas se copian ANTES de limpiar el input: con la FileList
    // viva ya vacía, el guard devolvía sin subir nada.
    expect(pagina).toContain('Array.from(e.target.files ?? [])')
    expect(merc).toContain('export function porcentajeDeCrecimiento')
    expect(merc).toContain('export function marcaPropia')
    expect(merc).toContain('export function porcentajeDeImagenes')
    // DELIVERY se IMPORTA (Excel): parser propio, el punto entra a las
    // claves importables/de Excel y su desglose explica la regla
    // PROMEDIADA en vez de la binaria.
    expect(merc).toContain('export function deliveryDelMatriz')
    // El array puede ir en varias líneas: lo que importa es que Delivery
    // esté DENTRO de `CLAVES_EXCEL` (los `.xlsx`).
    expect(pagina).toMatch(/const CLAVES_EXCEL = \[[^\]]*'delivery'[^\]]*\] as const/)
    // El cierre del array, con `\r?\n` porque el archivo puede venir en CRLF
    // (autocrlf de Windows) y un `toContain` con `\n` sólo no encontraría.
    expect(pagina).toMatch(/'rentabilidad'\r?\n\] as const/)
    expect(pagina).toContain('deliveryDelMatriz(matriz)')
    expect(pagina).toContain('deliveryDelMatriz(await leerMatrizXlsx(archivo.blob))')
    expect(pagina).toContain('El punto es <b>promediado</b>')
    // El mes anterior y la deuda se ARRASTRAN del período que viene, y
    // para eso hay que poder leer el anterior.
    expect(merc).toContain('export function periodoAnterior')
    expect(pagina).toContain('periodoAnterior(periodo)')
    // La evidencia se guarda como `consulta.json` (como los de API), y el
    // de capturas guarda las IMÁGENES, que es lo que prueba el 100 %.
    expect(pagina).toContain('subirJsonCierros(periodo, departamento, clave, crudo)')
    expect(datos).toContain('export async function listarImagenesCierros')
    expect(datos).toContain('export async function subirImagenCierros')
    expect(datos).toContain('export async function borrarImagenCierros')
  })

  it('Juega y gana mide UN CONCURSO POR DÍA, no un crecimiento', () => {
    // La regla que pidió el usuario: la meta de «Juega y gana» es la
    // cantidad de DÍAS del mes evaluado (30 días → 30 o más concursos),
    // no el crecimiento del 5 % de las otras métricas de Redes.
    expect(merc).toContain('export const CLAVE_JUEGA_GANA')
    expect(merc).toContain('export function diasDelPeriodo')
    expect(merc).toContain('export function juegaGana')
    // Binario: un concurso por día o nada.
    expect(merc).toMatch(/porcentaje = n >= d \? 100 : 0/)
    // El panel le pide UN campo —los concursos— y muestra la meta que
    // calcula el sistema desde el período, con el % en vivo.
    expect(form).toContain('function JuegaGanaCampos')
    expect(form).toContain('Concursos del mes')
    expect(form).toContain('meta {dias ?? ')
    expect(form).toContain('diasDelPeriodo(periodo)')
    // Al declarar usa los días del MES, y el campo no se arrastra.
    expect(pagina).toContain('if (i.clave === CLAVE_JUEGA_GANA)')
    expect(pagina).toContain('juegaGana(concursos, dias)')
    expect(pagina).toContain('if (clave === CLAVE_JUEGA_GANA) continue')
    // Y en «Pesos y objetivos» la meta se lee distinto que la de crecimiento.
    expect(pagina).toContain("'1 concurso/día'")
  })

  it('lo importado y lo consultado por API se GUARDAN y se restauran al recargar', () => {
    // La consulta a la API no trae archivo: su respuesta se sube como
    // evidencia (`consulta.json`) —es lo que permite volver a ver el
    // desplegable de «sólo las que no cumplen» después de recargar—.
    expect(datos).toContain('export async function subirJsonCierros')
    expect(pagina).toContain('subirJsonCierros')
    expect(pagina).toContain('JSON.stringify(datos)')
    // La restauración recorre TODOS los puntos con resultado (importables,
    // los de familia —que van a la tanda—, API Y los de formulario) y decide
    // el parser por la EXTENSIÓN del archivo en el bucket.
    expect(pagina).toContain(
      '[...new Set([...CLAVES_IMPORTABLES, ...CLAVES_FAMILIAS, ...CLAVES_API, ...CLAVES_CON_EVIDENCIA])]'
    )
    // Un `.json` es la respuesta de la API guardada al declarar: el parser
    // lo elige la CLAVE (permisos, rotación, ausentismo o cobertura).
    expect(pagina).toContain('parsearApi(clave, JSON.parse(')
    expect(pagina).toContain('/api/th-evaluaciones?')
    expect(pagina).toContain('presupuestoDelCsv(texto)')
    // Los TRES Excel de Talento Humano dejaron de importarse: ya no queda
    // `matrizDeExcel` ni `read-xlsx-file` en esta pantalla.
    expect(pagina).not.toContain('matrizDeExcel')
    expect(pagina).not.toContain('read-excel-file')
    // Cada punto se restaura POR SEPARADO: un archivo ilegible borra SÓLO
    // ese punto —antes un solo error vaciaba todo el mapa y no volvía
    // nada de lo importado.
    expect(pagina).toContain('const restaurar = async (clave: string)')
    expect(pagina).toContain('// Un archivo ilegible no borra lo demás')
    // El blob sale crudo de la capa de datos: el texto lo decide quien
    // restaura (CSV en Windows-1252, xlsx como matriz, json como API).
    expect(datos).toContain('blob: Blob')
    // La restauración además SINCRONIZA el % GUARDADO con el RECALCULADO:
    // una regla o config vieja dejaba el número viejo en la base —la fila
    // decía «No aprueba» mientras el desglose mostraba 100 %—. Sólo con
    // el cierre ABIERTO y del MISMO corte (un cerrado se congela).
    expect(pagina).toContain('SINCRONIZA el % GUARDADO con el RECALCULADO')
    expect(pagina).toContain('guardarValor(cierre.id, ind.id, recalculado)')
    expect(pagina).toContain('cierre.periodo !== periodo || cierre.departamento !== departamento')
    // El parser de permisos recibe el INDICADOR: de su objetivo (o de su
    // banda) sale la tolerancia de vigentes que aprueba.
    expect(pagina).toContain('permisosDeLaApi(datos, indicador)')
    // Y la llave de restauración incluye objetivo y bandas: bajar la
    // tolerancia relee el JSON guardado y redeclara con la regla nueva.
    expect(pagina).toContain('[x.clave, x.config, x.objetivo, x.banda_min, x.banda_max]')
    // El pie del desglose distingue el punto con tolerancia del resto.
    expect(pagina).toContain('conToleranciaPermisos')
  })

  it('la conciliación puede filtrar por DEPARTAMENTO de SKU', () => {
    // La muestra No Perecedero trae SKU de varios departamentos (COSMETICOS,
    // COMESTIBLES, IMPORTADOS…) y cada KPI cuenta los suyos.
    expect(sql).toContain('add column if not exists sku_departamento text')
    // El filtro vive en `cierre_promedios`, antes de agrupar por evaluación.
    const desde = sql.indexOf('create or replace function public.cierre_promedios')
    const fn = sql.slice(desde, sql.indexOf('$$;', desde))
    // `modulos` es el array de los puntos que abarcan VARIOS módulos
    // (Talento Humano); el resto sigue con `modulo` + `item`.
    expect(fn).toContain('select clave, modulo, item, modulos, sku_departamento')
    expect(fn).toContain('v_sku_depto is null')
    expect(fn).toContain("upper(coalesce(p.pro ->> 'departamento', '')) = upper(v_sku_depto)")
    // La semilla apunta la conciliación de Importados al MISMO ítem que la
    // de Inventario, filtrando sólo los SKU de IMPORTADOS.
    expect(sql).toContain("sku_departamento = 'IMPORTADOS'")
    expect(sql).toContain("item = 'Muestra de conciliación del inventario \"No Perecedero\"'")
  })
})

describe('red de sucursales · dónde vive', () => {
  it('la semilla trae los OCHO indicadores: pesos 100, orden 1..8 y sus reglas', () => {
    const filas = [
      ...sql.matchAll(
        /\('Red de sucursales', '(\w+)', '[^']*', '(\w+)', (\d+), (\d+), (\d+), (true|false)\)/g
      )
    ]
    expect(filas).toHaveLength(8)
    // Los pesos de la partida de ejemplo suman 100 (los reparte el Líder).
    const pesos = filas.reduce((s, f) => s + Number(f[3]), 0)
    expect(pesos).toBe(100)
    expect(filas.map((f) => Number(f[5])).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    const porClave = Object.fromEntries(
      filas.map((f) => [
        f[1],
        { fuente: f[2], peso: Number(f[3]), objetivo: Number(f[4]), proporcional: f[6] === 'true' }
      ])
    )
    // Los dos que prorratean (peso × %/100) con objetivo 1, como su fuente…
    expect(porClave.metas_ventas).toEqual({ fuente: 'CSV', peso: 20, objetivo: 1, proporcional: true })
    expect(porClave.delivery_red).toEqual({ fuente: 'CSV', peso: 5, objetivo: 1, proporcional: true })
    // …y Botes con el mismo 70 proporcional que el de Inventario.
    expect(porClave.botes_red).toEqual({ fuente: 'EVALUACION', peso: 5, objetivo: 70, proporcional: true })
    expect(porClave.gestion_operativa).toEqual({ fuente: 'EVALUACION', peso: 30, objetivo: 95, proporcional: true })
    expect(porClave.devoluciones_red).toEqual({ fuente: 'EVALUACION', peso: 10, objetivo: 95, proporcional: false })
    expect(porClave.inventario_red).toEqual({ fuente: 'EVALUACION', peso: 15, objetivo: 95, proporcional: false })
    expect(porClave.distribucion_carnes).toEqual({ fuente: 'CSV', peso: 10, objetivo: 0, proporcional: true })
    expect(porClave.reporte_monitores).toEqual({ fuente: 'MANUAL', peso: 5, objetivo: 0, proporcional: true })
  })

  it('los puntos prorrateados quedan SIN META: objetivo 0, sin banda', () => {
    // Objetivo0 = «no hay rango contra el que juzgar»: el % ES el aporte
    // (72 % de un peso de5 =3,6) y ni la pantalla ni el papel muestran
    // «Objetivo:100% / No aprueba» para un punto que no se juzga así.
    expect(sql).toMatch(
      /set objetivo = 0, updated_at = now\(\)\s+where\s+departamento = 'Red de sucursales'\s+and clave in \('reporte_monitores', 'distribucion_carnes'\)\s+and objetivo <> 0;/
    )
    // …y el CHECK de la tabla deja de exigir >0 (si no, el update no
    // podría aplicarse ni en la base real).
    expect(sql).toContain('check (objetivo >= 0 and objetivo <= 100)')
    expect(sql).toContain('drop constraint if exists cierre_indicador_objetivo_check')
  })

  it('las bases viejas migran Reporte de monitores a PRORRATEAR', () => {
    // La semilla ya nace proporcional; éste es el update que arregla una
    // base cargada antes, donde el punto era «todo o nada» contra 100.
    expect(sql).toMatch(
      /set proporcional = true, updated_at = now\(\)\s+where\s+departamento = 'Red de sucursales'\s+and clave = 'reporte_monitores'\s+and proporcional = false;/
    )
  })

  it('los cuatro de evaluación apuntan al módulo o al ítem EXACTO del catálogo', () => {
    // El módulo entero va como LISTA para que cuenten TODAS las
    // evaluaciones de tienda (el camino `modulo` + `item` null sólo mira
    // evaluaciones de departamento).
    expect(sql).toContain("set modulos = array['Operaciones de sucursal']")
    expect(sql).toContain(`and clave = 'gestion_operativa'\n   and modulos is null`)
    // Los tres de ítem: la RPC compara `m.nombre = … and i.texto = …`, así
    // que el texto tiene que ser EXACTO — y el `where` ancla cada fila a SU
    // clave para que un repegado no pisar otro puntero.
    expect(sql).toContain(`item = 'Botes registrados',`)
    expect(sql).toContain(`item = 'Devoluciones',`)
    expect(sql).toContain(
      `item = 'Muestra de conciliación del inventario "No Perecedero"',\n` +
        '       updated_at = now()\n' +
        ` where departamento = 'Red de sucursales' and clave = 'inventario_red' and modulo is null;`
    )
    for (const clave of ['botes_red', 'devoluciones_red', 'inventario_red']) {
      expect(sql, clave).toContain(`and clave = '${clave}' and modulo is null`)
    }
  })

  it('la pantalla re-toma solos los dos números de afuera y dice de dónde salen', () => {
    // DELIVERY ← cierre de Mercadeo; METAS POR VENTAS ← los archivos de
    // Compras con la regla por tienda (ambos en `cargar`).
    expect(pagina).toContain('valorDeOtroCierre')
    expect(pagina).toContain('resultadoMetasDeCompras')
    // La sugerencia de compradores viene del BONO: se busca por el NOMBRE
    // del cargo (la clave real de Bonos es «compradora», no «comprador»)
    // y se arman con `ocupantesDeCargo` — nómina + asignados a mano.
    expect(pagina).toContain("c.cargo === 'Comprador/a'")
    expect(pagina).toContain('ocupantesDeCargo')
    expect(pagina).toContain("clave === 'delivery_red'")
    expect(pagina).toContain('FUENTES_EXTERNAS')
    expect(pagina).toContain('metasSucursalesDelCsv')
    expect(pagina).toContain('detalleMetas') // el detalle del cálculo en la fila
    // Y el % NO lleva campo editable: los dos son como los automáticos,
    // con su fuente en el título.
    expect(pagina).toContain('saleDeFuenteExterna')
    expect(pagina).toContain('i.clave in FUENTES_EXTERNAS')
    // La restauración materializa el DESGLOSE de los dos: la tabla por
    // tienda de Metas y el Excel de Mercadeo reparseado para Delivery.
    expect(pagina).toContain('mapa.metas_ventas')
    expect(pagina).toContain('mapa.delivery_red')
    expect(pagina).toContain('DetalleMetasPorTienda')
    expect(datos).toContain('export async function valorDeOtroCierre')
    // Y la fuente se muestra en la fila (badge + aclaración debajo).
    expect(pagina).toContain("'Del cierre de Mercadeo'")
    expect(pagina).toContain("'Del cierre de Compras'")
  })
})

describe('carga masiva · dónde vive', () => {
  it('la ventana importa TODOS los cortes en UNA tanda desde el botón de cabecera', () => {
    expect(pagina).toContain('function ImportacionMasiva')
    expect(pagina).toContain('title="Importar todo el cierre de KPI"')
    // El botón vive en la cabecera y al terminar recarga el corte actual.
    expect(pagina).toContain('/> Importar todo')
    expect(pagina).toContain('onListo={() => void cargar(periodo, departamento)}')
    // Objetivos lleva sus TRES archivos…
    expect(pagina).toContain(`(['actual', 'metas', 'anterior'] as const)`)
    // …y el de Órdenes de compra es UNO para los DOS puntos: lo agrupa la
    // familia de archivo, no una clave especial a mano.
    expect(pagina).toContain(`claves: ['oc_abiertas', 'oc_no_programadas']`)
    expect(pagina).toContain('familiaDe(ind.clave)')
    // Un corte CERRADO no se toca y uno que no existía se abre.
    expect(pagina).toContain('ya está CERRADO')
    expect(pagina).toContain('return abrirCierre(periodo, destino)')
    // Cada % queda en cierre_valor con la MISMA cadena de parsers de la fila.
    expect(pagina).toContain('importadoDeCsv(')
    expect(pagina).toContain('guardarValor(cierre.id, ind.id, imp.r.porcentaje)')
  })

  it('en la tanda la Frecuencia se carga ANTES que las OC que la cruzan', () => {
    expect(ordenDeImportacion('frecuencia_despacho')).toBeLessThan(ordenDeImportacion('oc_abiertas'))
    expect(ordenDeImportacion('frecuencia_despacho')).toBeLessThan(ordenDeImportacion('rentabilidad_deptos'))
    expect(ordenDeImportacion('saldos_negativos')).toBe(ordenDeImportacion('delivery'))
  })

  it('los archivos que son el mismo van en UN slot por familia, cada punto con SU criterio', () => {
    // LAS CUATRO FAMILIAS que pidió el usuario: rotación/saldos, devoluciones
    // con más de N días, delivery y rentabilidad — más las dos de OC, que ya
    // compartían archivo.
    expect(pagina).toContain(`id: 'disponibilidad'`)
    expect(pagina).toContain(`id: 'devoluciones'`)
    expect(pagina).toContain(`id: 'delivery'`)
    expect(pagina).toContain(`id: 'rentabilidad'`)
    // Cada familia agrupa SUS claves…
    expect(pagina).toContain(`claves: ['saldos_negativos', 'rotacion_importados', 'rotacion_centro']`)
    expect(pagina).toContain(
      `claves: ['devoluciones_25_dias', 'devoluciones_centro', 'devoluciones_centro_depto']`
    )
    expect(pagina).toContain(`claves: ['delivery', 'delivery_red']`)
    expect(pagina).toContain(`claves: ['rentabilidad_deptos', 'rentabilidad']`)
    // …el slot se arma con la familia, no con una clave a mano…
    expect(pagina).toContain('const familia = familiaDe(ind.clave)')
    expect(pagina).toContain('esFamilia: !!familia')
    // …y el de disponibilidad se sube en VARIAS PARTES (el reporte sale
    // del sistema partido): el slot y el botón de la fila lo permiten y
    // las partes se unen con UNA cabecera antes de parsear.
    expect(pagina).toContain('Una o varias partes del mismo reporte')
    expect(pagina).toContain('multiple={aceptaPartes(slot.id)}')
    expect(pagina).toContain('multiple={aceptaPartes(i.clave)}')
    expect(pagina).toContain('async function combinarPartes')
    expect(pagina).toContain('unirPartes(textos)')
    // …y cada punto lista SU criterio, para que se vea por qué un mismo CSV
    // da tres números distintos.
    expect(pagina).toContain('function criterioDe(clave: string)')
    expect(pagina).toContain('Tope 30 días desde la última recepción')
    expect(pagina).toContain('Sólo la fila IMPORTADOS')
    // `delivery_red` entra a la tanda por la familia, aunque su fila siga
    // rotulada y sin botón (no está en CLAVES_IMPORTABLES).
    expect(pagina).toContain('|| familiaDe(clave) !== null')
  })

  it('la rentabilidad de IMPORTADOS se importa del mismo CSV, con SU banda', () => {
    const compras = fuente('./cierresCompras.ts')
    expect(compras).toContain('export function rentabilidadDeImportadosDelCsv')
    // El importado recibe el INDICADOR entero: la banda del punto viaja en
    // banda_min/banda_max, no en el config por departamento.
    expect(pagina).toContain('indicador?: CierreIndicador | null')
    expect(pagina).toContain('rentabilidadDeImportadosDelCsv(texto, {')
    // Y el mismo CSV de Compras lo lee: es la fila IMPORTADOS la que juzga.
    expect(pagina).toContain(`if (clave === 'rentabilidad')`)
  })

  it('la tanda deja al día a Red de sucursales: Delivery y Metas por ventas', () => {
    // Los DOS puntos de Red cuyo % sale de afuera se declaran en la MISMA
    // tanda, así el corte no queda «Sin declarar» hasta que alguien lo abra.
    expect(pagina).toContain(`claves: ['delivery', 'delivery_red']`)
    expect(pagina).toContain('await declararMetasDeRed()')
    expect(pagina).toContain('Metas por ventas (Red de sucursales)')
    // Y al subir ventas NUEVAS se tira la caché de Metas (~14 MB): si no,
    // Red seguiría con el resultado del mismo período de antes.
    expect(pagina).toContain('function invalidarCacheMetas(): void')
    expect(pagina).toContain('invalidarCacheMetas()')
    expect(pagina.match(/invalidarCacheMetas\(\)/g)!.length).toBeGreaterThanOrEqual(2)
  })
})

describe('cómo obtener el reporte', () => {
  it('lee la descripción del config y no inventa una si no hay', () => {
    expect(comoObtenerDe(null)).toBe('')
    expect(comoObtenerDe({})).toBe('')
    expect(comoObtenerDe({ como_obtener: '  AppSheet → Reportes → Disponibilidad  ' })).toBe(
      'AppSheet → Reportes → Disponibilidad'
    )
    // Un config con OTRAS claves (bandas, tolerancia) no se toca y un valor
    // que no es texto no se cuelga en la pantalla.
    expect(comoObtenerDe({ bandas: { carniceria: { min: 5, max: 9 } } })).toBe('')
    expect(comoObtenerDe({ como_obtener: 42 })).toBe('')
  })

  it('el Líder la carga desde «Pesos y objetivos» y se lee en la fila y en la tanda', () => {
    // Se GUARDA en el config del indicador, conservando lo demás.
    expect(datos).toContain('export async function guardarComoObtener')
    expect(datos).toContain('delete config.como_obtener')
    expect(datos).toContain('Object.keys(config).length > 0 ? config : null')
    // Sólo el Líder, con el mismo candado de guardarConfig.
    expect(datos).toContain('export function comoObtenerDe')
    // Se EDITA en modo «Pesos y objetivos»…
    expect(pagina).toContain('guardarComoObtenerDe(i, e.target.value)')
    expect(pagina).toContain('placeholder="Cómo obtener el reporte (menú, filtros…)"')
    // …se LEE en la fila (bajo el botón)…
    expect(pagina).toContain('Cómo obtenerlo:')
    expect(pagina).toContain('comoObtenerDe(i.config)')
    // …y en la carga masiva: en el slot suelto y en CADA punto de familia
    // (cada exportación puede salir de un menú distinto).
    expect(pagina).toContain('comoObtenerDe(slot.puntos[0].ind.config)')
    expect(pagina).toContain('comoObtenerDe(p.ind.config)')
    // El botón de importar también la muestra al pasar el mouse.
    expect(pagina).toContain('`${tituloDeImportacion(i.clave)} — ${comoObtenerDe(i.config)}')
  })
})


describe('PDF por sucursal · la segunda cara del cierre', () => {
  it('la pantalla arma la matriz y el documento la pinta en horizontal', () => {
    // La pantalla: arma la matriz con las tres fuentes que el loader trae
    // (promedios, metas por tienda, delivery + catálogo) y sólo la manda
    // al PDF si hay ALGUNA columna con desglose por tienda.
    expect(pagina).toContain('matrizPorSucursal({')
    // La manda al papel con el promedio de sus puntos totales (la5ª celda
    // del Resumen) — el detalle está en el test de más abajo.
    expect(pagina).toContain('...(conDesglose ? { porSucursal: matriz, puntosPorSucursal } : {})')
    expect(pagina).toContain('setMetasRed(')
    expect(pagina).toContain('setDeliveryRed(')
    expect(pagina).toContain('setSucursalesCatalogo(')
    // …y le pasa sus IMPORTADOS, que es lo que llena las columnas de las
    // API de Talento Humano (Rotación, Ausentismo, Cobertura, Permisos)
    // que antes salían en «—» en el papel.
    expect(pagina).toContain('function importesThDe')
    expect(pagina).toContain('importes: importesThDe(importes)')

    // El papel: el campo opcional y la página nueva, con su guard.
    const pdf = fuente('./pdf/cierreKpi.ts')
    expect(pdf).toContain('porSucursal?: MatrizPorSucursal')
    expect(pdf).toContain('pintarPaginaPorSucursal(pdf, datos.porSucursal')

    const tabla = fuente('./pdf/cierrePorSucursal.ts')
    expect(tabla).toContain("pdf.addPage('a4', 'landscape')")
    expect(tabla).toContain("head: [['Sucursal', ...columnas.map((c) => c.nombre), 'Puntos totales']]")
    // «Control del presupuesto» no sale en esta cara: se filtra al pintar
    // (títulos Y celdas, que van por índice), pero los totales siguen con
    // sus puntos — son la cuenta de la nota.
    expect(tabla).toContain("const ocultas = new Set(['presupuesto'])")
    expect(tabla).toContain('const celdasDe = (f: FilaPorSucursal)')
  })

  it('el catálogo de sucursales se carga en TODOS los departamentos', () => {
    // La carga vivía DENTRO de `if (d === 'Red de sucursales')` y su
    // `else` la dejaba VACÍA: en Talento Humano no había oficiales contra
    // qué cruzar «EUROMAXX (SAN DIEGO)» y las columnas de Rotación,
    // Ausentismo, Cobertura y Permisos salían en «—» en el papel.
    const iCatalogo = pagina.indexOf('setSucursalesCatalogo(')
    const iRed = pagina.indexOf("if (d === 'Red de sucursales')")
    expect(iCatalogo).toBeGreaterThan(-1)
    // Corre ANTES del bloque de Red: en el flujo común que pasa por
    // TODOS los departamentos (junto a los promedios, en paralelo).
    expect(iRed).toBeGreaterThan(iCatalogo)
    expect(pagina).toContain('const [prom, catalogo] = await Promise.all([')
    // …y ya no hay nada que la vacíe para los demás departamentos.
    expect(pagina).not.toContain('setSucursalesCatalogo([])')
  })

  it('Importados imprime SU conciliación por tienda (la tercera cara)', () => {
    // La pantalla arma los datos del punto de conciliación y se los pasa
    // al documento: es el mismo desglose que despliega «Detalles», en papel.
    expect(pagina).toContain('function conciliacionDeImportados')
    // SÓLO para Importados…
    expect(pagina).toContain("if (departamento !== 'Importados') return null")
    // …y sólo si el punto trae desglose POR TIENDA.
    expect(pagina).toContain("i.clave === 'conciliacion_importados' && i.activo")
    expect(pagina).toContain("(prom.tipoItem ?? 'CONCILIACION') !== 'CONCILIACION'")
    expect(pagina).toContain('if (!ind || !prom || !prom.sucursales?.length) return null')
    // Va al papel junto a las otras caras.
    expect(pagina).toContain('...(conciliacion ? { conciliacion } : {})')

    // …y el documento sabe pintarla, después de las demás.
    const pdf = fuente('./pdf/cierreKpi.ts')
    expect(pdf).toContain('pintarPaginaConciliacion(pdf, datos.conciliacion')
    expect(pdf).toContain('conciliacion?: ConciliacionPorTienda')
  })

  it('Reporte de monitores se carga con un % POR SUCURSAL y eso va al papel', () => {
    // La lista abre con su botón —el rótulo dice qué hay que cargar—…
    expect(pagina).toContain('title="Cargar el % de cada sucursal"')
    expect(pagina).toContain('Por sucursal · ')
    // …son las sucursales del CATÁLOGO, una fila con su input…
    expect(pagina).toContain('{sucursalesEvaluadas(sucursalesCatalogo).map((s) => (')
    expect(pagina).toContain('onBlur={() => void guardarDesglose(i, porcentajesManual)}')
    // …y al salir del campo se declara el PROMEDIO de las cargadas.
    expect(pagina).toContain('promedioDeDesglose(sucursalesCatalogo, porcentajes)')
    expect(pagina).toContain('serializarDesglose(periodo, porcentajes)')
    expect(pagina).toContain("'desglose.json'")
    // Sin ninguna carga el punto vuelve a «Sin declarar», no a un 0.
    expect(pagina).toContain("declarar(indicador, promedio === null ? '' : String(promedio))")

    // La columna del PDF sale de esos mismos números…
    expect(pagina).toContain('porSucursal: porTiendaDe()')
    // …y el catálogo que va a la tabla NO trae Oficina Central.
    expect(pagina).toContain('sucursales: sucursalesEvaluadas(sucursalesCatalogo)')
    // El Resumen del PDF lleva, APARTE de la nota, el promedio de los
    // puntos totales de las tiendas que traen dato.
    expect(pagina).toContain('...(conDesglose ? { porSucursal: matriz, puntosPorSucursal } : {})')
    const tabla = fuente('./pdf/cierrePorSucursal.ts')
    expect(tabla).toContain(
      "if (porSucursal?.[i.clave] && Object.keys(porSucursal[i.clave]).length > 0) return 'desglose'"
    )

    // …y el punto paga PROPORCIONAL: 85 % sobre 5 puntos aporta 4,25
    // (el update de `proporcional` ya lo cubre el test de la semilla).
    expect(pagina).toContain('function porTiendaDe')

    // El % NO se teclea: sale del promedio de la lista, así que el campo
    // de la fila es de sólo lectura como los automáticos y los de API.
    expect(pagina).toContain('esDesgloseManual(i.clave) ? (')
    expect(pagina).toContain(
      "'Se declara con el promedio de la lista por sucursal: no se edita a mano.'"
    )
  })

  it('Distribución de carnes se importa de su `.xlsx` de DOS hojas', () => {
    // Está en las dos listas: es importable y su archivo es Excel.
    expect(pagina).toMatch(
      /const CLAVES_IMPORTABLES = \[[\s\S]*?'distribucion_carnes'[\s\S]*?\] as const/
    )
    expect(pagina).toMatch(/const CLAVES_EXCEL = \[[\s\S]*?'distribucion_carnes'[\s\S]*?\] as const/)

    // La importación lee las DOS hojas y le pasa el período…
    expect(pagina).toContain("indicador.clave === 'distribucion_carnes'")
    expect(pagina).toContain("porcentaje: await leerMatrizXlsx(archivo, 'porcentaje')")
    expect(pagina).toContain("distribucion: await leerMatrizXlsx(archivo, 'distribucion')")
    // …se restaura igual al abrir, desde el archivo guardado…
    expect(pagina).toContain("if (clave === 'distribucion_carnes')")
    // …el panel muestra la matriz tienda × segmento…
    expect(pagina).toContain('<DetalleCarnes r={imp.r}')
    // …y la columna del PDF sale de SU desglose, ya calculado.
    expect(pagina).toContain('salida.distribucion_carnes = fila')

    // La regla, en su propio módulo con la tolerancia del equipo.
    const carnes = fuente('./cierresCarnes.ts')
    expect(carnes).toContain('export const TOLERANCIA_CARNES = 1.5')
    expect(carnes).toContain('bandaMin: Math.round((sugerido - TOLERANCIA_CARNES) * 100) / 100')

    // Y el punto deja de ser MANUAL: su % sale del archivo.
    expect(sql).toMatch(
      /set fuente = 'CSV', updated_at = now\(\)\s+where\s+departamento = 'Red de sucursales'\s+and clave = 'distribucion_carnes'\s+and fuente = 'MANUAL'/
    )
    // …y paga PROPORCIONAL: los PTOS que se ganan se notan en la nota.
    expect(sql).toMatch(
      /set proporcional = true, updated_at = now\(\)\s+where\s+departamento = 'Red de sucursales'\s+and clave = 'distribucion_carnes'\s+and proporcional = false/
    )
  })
})

describe('comparativa de precios · se importa del cuadro del Dpto. de Precios', () => {
  it('el % es el promedio de la ÚLTIMA columna del mes, con todas las columnas para el desglose', () => {
    const compras = fuente('./cierresCompras.ts')
    expect(compras).toContain('export function comparativaPreciosDelCsv')
    expect(compras).toContain('TOTAL PORCENTUAL')
    expect(compras).toContain('indiceColumna(cabecera, `sem ${n} %`)')

    // La pantalla: es un CSV (NO un Excel: no está en CLAVES_EXCEL) y el
    // desglose imprime TODAS las columnas por departamento.
    expect(pagina).toContain("'comparativa_precios'")
    expect(pagina).not.toContain('HOJA_COMPARATIVA')
    expect(pagina).toContain('comparativaPreciosDelCsv(texto, periodo)')
    expect(pagina).toContain("tipo: 'comparativa'")
    expect(pagina).toContain('<DetalleComparativa r={imp.r}')

    // Se RESTAURA al abrir, por el mismo camino que la importación.
    expect(pagina).toContain("if (clave === 'comparativa_precios')")

    // Y en la base deja de ser MANUAL (ahora es un CSV).
    expect(sql).toContain("clave = 'comparativa_precios' and fuente = 'MANUAL'")
    expect(sql).toContain("fuente = 'CSV', updated_at = now()")
  })
})

describe('cierre de Compras · la cara POR COMPRADOR', () => {
  it('la pantalla arma la tabla con los datos ya importados y el papel la pinta', () => {
    // La pantalla: por CLAVE, extrae los departamentos del importado con su
    // número y su «cumple», y arma la matriz con el mapa de compradores.
    expect(pagina).toContain('function departamentosDe(clave: string)')
    expect(pagina).toContain('matrizPorComprador({')
    expect(pagina).toContain("rentabilidad_deptos: departamentosDe('rentabilidad_deptos')")
    expect(pagina).toContain('...(conComprador ? { porComprador } : {})')
    // La regla de Comparativa usa el MISMO juez que el punto.
    expect(pagina).toContain('alcanzaElPunto(indicador, f.totalPorcentual)')

    // El papel: la segunda cara con su título y sus notas.
    const pdf = fuente('./pdf/cierreKpi.ts')
    expect(pdf).toContain("rotulo: 'Por comprador'")
    expect(pdf).toContain('notasPorComprador(datos.porComprador)')

    // Y la regla de cada columna vive en el módulo.
    const tabla = fuente('./pdf/cierrePorComprador.ts')
    expect(tabla).toContain("rentabilidad_deptos: 'promedio'")
    expect(tabla).toContain("comparativa_precios: 'promedio'")
    expect(tabla).toContain("objetivos_ventas: 'cumplen'")
    expect(tabla).toContain("devoluciones_centro_depto: 'cumplen'")
    expect(tabla).toContain("frecuencia_despacho: 'cumplen'")

    // Las Órdenes de compra son de los analistas: fuera de la tabla.
    expect(tabla).toContain("FUERA_DE_COMPRADORES = new Set(['oc_abiertas', 'oc_no_programadas'])")

    // Armado a prueba de errores: si algo falla se AVISA en pantalla en
    // vez de perder el PDF en silencio, y sin departamentos importados
    // también se dice por qué salió sin esa hoja.
    expect(pagina).toContain('No se pudo armar el PDF del cierre')
    expect(pagina).toContain('sin la hoja por comprador')
    // …y un importado guardado con la versión anterior del parser (sin
    // `departamentos`) no tira el armado entero.
    expect(pagina).toContain('p.departamentos ?? []')
  })
})

describe('cierres · modificar los valores, con el por qué escrito', () => {
  const pdfKpi = fuente('../lib/pdf/cierreKpi.ts')

  it('la pantalla ofrece la modificación ANTES y DESPUÉS de cerrar', () => {
    // Se entra desde el menú de acciones, con el cierre ABIERTO o CERRADO:
    // el papel tiene que salir con lo que se modificó.
    expect(pagina).toContain('Modificar valores declarados')
    expect(pagina).toContain('setModificando(true)')
    expect(pagina).toContain('cierre && puedeCerrar && !modificando')
    // El aviso de la barra cambia según el estado del corte.
    expect(pagina).toContain("cerrado ? 'Modificando un cierre cerrado.' : 'Modificando los valores declarados.'")
    // En un ABIERTO no hay nota que aplicar: sólo se guardan los %.
    expect(pagina).toContain('r.nota_nueva === null')

    // EN MODO MODIFICAR todos los % son campo —hasta los de API, CSV o
    // automático—: se puede pisar a mano lo que venga de una fuente.
    expect(pagina).toContain('EN MODO MODIFICAR esto se')
    // Y el valor manual NO lo pisa el automático en la siguiente carga.
    expect(pagina).toContain('if (modificados.has(i.id)) continue')
    // El efecto que sincroniza el % con el archivo NO pisa lo que se
    // teclea mientras se modifica: ése era el que devolvía el 0 al tipear.
    expect(pagina).toContain('mientras se está MODIFICANDO manda lo que se teclea')
    expect(pagina).toContain('if (modificados.has(ind.id)) continue')

    // Mientras se modifica, los % se editan EN MEMORIA: el blur no escribe
    // (el trigger no lo deja) y el punto de partida es lo GUARDADO.
    expect(pagina).toContain('cerrado && !modificando')
    expect(pagina).toContain('if (!modificando) void declarar')
    expect(pagina).toContain('setValoresGuardados({ ...crudo })')

    // CADA CAMBIO con SU propio comentario, con el MISMO mínimo que la base.
    expect(pagina).toContain('Por qué cambia cada valor')
    expect(pagina).toContain('comentariosListos')
    expect(pagina).toContain('comentario.trim().length < 10')
    expect(pagina).toContain('setComentarios(Object.fromEntries')
    expect(pagina).toContain('modificarValoresCerrados')
    expect(pagina).toContain('comentario: (comentarios[c.indicador_id]')
    expect(datos).toContain("rpc('cierre_modificar_valores'")

    // Y las modificaciones se LEEN para llevarlas al papel.
    expect(pagina).toContain('listarCambiosCierre')
    expect(pagina).toContain('cambios,')
  })

  it('la base exige el comentario y deja la movida anotada', () => {
    expect(sql).toContain('create or replace function public.cierre_modificar_valores(')
    // CADA % modificado necesita SU comentario (mismo mínimo que la tabla)
    // y queda en SU propia fila de la historia.
    expect(sql).toContain('length(trim(comentario)) >= 10')
    expect(sql).toContain('Cada %% modificado necesita su propio comentario')
    expect(sql).toContain('UNA FILA POR VALOR MODIFICADO')
    expect(sql).toContain("current_setting('app.cierre_modificacion', true)")
    // Con el CERRADO recalcula con la MISMA cuenta que al cerrar y reaplica
    // a los pagos; con el ABIERTO sólo guarda los %.
    expect(sql).toContain("if v_estado = 'CERRADO' then")
    expect(sql).toContain('v_resultado := public.cerrar_indicadores(p_periodo, p_departamento);')
    // La historia guarda qué punto cambió y de cuánto a cuánto.
    expect(sql).toContain('create table if not exists public.cierre_cambio')
    expect(sql).toContain("'antes', v_antes")
    // EL PAPEL lleva la modificación, antes del resumen.
    expect(pdfKpi).toContain('cambios?: readonly CierreCambio[]')
    expect(pdfKpi).toContain('Modificado el ')
  })
})

describe('cierres · el PDF que firma Presidencia para el pago', () => {
  it('se sube y se ve desde el menú Acciones, en el bucket de cierres', () => {
    // La capa: uno por corte, con nombre fijo, en el MISMO bucket privado
    // que los CSV y las capturas — sus políticas ya lo cubren, así que no
    // hace falta SQL nuevo.
    expect(datos).toContain('export async function subirPdfPresidencia')
    expect(datos).toContain('export async function pdfPresidenciaDe')
    expect(datos).toContain("const PDF_PRESIDENCIA = 'presidencia.pdf'")
    expect(datos).toContain(".from('cierres')")
    // Sólo entra un PDF.
    expect(datos).toContain('El archivo tiene que ser un PDF.')

    // En la pantalla: subir (o cambiar) y ver, desde Acciones y sólo con
    // permiso para cerrar.
    expect(pagina).toContain('Subir PDF de Presidencia')
    expect(pagina).toContain('Cambiar PDF de Presidencia')
    expect(pagina).toContain('Ver PDF de Presidencia')
    expect(pagina).toContain('subirPdfPresidencia(periodo, departamento, archivo)')
    expect(pagina).toContain('pdfPresidenciaDe(p, d)')
  })
})
