import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bloqueSql } from './supabaseSql'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

/**
 * Acuerdos Comerciales: el cableado.
 *
 * Las reglas puras (`acuerdos.test.ts`) y el RLS (`acuerdos-sql.test.ts`)
 * tienen sus propios tests; éste mira lo que ninguno ve: que la pantalla
 * exista con SU ruta y SU menú, que los TRES roles estén en la misma
 * terna en los tres lugares (menú, ruta y base), y que la pantalla pida
 * los permisos que la base realmente aplica.
 */
describe('acuerdos comerciales · la ruta y el menú', () => {
  const app = fuente('../App.tsx')
  const consola = fuente('../components/layouts/ConsoleLayout.tsx')

  it('la ruta está dentro de la consola y pide los TRES roles del módulo', () => {
    expect(app).toContain('<ConsoleLayout />')
    // `/*`: cada vista del módulo es su propia ruta hija (el menú lateral
    // enlaza a todas y recargar no pierde la pantalla).
    expect(app).toMatch(
      /path="\/acuerdos\/\*"[\s\S]{0,240}roles=\{\[\s*'LIDER',\s*'COOR_ACU',\s*'AUD_EX'\s*\]}/
    )
    expect(app).toContain("import('./pages/acuerdos/AcuerdosComerciales')")
  })

  it('el menú ofrece el módulo a los tres roles y sólo a ellos', () => {
    // Las SEIS vistas del módulo, como submenús de «Comercial».
    for (const ruta of [
      '/acuerdos',
      '/acuerdos/planos',
      '/acuerdos/proveedores',
      '/acuerdos/acuerdos',
      '/acuerdos/calendario',
      '/acuerdos/historial'
    ]) {
      expect(consola).toContain(`to: '${ruta}'`)
    }
    // La raíz se marca sólo en la raíz (`end`), si no quedaría activa siempre.
    expect(consola).toContain("{ to: '/acuerdos', label: 'Dashboard', end: true")
    expect(consola).toContain("'/acuerdos': {")
    expect(consola).toContain('Acuerdos comerciales')

    const item = /to: '\/acuerdos\/planos'[\s\S]{0,200}roles: \[([^\]]+)\]/.exec(consola)
    expect(item).toBeTruthy()
    const roles = item![1]
    expect(roles).toContain("'LIDER'")
    expect(roles).toContain("'COOR_ACU'")
    expect(roles).toContain("'AUD_EX'")
    expect(roles).not.toContain("'GERENTE_S'")

    // Y para el Coordinador y el Auditor esa sección es TODO lo que ven.
    expect(consola).toContain(
      "if (rol === 'COOR_ACU' || rol === 'AUD_EX') return visibles.filter((s) => s.seccion === 'Comercial')"
    )
  })

  it('cada vista tiene su título en la barra superior', () => {
    for (const ruta of [
      '/acuerdos/planos',
      '/acuerdos/proveedores',
      '/acuerdos/acuerdos',
      '/acuerdos/calendario',
      '/acuerdos/historial'
    ]) {
      expect(consola).toContain(`'${ruta}': {`)
    }
  })
})

describe('acuerdos comerciales · los permisos de la pantalla', () => {
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')

  it('gestionar y cobrar salen de los mismos cortes que en RLS', () => {
    expect(pagina).toContain('gestionaAcuerdos(rol)')
    expect(pagina).toContain('cobraAcuerdos(rol)')
    // El Líder entra a mirar pero no le aparece el alta ni el botón nuevo.
    expect(pagina).toContain('puedeGestionar && vista')
    expect(pagina).toContain('puedeCobrar={puedeCobrar}')
    expect(pagina).toContain('puedeGestionar={puedeGestionar}')
  })

  it('las fechas de cobro y la mora se calculan, no se guardan', () => {
    const logica = fuente('./acuerdos.ts')
    expect(logica).toContain('export function fechasDeCobro')
    expect(logica).toContain('export function enMora')

    // El calendario las usa y la base sólo guarda lo cobrado.
    const calendario = fuente('../pages/acuerdos/CalendarioAcuerdos.tsx')
    expect(calendario).toContain('fechasDeCobro')
    expect(calendario).toContain('enMora')
    expect(pagina).toContain('registrarCobro')
  })
})

describe('acuerdos comerciales · los días de corte', () => {
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
  const datos = fuente('./data/acuerdos.ts')

  it('el formulario los pide, el guardado los valida y la base los recibe', () => {
    // La pantalla: el campo y el pase al guardado.
    expect(pagina).toContain('Días de corte del cobro')
    expect(pagina).toContain('dias_corte: formAcuerdo.dias_corte')
    // La capa de datos: al menos uno, y todos de 1 a 31.
    expect(datos).toContain('Marcá al menos un día de corte del cobro.')
    expect(datos).toContain('Los días de corte van de 1 a 31.')
    expect(datos).toContain('dias_corte: dias')
    // Y la columna, con su forma, en el bloque del esquema.
    const sql = bloqueSql('acuerdos-comerciales.sql')
    expect(sql).toContain('dias_corte smallint[]')
    expect(sql).toContain('acuerdo_corte_chk')
  })
})

