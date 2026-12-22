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
  type PlanSucursal,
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

/** Una sucursal del plan, con sus evaluadores (pueden ser varios). */
function sucursal(serie: Partial<PlanSucursal>): PlanSucursal {
  return {
    sucursalId: 's1',
    sucursalNombre: 'Norte',
    evaluadores: [],
    ...serie
  }
}

/** Un día con UNA sucursal: para los tests que no necesitan varias. */
function plan(serie: Partial<PlanVisita>): PlanVisita {
  return {
    fecha: '2026-12-16',
    horaSalida: null,
    horaRetorno: null,
    sucursales: [sucursal({})],
    motivo: null,
    detalle: '',
    ...serie
  }
}

describe('visitas · contra el historial', () => {
  it('calza sólo si TODAS las sucursales del día están evaluadas', () => {
    const evaluaciones = [
      { fecha: '2026-12-16', sucursalId: 's1' },
      { fecha: '2026-12-16', sucursalId: 's2' }
    ]
    // Una sucursal planificada y evaluada → calza.
    expect(coincideConHistorial('2026-12-16', [sucursal({})], evaluaciones)).toBe(true)
    // Planificada otra que NO se evaluó → no calza.
    expect(
      coincideConHistorial('2026-12-16', [sucursal({ sucursalId: 's3' })], evaluaciones)
    ).toBe(false)
    // DOS planificadas y sólo UNA evaluada → no calza: falta la otra.
    expect(
      coincideConHistorial(
        '2026-12-16',
        [sucursal({}), sucursal({ sucursalId: 's3' })],
        evaluaciones
      )
    ).toBe(false)
    // Las DOS evaluadas → calza.
    expect(
      coincideConHistorial(
        '2026-12-16',
        [sucursal({}), sucursal({ sucursalId: 's2' })],
        evaluaciones
      )
    ).toBe(true)
    // Otra fecha, no.
    expect(coincideConHistorial('2026-12-17', [sucursal({})], evaluaciones)).toBe(false)
    // Sin sucursales planificadas, nunca: no hay nada que cruzar.
    expect(coincideConHistorial('2026-12-16', [], evaluaciones)).toBe(false)
  })

  it('el estado de un día: lo ya hecho, lo que falta y lo que AÚN NO LLEGÓ', () => {
    const hoy = '2026-12-16'
    const evaluaciones = [{ fecha: '2026-12-16', sucursalId: 's1' }]
    // Sin plan y sin evaluación: la celda queda vacía.
    expect(estadoDelDia('2026-12-17', undefined, evaluaciones, hoy)).toBe('vacio')
    // SIN plan pero CON evaluación: se pinta igual —es lo YA hecho.
    expect(estadoDelDia('2026-12-16', undefined, evaluaciones, hoy)).toBe('evaluada')
    // HOY (el día LLEGÓ): se cruza contra el historial.
    expect(estadoDelDia('2026-12-16', plan({}), evaluaciones, hoy)).toBe('coincide')
    expect(
      estadoDelDia('2026-12-16', plan({ sucursales: [sucursal({ sucursalId: 's2' })] }), evaluaciones, hoy)
    ).toBe('pendiente')
    expect(
      estadoDelDia(
        '2026-12-16',
        plan({ sucursales: [sucursal({ sucursalId: 's2' })], motivo: 'Visite otra sucursal' }),
        evaluaciones,
        hoy
      )
    ).toBe('justificado')
    // Un día PASADO sin evaluación tampoco calza: falta justificar.
    expect(estadoDelDia('2026-12-10', plan({}), [], hoy)).toBe('pendiente')
    // EL DÍA AÚN NO LLEGÓ: AMARILLO — no se cruza nada todavía.
    expect(estadoDelDia('2026-12-20', plan({}), [], hoy)).toBe('porvenir')
    expect(estadoDelDia('2026-12-20', plan({}), evaluaciones, hoy)).toBe('porvenir')
  })

  it('una misma fecha lista las sucursales UNA DEBAJO DE LA OTRA', () => {
    const nombres = new Map([
      ['e1', 'Euromaxx Villas de Aragua'],
      ['e2', 'Círculo Militar'],
      ['e3', 'Norte']
    ])
    const evaluadasDelDia = [
      { fecha: '2026-12-16', sucursalId: 'e1' },
      { fecha: '2026-12-16', sucursalId: 'e2' }
    ]
    // SIN plan: las DOS como RENGLONES SEPARADOS.
    expect(lineasDeLaCelda('2026-12-16', undefined, evaluadasDelDia, nombres)).toEqual({
      planificadas: [],
      evaluadas: ['Euromaxx Villas de Aragua', 'Círculo Militar']
    })
    // CON DOS planificadas: las DOS, una debajo de la otra…
    const planDos = plan({
      sucursales: [
        sucursal({ sucursalId: 'e1', sucursalNombre: 'Euromaxx Villas de Aragua' }),
        sucursal({ sucursalId: 'e2', sucursalNombre: 'Círculo Militar' })
      ]
    })
    expect(lineasDeLaCelda('2026-12-16', planDos, [], nombres).planificadas).toEqual([
      'Euromaxx Villas de Aragua',
      'Círculo Militar'
    ])
    // …y si se evaluó UNA que NO estaba planificada, va debajo (celeste).
    expect(
      lineasDeLaCelda('2026-12-16', planDos, [{ fecha: '2026-12-16', sucursalId: 'e3' }], nombres)
        .evaluadas
    ).toEqual(['Norte'])
    // La que SÍ estaba planificada no se repite en dos colores.
    expect(
      lineasDeLaCelda('2026-12-16', planDos, [{ fecha: '2026-12-16', sucursalId: 'e1' }], nombres)
        .evaluadas
    ).toEqual([])
    // Un día sin evaluaciones, sin nada que pintar.
    expect(lineasDeLaCelda('2026-12-20', undefined, [], nombres)).toEqual({
      planificadas: [],
      evaluadas: []
    })
  })

  it('si no coincide, hay que tener al menos una sucursal, motivo y detalle', () => {
    expect(errorDePlan(plan({}), true)).toBeNull()
    expect(errorDePlan(plan({ sucursales: [] }), false)).toMatch(/al menos una sucursal/)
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

  it('las horas del día: salida y retorno, sin retorno anterior', () => {
    // Las dos columnas están en la base…
    expect(sql).toContain('hora_salida time')
    expect(sql).toContain('hora_retorno time')
    // …con su check: la BASE no deja un retorno anterior a la salida.
    expect(sql).toContain(
      'check (hora_retorno is null or hora_salida is null or hora_retorno >= hora_salida)'
    )
    // La pantalla los pide con los dos inputs (con el «Hasta» cruzado)…
    expect(pantalla).toContain('type="time"')
    expect(pantalla).toContain('aria-label="Hora de salida"')
    expect(pantalla).toContain('aria-label="Hora de retorno"')
    expect(pantalla).toContain('min={horaSalida || undefined}')
    // …y la capa lo valida ANTES de mandar.
    expect(datos).toContain('hora_salida: plan.horaSalida || null')
    expect(errorDePlan(plan({ horaSalida: '08:00', horaRetorno: '07:00' }), true)).toMatch(
      /anterior a la de salida/
    )
    // Con el orden correcto, o sin horas, no molesta.
    expect(errorDePlan(plan({ horaSalida: '08:00', horaRetorno: '17:30' }), true)).toBeNull()
    expect(errorDePlan(plan({ horaSalida: null, horaRetorno: null }), true)).toBeNull()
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
    // La comparación se hace EN PANTALLA con lo recién cargado.
    expect(pantalla).toContain('coincideConHistorial(plan.fecha, elegidas, evaluaciones)')
    // Y la justificación vive en la MISMA tabla, con la cerradura del rol.
    expect(sql).toContain('create table if not exists public.visita_plan')
    expect(sql).toContain('create policy visita_plan_gestion on public.visita_plan')
    expect(sql).toContain(
      "p.rol in ('LIDER', 'GERENTE_S', 'GERENTE_C', 'GERENTE_TH', 'EVALUADOR')"
    )
  })

  it('un día lleva VARIAS sucursales y cada una con SUS evaluadores', () => {
    // La tabla de las sucursales del día, con su clave (fecha, sucursal)
    // — así el mismo día puede llevar dos o tres tiendas—.
    expect(sql).toContain('create table if not exists public.visita_plan_sucursal')
    expect(sql).toContain('primary key (fecha, sucursal_id)')
    // Y los evaluadores son personas de `profiles` (los roles que crean
    // evaluaciones) que pueden ser VARIAS por sucursal: van como DOS
    // ARREGLOS (ids y nombres), no como una referencia única.
    expect(sql).toContain("evaluadores uuid[] not null default '{}'")
    expect(sql).toContain("evaluadores_nombres text[] not null default '{}'")
    expect(datos).toContain("from('profiles')")
    expect(datos).toContain(".in('rol', ['EVALUADOR', 'LIDER'])")
    // La pantalla: la lista de sucursales del día y el selector de «Agregar».
    expect(pantalla).toContain('Sucursales del día')
    expect(pantalla).toContain('aria-label="Sucursal para agregar"')
    // Los evaluadores se marcan como CHIPS (clic = entra, clic = sale):
    // un `<select>` sólo dejaba elegir UNO.
    expect(pantalla).toContain('aria-pressed={activo}')
    expect(pantalla).toContain('alternarEvaluador(e.sucursalId, v.id, v.nombre)')
    // Y el guardado manda los DOS arreglos, en el mismo orden.
    expect(datos).toContain('evaluadores: s.evaluadores.map((v) => v.id)')
    expect(datos).toContain('evaluadores_nombres: s.evaluadores.map((v) => v.nombre)')
    // Y el guardado va en DOS pasos (primero las sucursales, después se
    // quitan las que ya no están) para no dejar el día sin sus tiendas.
    expect(datos).toContain("upsert(dia, { onConflict: 'fecha' })")
    expect(datos).toContain("onConflict: 'fecha,sucursal_id'")
  })

  it('la pantalla muestra el veredicto y sólo pide justificación cuando falla', () => {
    // Los tres estados del día en la grilla.
    expect(pantalla).toContain("'border-emerald-300 bg-emerald-50 hover:bg-emerald-100'")
    expect(pantalla).toContain("'border-amber-300 bg-amber-50 hover:bg-amber-100'")
    expect(pantalla).toContain("'border-red-300 bg-red-50 hover:bg-red-100'")
    // La justificación se pinta SÓLO si no coincide y el día ya llegó…
    expect(pantalla).toContain('{elegidas.length && !coincide && !esFuturo ? (')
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
    // Y CADA sucursal evaluada en su RENGLÓN.
    expect(pantalla).toContain('{evaluadas.map((n, i) => (')
    // El panel dice qué registra el historial SIEMPRE.
    expect(pantalla).toContain('El historial registra:')
    expect(pantalla).toContain('Ese día no hay evaluaciones registradas.')
    // Y al cambiar de mes se limpian.
    expect(pantalla).toContain('setEvaluaciones([])')
  })

  it('lo planificado que AÚN NO LLEGÓ va en amarillo, sin pedir justificación', () => {
    expect(pantalla).toContain("porvenir: 'border-amber-300 bg-amber-50 hover:bg-amber-100'")
    expect(pantalla).toContain("porvenir: 'Por venir'")
    expect(pantalla).toContain('por venir (el día no llegó)')
    expect(pantalla).toContain(
      'El día aún no llegó: se cruza con el historial cuando se haga la evaluación.'
    )
    expect(pantalla).toContain('errorDePlan(armado, coincide || esFuturo)')
    expect(pantalla).toContain('const llegados = delMes.filter((p) => p.fecha <= hoy)')
    expect(pantalla).toContain('>Por venir<')
  })

  it('la agenda del mes llena el costado, sin pisarse ni esconder sucursales', () => {
    expect(pantalla).toContain('const agenda = [...new Set([')
    expect(pantalla).toContain('Agenda de ${MESES[mes.mes]}')
    expect(pantalla).toContain('onClick={() => setDia(fecha)}')
    expect(pantalla).toContain('style={{ background: COLOR_ESTADO[estado] }}')
    expect(pantalla).toContain('w-20 shrink-0 pt-0.5 font-bold tabular-nums text-slate-600')
    expect(pantalla).toContain('...evaluadas.map((n) => ({ texto: n, celeste: true }))')
    expect(pantalla).toContain('block truncate')
  })
})
