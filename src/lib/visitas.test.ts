import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bloqueSql } from './supabaseSql'
import {
  MOTIVOS_VISITA,
  coincideConHistorial,
  errorDePlan,
  estadoDelDia,
  lineasDeLaCelda,
  type PlanVisita
} from './data/visitas'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const app = fuente('../App.tsx')
const consola = fuente('../components/layouts/ConsoleLayout.tsx')
const datos = fuente('./data/visitas.ts')
const pantalla = fuente('../pages/visitas/PlanificadorVisitas.tsx')
const sql = bloqueSql('visitas.sql')

/** Un día cualquiera, para que cada test pida sólo lo que le importa. */
function plan(serie: Partial<PlanVisita>): PlanVisita {
  return {
    fecha: '2026-12-16',
    sucursalId: 's1',
    sucursalNombre: 'Norte',
    motivo: null,
    detalle: '',
    ...serie
  }
}

describe('visitas · contra el historial', () => {
  it('coincide sólo con una evaluación de ESA sucursal en ESA fecha', () => {
    const evaluaciones = [
      { fecha: '2026-12-16', sucursalId: 's1' },
      { fecha: '2026-12-16', sucursalId: 's2' }
    ]
    expect(coincideConHistorial({ fecha: '2026-12-16', sucursalId: 's1' }, evaluaciones)).toBe(true)
    // Otra sucursal el mismo día: no coincide (hay que justificar).
    expect(coincideConHistorial({ fecha: '2026-12-16', sucursalId: 's3' }, evaluaciones)).toBe(false)
    // La misma sucursal en OTRO día tampoco.
    expect(coincideConHistorial({ fecha: '2026-12-17', sucursalId: 's1' }, evaluaciones)).toBe(false)
    // Un día SIN ninguna evaluación tampoco coincide: el día sin respaldo
    // es exactamente lo que hay que justificar.
    expect(coincideConHistorial({ fecha: '2026-12-20', sucursalId: 's1' }, [])).toBe(false)
    // Sin sucursal elegida, nunca.
    expect(coincideConHistorial({ fecha: '2026-12-16', sucursalId: null }, evaluaciones)).toBe(false)
  })

  it('el estado de un día: lo ya hecho, lo que falta y lo que AÚN NO LLEGÓ', () => {
    const hoy = '2026-12-16'
    const evaluaciones = [{ fecha: '2026-12-16', sucursalId: 's1' }]
    // Sin plan y sin evaluación: la celda queda vacía.
    expect(estadoDelDia('2026-12-17', undefined, evaluaciones, hoy)).toBe('vacio')
    // SIN plan pero CON evaluación: se pinta igual —es lo YA hecho, que
    // antes salía una celda en blanco.
    expect(estadoDelDia('2026-12-16', undefined, evaluaciones, hoy)).toBe('evaluada')
    // HOY (el día LLEGÓ): se cruza contra el historial.
    expect(estadoDelDia('2026-12-16', plan({ sucursalId: 's1' }), evaluaciones, hoy)).toBe('coincide')
    expect(estadoDelDia('2026-12-16', plan({ sucursalId: 's2' }), evaluaciones, hoy)).toBe('pendiente')
    expect(
      estadoDelDia(
        '2026-12-16',
        plan({ sucursalId: 's2', motivo: 'Visite otra sucursal' }),
        evaluaciones,
        hoy
      )
    ).toBe('justificado')
    // Un día PASADO sin evaluación tampoco calza: falta justificar.
    expect(estadoDelDia('2026-12-10', plan({ sucursalId: 's1' }), [], hoy)).toBe('pendiente')
    // EL DÍA AÚN NO LLEGÓ: AMARILLO — todavía no se cruza nada, y no se
    // le puede pedir justificación al mañana.
    expect(estadoDelDia('2026-12-20', plan({ sucursalId: 's1' }), [], hoy)).toBe('porvenir')
    // …aunque traiga una evaluación cargada, el futuro manda amarillo.
    expect(
      estadoDelDia('2026-12-20', plan({ sucursalId: 's1' }), evaluaciones, hoy)
    ).toBe('porvenir')
  })

  it('una misma fecha lista las sucursales UNA DEBAJO DE LA OTRA', () => {
    const nombres = new Map([
      ['e1', 'Euromaxx Villas de Aragua'],
      ['e2', 'Círculo Militar'],
      ['e3', 'Norte']
    ])
    const varias = [
      { fecha: '2026-12-16', sucursalId: 'e1' },
      { fecha: '2026-12-16', sucursalId: 'e2' }
    ]
    // SIN plan: las DOS como RENGLONES SEPARADOS — no van juntadas en una
    // línea con «·», ni cortadas con «+N».
    expect(lineasDeLaCelda('2026-12-16', undefined, varias, nombres)).toEqual({
      principal: '',
      evaluadas: ['Euromaxx Villas de Aragua', 'Círculo Militar']
    })
    // Tres evaluadas, tres renglones: lo que pone el tope es la altura de
    // la celda, no la cantidad de sucursales.
    const tres = [...varias, { fecha: '2026-12-16', sucursalId: 'e3' }]
    expect(lineasDeLaCelda('2026-12-16', undefined, tres, nombres).evaluadas).toEqual([
      'Euromaxx Villas de Aragua',
      'Círculo Militar',
      'Norte'
    ])
    // CON plan: la planificada en SU renglón y las evaluadas debajo.
    const planNorte = plan({ sucursalId: 'e3', sucursalNombre: 'Norte' })
    expect(lineasDeLaCelda('2026-12-16', planNorte, varias, nombres)).toEqual({
      principal: 'Norte',
      evaluadas: ['Euromaxx Villas de Aragua', 'Círculo Militar']
    })
    // Si lo evaluado ES lo planificado, la sucursal no se repite.
    expect(
      lineasDeLaCelda('2026-12-16', planNorte, [{ fecha: '2026-12-16', sucursalId: 'e3' }], nombres)
        .evaluadas
    ).toEqual([])
    // Un día sin evaluaciones, sin nada que pintar.
    expect(lineasDeLaCelda('2026-12-20', undefined, [], nombres)).toEqual({
      principal: '',
      evaluadas: []
    })
  })

  it('si no coincide, el motivo y el detalle son OBLIGATORIOS', () => {
    // Coincide: no pide nada.
    expect(errorDePlan(plan({}), true)).toBeNull()
    expect(errorDePlan(plan({ sucursalId: null }), false)).toMatch(/Elegí la sucursal/)
    expect(errorDePlan(plan({ motivo: null }), false)).toMatch(/motivo/)
    expect(
      errorDePlan(plan({ motivo: 'Incumplimiento de transporte', detalle: '   ' }), false)
    ).toMatch(/qué se hizo/)
    expect(
      errorDePlan(
        plan({ motivo: 'Incumplimiento de transporte', detalle: 'La camioneta estaba en taller' }),
        false
      )
    ).toBeNull()
  })

  it('los motivos fijos traen el INCUMPLIMIENTO DE TRANSPORTE y los valida la base', () => {
    expect(MOTIVOS_VISITA).toContain('Incumplimiento de transporte')
    expect(MOTIVOS_VISITA).toContain('Visite otra sucursal')
    // La lista del código y la del CHECK tienen que ser la MISMA: si se
    // agrega un motivo acá y no en la base, el guardado falla en pantalla.
    for (const motivo of MOTIVOS_VISITA) expect(sql, motivo).toContain(`'${motivo}'`)
    expect(sql).toContain(
      'constraint visita_plan_justificado check (motivo is null or length(trim(detalle)) > 0)'
    )
  })
})