describe('acuerdos comerciales · el cobro del Auditor', () => {
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
  const calendario = fuente('../pages/acuerdos/CalendarioAcuerdos.tsx')
  const datos = fuente('./data/acuerdos.ts')

  it('un cobro ya registrado se corrige sin perder su fecha de pago', () => {
    // La pantalla ofrece la edición y la cablea a la capa de datos.
    expect(calendario).toContain('Editar cobro')
    expect(calendario).toContain('onActualizar')
    expect(pagina).toContain('onActualizar={async (entrada)')
    // La corrección sólo toca monto y comprobante: `pagado_en` no entra en
    // el update, así la fecha en que se cobró de verdad queda intacta.
    expect(datos).toContain('export async function actualizarCobro')
    expect(datos).toMatch(/update\(\{\s*monto: entrada\.monto,\s*comprobante/)
    // El archivo sigue subiendo al mismo prefijo `comprobantes/` del acuerdo.
    expect(datos).toContain('comprobantes/${acuerdoId}/')
  })

  it('el calendario no esconde las cuotas de un acuerdo vencido', () => {
    // Una cuota sin cobrar de un contrato YA TERMINADO sigue siendo deuda:
    // el filtro de vigencia la escondía y el Auditor nunca podía cobrarla
    // (ni la tarjeta «cuentas pendientes» la contaba). Sólo la baja lógica
    // queda afuera.
    expect(calendario).not.toMatch(/if \(!vigente\(/)
    expect(calendario).toContain('if (a.activo === false) continue')
  })

  it('la tabla de acuerdos también ofrece cobrar, con las cuotas del cronograma', () => {
    // La otra puerta del Auditor: botón «Cobrar» en la fila, tras la misma
    // `puedeCobrar` que el calendario.
    expect(pagina).toContain('Cobrar')
    expect(pagina).toContain('abrirCobro')
    // Las cuotas salen del MISMO cronograma que el calendario (pendientesDe
    // llama a fechasDeCobro con los días de corte) y sólo las sin pagar.
    expect(pagina).toContain('pendientesDe')
    // Y se registran con la misma función: misma RLS, mismo upsert.
    expect(pagina).toContain('registrarCobro({')
  })
})

describe('acuerdos comerciales · el dashboard', () => {
  const dashboard = fuente('../pages/acuerdos/DashboardAcuerdos.tsx')
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
  const selector = fuente('../pages/acuerdos/SelectorRango.tsx')
  const consola = fuente('../components/layouts/ConsoleLayout.tsx')

  it('una tarjeta de la fila cuenta los acuerdos sin contrato adjunto', () => {
    expect(dashboard).toContain('Acuerdos sin contrato adjunto')
    // Cuenta TODOS los acuerdos sin `contrato` (también los de baja), no
    // sólo los vigentes: si el papel nunca se subió, sigue sin estar.
    expect(dashboard).toContain('acuerdos.filter((a) => !a.contrato)')
    // Y la fila pasó de cuatro a cinco columnas para que no quede suelta.
    expect(dashboard).toContain('lg:grid-cols-5')
  })

  it('el filtro de la barra es un rango Desde – Hasta, no un mes', () => {
    // La píldora con su panel: tramos rápidos + los dos campos de fecha.
    expect(pagina).toContain('SelectorRango')
    expect(selector).toContain('type="date"')
    expect(selector).toContain('Mes pasado')
    expect(selector).toContain('Últimos 30 días')
    expect(selector).not.toContain('type="month"')
    // Y el dashboard recibe los dos extremos.
    expect(dashboard).toContain('desde: string')
    expect(dashboard).toContain('hasta: string')
    // La píldora se cuelga en la ZONA CENTRAL de la barra (no en la de
    // acciones), que existe en el ConsoleLayout: así no desborda la barra
    // y el rango queda centrado.
    expect(pagina).toContain('destino="centro-cabecera"')
    expect(consola).toContain('id="centro-cabecera"')
  })

  it('«Por cobrar» suma las cuotas SIN cobrar del rango, vencidos incluidos', () => {
    expect(dashboard).toContain('Por cobrar (periodo)')
    // Sólo las fechas de cobro dentro del rango…
    expect(dashboard).toContain('fecha < desde || fecha > hasta')
    // …que todavía no tengan cobro registrado, con el MISMO cronograma
    // que el calendario (días de corte incluidos).
    expect(dashboard).toContain('cobradas.has')
    expect(dashboard).toContain('fechasDeCobro(')
    // No es «lo vigente»: la baja lógica es lo único que queda afuera.
    expect(dashboard).toContain('if (a.activo === false) continue')
  })
})

describe('acuerdos comerciales · el bloque en el esquema', () => {
  it('existe, con sus tablas, sus tres funciones de permiso y el bucket', () => {
    const sql = bloqueSql('acuerdos-comerciales.sql')

    for (const tabla of [
      'acuerdo_tipo_espacio',
      'acuerdo_catalogo',
      'acuerdo_proveedor',
      'acuerdo_plano',
      'acuerdo_espacio',
      'acuerdo_comercial',
      'acuerdo_cobro'
    ]) {
      expect(sql).toContain(`create table if not exists public.${tabla}`)
    }

    expect(sql).toContain('create or replace function public.es_coordinador_acu()')
    expect(sql).toContain('create or replace function public.es_aud_ex()')
    expect(sql).toContain('create or replace function public.puede_ver_acuerdos()')
    expect(sql).toContain("values ('acuerdos', 'acuerdos', false)")

    // Los checks de rol de los dos roles nuevos.
    expect(sql).toContain("'COOR_ACU','AUD_EX'")
  })
})