describe('visitas · dónde vive', () => {
  it('vive en el grupo de GESTIÓN, que es sólo del Líder', () => {
    // MENÚ: el enlace está en la rama de `config` que se arma para el
    // Líder — antes tenía SECCIÓN PROPIA, con los cinco roles que leen
    // el historial. Al mudarlo a Gestión, el menú queda sólo para el que
    // administra la consola.
    expect(consola).toContain("to: '/visitas', label: 'Planificador'")
    expect(consola).not.toContain("{ seccion: 'Visitas', items: [")
    expect(consola).toContain('<MapPin className="h-5 w-5" />')
    // La RUTA sigue abierta a los roles del historial (`ROLES_DASHBOARD`):
    // un enlace que no está en el menú no es una puerta cerrada, sólo un
    // atajo que nadie pinta — la cerradura de datos sigue siendo la RLS.
    expect(app).toContain('path="/visitas"')
    expect(app).toMatch(/path="\/visitas"[\s\S]{0,200}roles=\{ROLES_DASHBOARD\}/)
    expect(app.indexOf('path="/visitas"')).toBeGreaterThan(app.indexOf('<ConsoleLayout />'))
    expect(app).toContain("import('./pages/visitas/PlanificadorVisitas')")
    // Y su título en la barra.
    expect(consola).toContain("'/visitas': {")
    expect(pantalla).toContain('export function PlanificadorVisitas')
  })

  it('compara contra el HISTORIAL y NO guarda la comparación', () => {
    // La capa lee sólo FECHA y SUCURSAL de `evaluaciones` —lo que compara—
    // y el resultado se recalcula al pintar: si la evaluación se carga
    // después, el día se corrige solo.
    expect(datos).toContain(".from('evaluaciones')")
    expect(datos).toContain("select('fecha, sucursal_id')")
    // La comparación se hace EN PANTALLA con lo recién cargado (nunca se
    // guarda): en la grilla con `estadoDelDia` y en el panel con
    // `coincideConHistorial`.
    expect(pantalla).toContain('estadoDelDia(fecha, plan, evaluaciones, hoy)')
    expect(pantalla).toContain(
      'coincideConHistorial({ fecha: plan.fecha, sucursalId }, evaluaciones)'
    )
    // Y la justificación vive en la MISMA tabla, con la cerradura del rol.
    expect(sql).toContain('create table if not exists public.visita_plan')
    expect(sql).toContain('create policy visita_plan_gestion on public.visita_plan')
    expect(sql).toContain(
      "p.rol in ('LIDER', 'GERENTE_S', 'GERENTE_C', 'GERENTE_TH', 'EVALUADOR')"
    )
  })

  it('la pantalla muestra el veredicto y sólo pide justificación cuando falla', () => {
    // Los tres estados del día en la grilla.
    expect(pantalla).toContain("'border-emerald-300 bg-emerald-50 hover:bg-emerald-100'")
    expect(pantalla).toContain("'border-amber-300 bg-amber-50 hover:bg-amber-100'")
    expect(pantalla).toContain("'border-red-300 bg-red-50 hover:bg-red-100'")
    // La justificación se pinta SÓLO si no coincide y el día ya llegó…
    expect(pantalla).toContain('{sucursalId && !coincide && !esFuturo ? (')
    // …y el resumen del mes separa lo que falta justificar.
    expect(pantalla).toContain('Sin justificar')
    expect(pantalla).toContain('sinJustificar')
  })

  it('la grilla pinta las evaluaciones YA HECHAS y el panel muestra el historial siempre', () => {
    // Día SIN plan pero CON evaluación: celda AZUL con el nombre del
    // historial —antes salía en blanco, que era el reclamo—…
    expect(pantalla).toContain("'border-sky-300 bg-sky-50 hover:bg-sky-100'")
    expect(pantalla).toContain("evaluada: 'Evaluada'")
    // …con su cuadrito en la leyenda.
    expect(pantalla).toContain('evaluada en el historial')
    // Y CADA sucursal evaluada en su RENGLÓN: en la celda van una
    // debajo de la otra, no juntadas en una línea.
    expect(pantalla).toContain('{evaluadas.map((n, i) => (')
    // El panel dice qué registra el historial SIEMPRE: antes sólo lo
    // mostraba después de elegir una sucursal.
    expect(pantalla).toContain('El historial registra:')
    expect(pantalla).toContain('Ese día no hay evaluaciones registradas.')
    // Y al cambiar de mes se limpian: si no, el mes nuevo se compararía
    // contra las evaluaciones del anterior (y si la llamada falla,
    // quedarían para siempre).
    expect(pantalla).toContain('setEvaluaciones([])')
  })

  it('lo planificado que AÚN NO LLEGÓ va en amarillo, sin pedir justificación', () => {
    // La regla: planificado y el día no llegó → AMARILLO; llegó y calza
    // → verde; llegó y no calza → ROJO.
    expect(pantalla).toContain("porvenir: 'border-amber-300 bg-amber-50 hover:bg-amber-100'")
    expect(pantalla).toContain("porvenir: 'Por venir'")
    expect(pantalla).toContain('por venir (el día no llegó)')
    // El editor avisa que todavía no se cruza nada…
    expect(pantalla).toContain(
      'El día aún no llegó: se cruza con el historial cuando se haga la evaluación.'
    )
    // …y NO le pide motivo ni detalle: a un día futuro no se lo puede
    // justificar (se pasa como si calzara sólo para saltear ese freno).
    expect(pantalla).toContain('errorDePlan(armado, coincide || esFuturo)')
    // El resumen también los separa: un día por venir no cuenta como
    // «sin justificar».
    expect(pantalla).toContain('const llegados = delMes.filter((p) => p.fecha <= hoy)')
    expect(pantalla).toContain('>Por venir<')
  })

  it('la agenda del mes llena el costado, sin pisarse ni esconder sucursales', () => {
    // La columna derecha quedaba MEDIA PANTALLA EN BLANCO debajo del
    // editor: ahora lista los días con algo (plan o evaluación), con su
    // color, y el clic abre ese día.
    expect(pantalla).toContain('const agenda = [...new Set([')
    expect(pantalla).toContain('Agenda de ${MESES[mes.mes]}')
    expect(pantalla).toContain('onClick={() => setDia(fecha)}')
    // Cada renglón lleva el MISMO color que la celda de la grilla.
    expect(pantalla).toContain('style={{ background: COLOR_ESTADO[estado] }}')
    // LA FECHA NO PISA EL NOMBRE: la columna mide w-20 (80px), que sí le
    // entra a `08/12/2026` (~65px) — con w-12 (48px) se desbordaba de su
    // caja y pisaba la sucursal.
    expect(pantalla).toContain('w-20 shrink-0 pt-0.5 font-bold tabular-nums text-slate-600')
    // Y lista TODAS las sucursales del día, una debajo de la otra, por el
    // MISMO camino que la celda de la grilla: antes sólo pintaba la
    // planificada y una evaluada de más («IPSFA, Santa Rita y La Mora»
    // salía como «Santa Rita»).
    expect(pantalla).toContain('...evaluadas.map((n) => ({ texto: n, celeste: true }))')
    expect(pantalla).toContain('block truncate')
  })
})
