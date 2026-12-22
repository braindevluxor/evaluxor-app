import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { PortalCabecera } from '../../components/PortalCabecera'
import { Button, CabeceraOrden, Confirmar, EmptyState, Field, Input, Modal, Select, Spinner } from '../../components/ui'
import { alternarOrden, ordenarPor, type Orden } from '../../lib/orden'
import { avisar } from '../../lib/aviso'
import { estadoEspacio, COLORES_ESTADO, neon, vigente } from '../../lib/acuerdos'
import {
  descargarPlano,
  limpiarPosiciones,
  quitarDelPlano,
  subirPlano,
  urlFirmada,
  type AcuerdoConRelacion,
  type CobroConAcuerdo,
  type Espacio,
  type PlanoSucursal,
  type SucursalAcuerdo,
  type TipoEspacio
} from '../../lib/data/acuerdos'
import { cargarPlanoPdf, type PlanoPdf } from '../../lib/pdfPlano'
import { Eraser, MapPin, Plus, Scan, Upload } from 'lucide-react'

/** Las columnas ordenables de la tabla de espacios. */
type OrdenEspacio = 'codigo' | 'tipo' | 'detalle' | 'categoria' | 'clase' | 'estado' | 'proveedor' | 'ubicacion'

const FORM = {
  tipo_id: '',
  codigo: '',
  detalle: '',
  x: 50,
  y: 50,
  /**
   * Si la posición ya está puesta sobre el plano. Los espacios SIN UBICAR
   * (los que trae la importación o los que se limpiaron) arrancan en false:
   * se guardan con x/y null hasta que se elija dónde quedan.
   */
  ubicado: true,
  forma: 'punto' as 'punto' | 'rectangulo' | 'circulo',
  ancho: 0,
  alto: 0
}

/**
 * Cuánto hay que arrastrar para que se dibuje una figura, en PX DE PANTALLA
 * (lo que hace la mano). No es un % del plano: con el % fijo, al hacer
 * zoom el umbral crecía en pantalla —1 % a 6× son 60 px— y las figuras
 * chicas no se podían dibujar.
 */
const ARRASTRE_MINIMO_PX = 8

/**
 * El DIÁMETRO de un punto, en % del plano (si el espacio no trae tamaño).
 * Antes era un fijo de 22 px —en un plano denso era un plato—; ahora es
 * proporcional al plano, igual que el ancho/alto de los cuadros, y se
 * puede cambiar en el formulario.
 */
const PUNTO_POR_DEFECTO = 2

/**
 * Los espacios se pintan casi opacos pero NO del todo: con el color al
 * 100 % tapaban lo que había debajo (el nombre del estante, el pasillo,
 * la maquinaria del plano). Al resaltar, sí: al 100 % con el neón encima.
 */
const OPACIDAD_ESPACIO = 0.8

/**
 * El anillo de la SELECCIÓN múltiple (Ctrl + clic en el plano). Azul, a
 * propósito: no es ninguno de los tres colores del semáforo ni el color
 * del plano, así se distingue de un espacio resaltado (que va con el
 * brillo de SU estado).
 */
const COLOR_SELECCION = '#1d4ed8'

/**
 * Techo del ALTO del plano, en unidades de viewport: la imagen es grande y
 * sin esto empuja la página entera (aparece scrollbar y el menú queda
 * arriba). El ancho máximo se calcula con la proporción de la foto.
 */
const ALTO_MAX = '78vh'

/** Zoom: el paso de cada toque de rueda o de botón, y sus límites. */
const PASO_ZOOM = 1.25
const ZOOM_MIN = 1
const ZOOM_MAX = 6

/**
 * Cuánto se pinta ALREDEDOR de lo visible, en proporción a la vista (25 %
 * a cada lado): mientras el arrastre no salga de ese margen, el lienzo
 * NUNCA se redibuja — el transform lo mueve solo, que es lo que hace que
 * la imagen vaya pegada al mouse en vez de vibrar.
 */
const MARGEN_DIBUJO = 0.25

/** Mínimo entre dibujos (ms): un redibujo por movimiento atascaría el arrastre. */
const INTERVALO_DIBUJO = 120

/**
 * La porción de la página que se ve en el marco, en px del marco a zoom 1
 * (la misma cuenta que hace el efecto de dibujo: de acá sale el tamaño y
 * el lugar del lienzo mientras no haya nada dibujado todavía).
 */
function vistaDe(visor: { zoom: number; x: number; y: number }, marco: { w: number; h: number }) {
  return {
    x: -visor.x / visor.zoom,
    y: -visor.y / visor.zoom,
    ancho: marco.w / visor.zoom,
    alto: marco.h / visor.zoom
  }
}

/**
 * El visor, acotado: al ampliar, la imagen no se puede sacar del marco
 * (siempre tiene que tapar el contenedor entero), y al volver al 100 %
 * queda exactamente en el origen.
 */
function acotarVisor(
  v: { zoom: number; x: number; y: number },
  ancho: number,
  alto: number
): { zoom: number; x: number; y: number } {
  return {
    zoom: v.zoom,
    x: Math.min(0, Math.max(ancho * (1 - v.zoom), v.x)),
    y: Math.min(0, Math.max(alto * (1 - v.zoom), v.y))
  }
}

/**
 * EL PLANO DE PISO DE VENTA
 * -------------------------
 * La imagen de la sucursal con sus espacios encima, posicionados en
 * porcentaje del ancho y del alto — así la imagen cambia de tamaño sin
 * reubicar nada—.
 *
 * EL COLOR ES EL ESTADO (un semáforo): ROJO si el espacio está DISPONIBLE,
 * VERDE si está OCUPADO y al día con sus cobros, AMARILLO si está OCUPADO
 * pero con cobros vencidos sin pagar. Lo decide `estadoEspacio()` contra el
 * día de hoy y lo cobrado, así que el plano se actualiza solo: no hay nada
 * que sincronizar.
 *
 * Quien gestiona (Coordinador) sube el plano, agrega espacios con un clic
 * sobre la imagen y los mueve; el Líder y el Auditor sólo lo miran.
 */
export function PlanoAcuerdos({
  sucursales,
  sucursalId,
  onSucursal,
  planos,
  espacios,
  tipos,
  acuerdos,
  cobros,
  puedeGestionar,
  onRecargar,
  onRecargarEspacios,
  onExtraer,
  tipoDe,
  onBorrarEspacio,
  onGuardarEspacio
}: {
  sucursales: SucursalAcuerdo[]
  sucursalId: string
  onSucursal: (id: string) => void
  planos: PlanoSucursal[]
  espacios: Espacio[]
  tipos: TipoEspacio[]
  acuerdos: AcuerdoConRelacion[]
  /** Lo ya cobrado: de acá sale si un ocupado está al día (verde) o con deuda (amarillo). */
  cobros: CobroConAcuerdo[]
  puedeGestionar: boolean
  /** Recarga TODO el módulo (la se sube una imagen nueva). */
  onRecargar: () => void
  onRecargarEspacios: () => Promise<void>
  /** Abre la pantalla de extracción de los cuadros del plano PDF. */
  onExtraer: () => void
  tipoDe: (id: string) => string
  onBorrarEspacio: (e: Espacio) => void
  onGuardarEspacio: (entrada: {
    id?: string
    sucursal_id: string
    tipo_id: string
    codigo: string
    detalle?: string
    /** `null` = se guarda sin ubicar (el plano no lo pinta). */
    x: number | null
    y: number | null
    forma?: 'punto' | 'rectangulo' | 'circulo'
    ancho?: number
    alto?: number
  }) => Promise<void>
}) {
  const plano = planos.find((p) => p.sucursal_id === sucursalId) ?? null
  const [url, setUrl] = useState<string | null>(null)
  const [cargandoUrl, setCargandoUrl] = useState(false)

  /** La URL firmada del plano (bucket privado): se pide cuando cambia. */
  useEffect(() => {
    if (!plano) {
      setUrl(null)
      return
    }
    let vivo = true
    setCargandoUrl(true)
    urlFirmada(plano.imagen)
      .then((u) => {
        if (vivo) setUrl(u)
      })
      .catch((e) => avisar(e instanceof Error ? e.message : 'No se pudo abrir el plano.', 'error'))
      .finally(() => {
        if (vivo) setCargandoUrl(false)
      })
    return () => {
      vivo = false
    }
  }, [plano])

  const [form, setForm] = useState<typeof FORM | null>(null)
  const [editandoId, setEditandoId] = useState<string | null>(null)
  /** Tamaño REAL de la imagen: de acá sale el ancho máximo del contenedor. */
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null)
  /** El plano cuando es PDF: la página abierta, lista para dibujarse. */
  const [planoPdf, setPlanoPdf] = useState<PlanoPdf | null>(null)
  const [pdfError, setPdfError] = useState<string | null>(null)
  /** El marco en px: cambia con la ventana y con el aspecto de la página. */
  const [marco, setMarco] = useState({ w: 0, h: 0 })
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  /**
   * La porción de la página que el lienzo YA TIENE dibujada (con su
   * escala). Mientras la vista siga adentro de eso y con la misma
   * nitidez NO se redibuja: el transform se encarga de moverla — ése es
   * el truco del arrastre suave.
   */
  const [dibujada, setDibujada] = useState<{
    x: number
    y: number
    ancho: number
    alto: number
    escala: number
    /** El ancho del marco con el que se dibujó: si cambia, hay que redibujar. */
    marcoAncho: number
  } | null>(null)
  /** Si ya hay un dibujo en el aire (pdf.js no admite dos a la vez). */
  const dibujandoRef = useRef(false)
  /** Cuándo arrancó el último dibujo: para no repintar a cada movimiento. */
  const ultimoDibujoRef = useRef(0)

  /** ¿El plano de esta sucursal es un PDF? Entonces se dibuja con pdf.js. */
  const esPdf = (plano?.imagen ?? '').toLowerCase().split('?')[0].endsWith('.pdf')

  /**
   * Abre el PDF (si lo es) y deja SU PÁGINA lista para dibujar. El archivo
   * se guarda tal cual en el bucket —no se convierte a imagen—: así el zoom
   * re-renderiza desde el vector y la nitidez no cae nunca.
   */
  useEffect(() => {
    if (!esPdf || !plano) {
      setPlanoPdf(null)
      setPdfError(null)
      setDibujada(null)
      return
    }
    let vivo = true
    let abierto: PlanoPdf | null = null
    setPlanoPdf(null)
    setPdfError(null)
    setDibujada(null)
    setDim(null)
    descargarPlano(plano.imagen)
      .then((blob) => cargarPlanoPdf(blob))
      .then((p) => {
        if (!vivo) {
          p.destruir()
          return
        }
        abierto = p
        setPlanoPdf(p)
        setDim({ w: p.ancho, h: p.alto })
      })
      .catch((e) => {
        if (vivo) setPdfError(e instanceof Error ? e.message : 'No se pudo abrir el plano en PDF.')
      })
    return () => {
      vivo = false
      abierto?.destruir()
      setPlanoPdf(null)
    }
  }, [esPdf, plano])

  /** El VISOR: cuánto está ampliado el plano y dónde está corrido (paneo). */
  const [visor, setVisor] = useState({ zoom: 1, x: 0, y: 0 })
  /** El arrastre de paneo en curso (cuando hay zoom y no se está dibujando). */
  const [paneo, setPaneo] = useState<{ px: number; py: number; vx: number; vy: number } | null>(null)
  /**
   * El espacio RESALTADO (id): se pinta desde la leyenda y desde el plano,
   * así el código —que en la imagen a veces ni se lee— se encuentra igual.
   */
  const [resaltado, setResaltado] = useState<string | null>(null)
  const contRef = useRef<HTMLDivElement | null>(null)
  /** El modal está oculto esperando que el usuario elija sobre el plano. */
  const [eligiendo, setEligiendo] = useState(false)
  /** El trazo arrastrado (cuadro/círculo), en % del plano, mientras se dibuja. */
  const [trazo, setTrazo] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null)
  const [guardando, setGuardando] = useState(false)
  /** Subiendo o convirtiendo el plano: el botón lo dice mientras tanto. */
  const [subiendo, setSubiendo] = useState(false)
  /** Pidiendo confirmación para quitar TODOS los puntos del plano. */
  const [limpiando, setLimpiando] = useState(false)
  /** Los espacios elegidos con Ctrl + clic, para sacarlos del plano de una. */
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set())
  /** Pidiendo confirmación para quitar los ESPACIOS SELECCIONADOS. */
  const [quitandoSeleccion, setQuitandoSeleccion] = useState(false)
  /** El listado de la derecha: a las filas se las lleva a la vista. */
  const listaRef = useRef<HTMLDivElement | null>(null)
  /** La columna por la que está ordenada la tabla de espacios. */
  const [ordenEspacios, setOrdenEspacios] = useState<Orden<OrdenEspacio>>({
    campo: 'codigo',
    dir: 'asc'
  })
  /**
   * El espacio que se está editando. Los datos que trae EL ARCHIVO
   * (categoría y clase) se muestran sólo para leer: los pone la
   * importación y no se editan a mano desde acá.
   */
  const editando = editandoId ? (espacios.find((e) => e.id === editandoId) ?? null) : null

  /** El acuerdo VIGENTE de un espacio (el que le da el color). */
  const acuerdoDe = (espacioId: string) =>
    acuerdos.find((a) => a.espacio_id === espacioId && vigente(a)) ?? null

  /** Las fechas cobradas de CADA acuerdo: con eso se decide el color del semáforo. */
  const cobradasPorAcuerdo = useMemo(() => {
    const mapa = new Map<string, Set<string>>()
    for (const c of cobros) {
      const set = mapa.get(c.acuerdo_id) ?? new Set<string>()
      set.add(c.fecha)
      mapa.set(c.acuerdo_id, set)
    }
    return mapa
  }, [cobros])

  const abrirNuevo = (pos?: { x: number; y: number }) => {
    setEditandoId(null)
    // Arranca con el tamaño del PUNTO (es lo que se elige primero): si se
    // cambia a cuadro o círculo, el campo ya muestra un valor real.
    setForm({
      ...FORM,
      tipo_id: tipos[0]?.id ?? '',
      x: pos?.x ?? 50,
      y: pos?.y ?? 50,
      ancho: PUNTO_POR_DEFECTO,
      alto: PUNTO_POR_DEFECTO
    })
  }

  const abrirEdit = (e: Espacio) => {
    setEditandoId(e.id)
    // Un punto sin tamaño (los de la importación y los viejos) se abre con
    // el tamaño por defecto: así el campo muestra lo que se va a guardar.
    const punto = e.forma === 'punto' || !e.ancho || !e.alto
    setForm({
      tipo_id: e.tipo_id,
      codigo: e.codigo,
      detalle: e.detalle,
      // Sin posición (los que se limpiaron o vinieron de la importación):
      // el formulario muestra las coordenadas de referencia pero se GUARDA
      // como sin ubicar hasta que se elija un punto en el plano.
      x: e.x != null ? Math.round(e.x * 100) / 100 : 50,
      y: e.y != null ? Math.round(e.y * 100) / 100 : 50,
      ubicado: e.x != null && e.y != null,
      forma: e.forma ?? 'punto',
      ancho: e.ancho || (punto ? PUNTO_POR_DEFECTO : 0),
      alto: e.alto || (punto ? PUNTO_POR_DEFECTO : 0)
    })
  }

  /** Cambia la forma mientras se elige sobre el plano (barra flotante). */
  const cambiarForma = (forma: 'punto' | 'rectangulo' | 'circulo') => {
    setForm((f) =>
      f ? { ...f, forma, ancho: forma === 'punto' ? 0 : f.ancho || 10, alto: forma === 'punto' ? 0 : f.alto || 10 } : f
    )
  }

  /**
   * El punto (en % del plano) de un evento, siempre dentro de la imagen.
   *
   * DOS DECIMALES (0,01 %): con el de antes (0,1 %) cada salto a 6× de
   * zoom eran 6 px de pantalla y el cuadro no quedaba donde se quería.
   */
  const puntoEn = (ev: { clientX: number; clientY: number }, caja: DOMRect) => ({
    x: Math.min(100, Math.max(0, Math.round(((ev.clientX - caja.left) / caja.width) * 10000) / 100)),
    y: Math.min(100, Math.max(0, Math.round(((ev.clientY - caja.top) / caja.height) * 10000) / 100))
  })

  /**
   * Baja el puntero: empieza el TRAZO (si se está eligiendo) o el PANEO
   * (si hay zoom). Se usa POINTER (no mouse) y se captura el puntero, así
   * el arrastre sigue aunque el mouse salga de la imagen o se suelte
   * encima de un espacio.
   */
  const abajoEnPlano = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!plano) return
    if (eligiendo) {
      if (!puedeGestionar || !form) return
      ev.preventDefault()
      const p = puntoEn(ev, ev.currentTarget.getBoundingClientRect())
      try {
        ev.currentTarget.setPointerCapture(ev.pointerId)
      } catch {
        /* sin captura: el trazo igual funciona mientras el puntero esté encima */
      }
      setTrazo({ x1: p.x, y1: p.y, x2: p.x, y2: p.y })
      return
    }
    // Con zoom, el arrastre mueve el plano (si no, sólo hay zoom y no se
    // puede ver el resto de la imagen).
    if (visor.zoom <= 1) return
    ev.preventDefault()
    try {
      ev.currentTarget.setPointerCapture(ev.pointerId)
    } catch {
      /* sin captura: el paneo igual funciona mientras esté encima */
    }
    setPaneo({ px: ev.clientX, py: ev.clientY, vx: visor.x, vy: visor.y })
  }

  const moverEnPlano = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (trazo) {
      const p = puntoEn(ev, ev.currentTarget.getBoundingClientRect())
      setTrazo((t) => (t ? { ...t, x2: p.x, y2: p.y } : t))
      return
    }
    if (!paneo) return
    const caja = contRef.current?.getBoundingClientRect()
    if (!caja) return
    setVisor((v) =>
      acotarVisor(
        { ...v, x: paneo.vx + (ev.clientX - paneo.px), y: paneo.vy + (ev.clientY - paneo.py) },
        caja.width,
        caja.height
      )
    )
  }

  /**
   * Suelta: un CLIC ubica el punto; un ARRASTRE dibuja la forma elegida.
   * Y si la forma era punto pero se arrastró, se convierte en cuadro sola —
   * así «arrastré y no pasó nada» no puede pasar.
   */
  const arribaEnPlano = (ev: ReactPointerEvent<HTMLDivElement>) => {
    setPaneo(null)
    if (!trazo || !form) return
    const caja = ev.currentTarget.getBoundingClientRect()
    const p = puntoEn(ev, caja)
    const presion = trazo
    setTrazo(null)

    const ancho = Math.round(Math.abs(p.x - presion.x1) * 100) / 100
    const alto = Math.round(Math.abs(p.y - presion.y1) * 100) / 100
    // Cuánto hay que arrastrar para que SEA una figura: 8 px de PANTALLA
    // (lo que hace la mano), no un % del plano — a 6× de zoom un % fijo
    // eran 60 px y las figuras chicas no se podían dibujar.
    const umbral = (ARRASTRE_MINIMO_PX / caja.width) * 100
    const arrastre = ancho >= umbral || alto >= umbral

    if (!arrastre) {
      // Clic: el punto queda donde se tocó; el cuadro/círculo arranca con
      // el tamaño que traiga el formulario.
      setForm((f) => {
        if (!f) return f
        return f.forma === 'punto'
          ? {
              ...f,
              x: presion.x1,
              y: presion.y1,
              ancho: f.ancho || PUNTO_POR_DEFECTO,
              alto: f.alto || PUNTO_POR_DEFECTO,
              ubicado: true
            }
          : { ...f, x: presion.x1, y: presion.y1, ancho: f.ancho || 10, alto: f.alto || 10, ubicado: true }
      })
      setEligiendo(false)
      return
    }

    // Arrastre: centro + tamaño, con el mismo piso del umbral para que se vea.
    setForm((f) => {
      if (!f) return f
      const forma = f.forma === 'punto' ? 'rectangulo' : f.forma
      const x = Math.round(((Math.min(presion.x1, p.x) + Math.max(presion.x1, p.x)) / 2) * 100) / 100
      const y = Math.round(((Math.min(presion.y1, p.y) + Math.max(presion.y1, p.y)) / 2) * 100) / 100
      return {
        ...f,
        forma,
        x,
        y,
        ancho: Math.max(ancho, umbral),
        alto: Math.max(alto, umbral),
        ubicado: true
      }
    })
    setEligiendo(false)
  }

  /** Esc cancela la elección sobre el plano y vuelve el modal. */
  useEffect(() => {
    if (!eligiendo) return
    const cancelar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEligiendo(false)
        setTrazo(null)
      }
    }
    window.addEventListener('keydown', cancelar)
    return () => window.removeEventListener('keydown', cancelar)
  }, [eligiendo])

  /**
   * PASAR EL MOUSE POR UN PUNTO DEL PLANO → el listado de la derecha se
   * desplaza solo hasta SU fila. `block: 'nearest'` es el truco: si la fila
   * ya se ve no se mueve nada, así el hover que viene del propio listado
   * (con 40 espacios cabe uno o dos en pantalla) no lo sacude.
   */
  useEffect(() => {
    if (!resaltado) return
    const fila = listaRef.current?.querySelector(`[data-espacio="${resaltado}"]`)
    fila?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [resaltado])

  /**
   * El marco cambia con la ventana (y con el aspecto de la página, que es
   * lo que le da altura al contenedor del PDF): el tamaño se mide para
   * poder dibujar la porción visible.
   */
  useEffect(() => {
    const el = contRef.current
    if (!el) return
    const medir = () => setMarco({ w: el.clientWidth, h: el.clientHeight })
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [plano, planoPdf])

  /**
   * DIBUJA la porción visible del PDF, con MARGEN alrededor (25 % de la
   * vista por lado): mientras el arrastre no salga de ese margen el
   * lienzo NO se redibuja — el transform lo mueve solo y la imagen va
   * pegada al mouse. Se repinta cuando se sale del margen o cuando cambia
   * la ampliación y hace falta más resolución, con un mínimo de
   * `INTERVALO_DIBUJO` ms entre dibujos para no atascar el arrastre.
   *
   * El lienzo se reposiciona cuando el dibujo TERMINA: la posición y el
   * contenido cambian juntos, así nunca se ve una porción vieja en el
   * lugar de la nueva.
   */
  useEffect(() => {
    if (!planoPdf || !canvasRef.current || !marco.w || !marco.h) return
    const dpr = window.devicePixelRatio || 1
    const vista = vistaDe(visor, marco)
    const margen = { x: vista.ancho * MARGEN_DIBUJO, y: vista.alto * MARGEN_DIBUJO }
    const escalaNecesaria = visor.zoom * dpr
    const yaCubre =
      dibujada &&
      dibujada.x <= vista.x + margen.x &&
      dibujada.y <= vista.y + margen.y &&
      dibujada.x + dibujada.ancho >= vista.x + vista.ancho - margen.x &&
      dibujada.y + dibujada.alto >= vista.y + vista.alto - margen.y &&
      // …y con la resolución del zoom actual: lo dibujado a 1× no sirve
      // para mirarlo a 6× (se vería ampliado)…
      dibujada.escala >= escalaNecesaria &&
      // …y con el MISMO ancho de marco con el que se dibujó: si el marco
      // cambió (la ventana o la columna se redimensionaron), la escala
      // vieja queda desalineada de la imagen y las figuras caen fuera de
      // donde corresponden hasta que se vuelva a dibujar.
      dibujada.marcoAncho === marco.w
    if (yaCubre || dibujandoRef.current) return

    const objetivo = {
      x: vista.x - margen.x,
      y: vista.y - margen.y,
      ancho: vista.ancho + margen.x * 2,
      alto: vista.alto + margen.y * 2,
      escala: escalaNecesaria,
      marcoAncho: marco.w
    }
    const espera = Math.max(0, INTERVALO_DIBUJO - (Date.now() - ultimoDibujoRef.current))
    const reloj = window.setTimeout(() => {
      const canvas = canvasRef.current
      if (!canvas) return
      ultimoDibujoRef.current = Date.now()
      dibujandoRef.current = true
      void planoPdf
        .dibujar(canvas, {
          marcoAncho: marco.w,
          x: objetivo.x,
          y: objetivo.y,
          ancho: objetivo.ancho,
          alto: objetivo.alto,
          zoom: visor.zoom,
          dpr
        })
        .then(() => setDibujada(objetivo))
        .catch(() => {})
        .finally(() => {
          dibujandoRef.current = false
        })
    }, espera)
    return () => window.clearTimeout(reloj)
  }, [planoPdf, visor, marco, dibujada])

  /**
   * ZOOM CON LA RUEDA: se amplía alrededor del punto donde está el mouse
   * (si se ampliara desde la esquina, el plano se «escaparía» del marco).
   * Va como listener NATIVO y no pasivo: el `onWheel` de React no deja
   * hacer `preventDefault`, y sin eso la rueda además mueve la página.
   */
  useEffect(() => {
    const el = contRef.current
    if (!el) return
    const alRodar = (e: WheelEvent) => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? PASO_ZOOM : 1 / PASO_ZOOM
      const caja = el.getBoundingClientRect()
      const mx = e.clientX - caja.left
      const my = e.clientY - caja.top
      setVisor((v) => {
        const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom * factor))
        if (zoom === v.zoom) return v
        // El punto del plano bajo el mouse se queda clavado ahí.
        const px = (mx - v.x) / v.zoom
        const py = (my - v.y) / v.zoom
        return acotarVisor({ zoom, x: mx - px * zoom, y: my - py * zoom }, caja.width, caja.height)
      })
    }
    el.addEventListener('wheel', alRodar, { passive: false })
    return () => el.removeEventListener('wheel', alRodar)
  }, [])

  /** Zoom con los botones: alrededor del centro del marco. */
  const cambiarZoom = (factor: number) => {
    const el = contRef.current
    if (!el) return
    const caja = el.getBoundingClientRect()
    const mx = caja.width / 2
    const my = caja.height / 2
    setVisor((v) => {
      const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom * factor))
      if (zoom === v.zoom) return v
      const px = (mx - v.x) / v.zoom
      const py = (my - v.y) / v.zoom
      return acotarVisor({ zoom, x: mx - px * zoom, y: my - py * zoom }, caja.width, caja.height)
    })
  }

  const guardar = async () => {
    if (!form || !sucursalId) return
    setGuardando(true)
    try {
      await onGuardarEspacio({
        id: editandoId ?? undefined,
        sucursal_id: sucursalId,
        tipo_id: form.tipo_id,
        codigo: form.codigo,
        detalle: form.detalle,
        // Sin posición elegida se guarda SIN UBICAR (null): el plano no lo
        // pinta hasta que se le asigne un punto.
        x: form.ubicado ? form.x : null,
        y: form.ubicado ? form.y : null,
        forma: form.forma,
        // El punto guarda su DIÁMETRO en el mismo campo del ancho (en %):
        // el alto se espeja para que si después se cambia a cuadro ya
        // tenga los dos valores.
        ancho: form.forma === 'punto' ? form.ancho || PUNTO_POR_DEFECTO : form.ancho,
        alto: form.forma === 'punto' ? form.ancho || PUNTO_POR_DEFECTO : form.alto
      })
      setForm(null)
      setEditandoId(null)
      await onRecargarEspacios()
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar el espacio.', 'error')
    } finally {
      setGuardando(false)
    }
  }

  const subir = async (file?: File | null) => {
    if (!file || !sucursalId) return
    setSubiendo(true)
    try {
      // El plano sube TAL CUAL: si es un PDF se queda como PDF en el bucket
      // y la vista lo dibuja desde su vector (nitidez en cualquier zoom).
      await subirPlano(sucursalId, file)
      avisar('Plano actualizado.')
      onRecargar()
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo subir el plano.', 'error')
    } finally {
      setSubiendo(false)
    }
  }

  /**
   * QUITA TODOS LOS PUNTOS del plano de esta sucursal: no se borra ningún
   * espacio (ni sus datos ni sus acuerdos), sólo su posición — quedan
   * «sin ubicar» para volver a acomodarlos uno por uno.
   */
  const limpiar = async () => {
    try {
      const n = await limpiarPosiciones(sucursalId)
      avisar(n ? `${n} espacios quedaron sin ubicar.` : 'No había puntos para quitar.')
      await onRecargarEspacios()
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudieron quitar los puntos.', 'error')
    }
  }

  // Cambió de sucursal: lo seleccionado era de la de antes (los ids no
  // existen acá y la barra se quedaría contando fantasmas).
  useEffect(() => {
    setSeleccion((s) => (s.size ? new Set() : s))
  }, [sucursalId])

  /**
   * LA SELECCIÓN MÚLTIPLE: Ctrl + clic sobre un espacio del plano lo suma
   * o lo saca de la selección (el clic SOLO sigue abriendo el formulario).
   * Sirve para elegir varios de una y sacarlos del plano juntos.
   */
  const alternarSeleccion = (id: string) =>
    setSeleccion((s) => {
      const nueva = new Set(s)
      if (nueva.has(id)) nueva.delete(id)
      else nueva.add(id)
      return nueva
    })

  /**
   * El BRILLO de un espacio: el neón de SU estado cuando está resaltado
   * (mouse encima) y el anillo azul cuando está elegido con Ctrl + clic.
   * Pueden estar las dos a la vez, y por eso van apiladas.
   */
  const sombraDe = (id: string, color: string): string | undefined => {
    const capas = [
      resaltado === id ? neon(color) : null,
      seleccion.has(id) ? `${COLOR_SELECCION} 0 0 0 2px` : null
    ].filter((c): c is string => c != null)
    return capas.length ? capas.join(', ') : undefined
  }

  /** Saca del plano TODOS los seleccionados: «Limpiar puntos», pero de los elegidos. */
  const quitarSeleccionados = async () => {
    const ids = [...seleccion]
    if (!ids.length) return
    setQuitandoSeleccion(false)
    try {
      const n = await quitarDelPlano(ids)
      avisar(
        n
          ? `${n} ${n === 1 ? 'espacio quedó' : 'espacios quedaron'} sin ubicar: siguen en la lista.`
          : 'Los seleccionados ya estaban sin ubicar.'
      )
      setSeleccion(new Set())
      await onRecargarEspacios()
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudieron quitar los espacios.', 'error')
    }
  }

  /** Los que SÍ traen posición: sólo éstos se pintan sobre la imagen. */
  const enElPlano = espacios.filter((e) => e.x != null && e.y != null)
  /** Los que faltan acomodar (el listado los marca y el plano no los pinta). */
  const sinUbicar = espacios.length - enElPlano.length
  /**
   * El TOTAL de espacios de CADA COLOR de esta sucursal, para los tags de
   * la leyenda. Cuentan TODOS —los ubicados y los que todavía no—: el
   * estado (disponible / ocupado / pendiente) lo da el acuerdo, no la
   * posición.
   */
  const totales = { disponible: 0, ocupado: 0, pendiente: 0 }
  for (const esp of espacios) {
    const acuerdo = acuerdoDe(esp.id)
    const estado = estadoEspacio(acuerdo, cobradasPorAcuerdo.get(acuerdo?.id ?? '') ?? new Set())
    totales[estado]++
  }

  /** El valor de cada columna, para ordenar la tabla de espacios. */
  const valorDe = (e: Espacio, campo: OrdenEspacio): string | number => {
    switch (campo) {
      case 'codigo':
        return e.codigo
      case 'tipo':
        return tipoDe(e.tipo_id)
      case 'detalle':
        return e.detalle
      case 'categoria':
        return e.categoria ?? ''
      case 'clase':
        return e.clase ?? ''
      case 'proveedor':
        return acuerdoDe(e.id)?.proveedor?.nombre ?? ''
      case 'estado': {
        const acuerdo = acuerdoDe(e.id)
        return estadoEspacio(acuerdo, cobradasPorAcuerdo.get(acuerdo?.id ?? '') ?? new Set())
      }
      case 'ubicacion':
        return e.x == null ? 'Sin ubicar' : 'Ubicado'
    }
    return ''
  }
  /** La tabla, en el orden elegido tocando los encabezados. */
  const espaciosOrdenados = ordenarPor(espacios, (e) => valorDe(e, ordenEspacios.campo), ordenEspacios.dir)
  /**
   * Dónde está (o estará) el dibujo del PDF. Mientras no haya nada
   * dibujado el lienzo ocupa LA VISTA ACTUAL y el spinner lo tapa: el
   * lienzo tiene que estar en el DOM desde que el PDF abre, porque sin
   * él no hay dónde dibujar el primer cuadro (esperar a `dibujada`
   * cerraría el ciclo y el spinner se quedaría eterno).
   */
  const vista = planoPdf && marco.w && marco.h ? vistaDe(visor, marco) : null
  const lienzoPdf = dibujada ?? vista

  return (
    <section className="space-y-4">
      {/* Los controles del plano viven en la BARRA SUPERIOR de la consola
          (PortalCabecera), junto a los de las otras vistas. */}
      <PortalCabecera>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={sucursalId}
            onChange={(e) => onSucursal(e.target.value)}
            aria-label="Sucursal del plano"
            className="h-10 w-auto min-w-[9.5rem] max-w-[11rem]"
          >
            {sucursales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </Select>

          <span className="hidden rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 sm:inline-block">
            {espacios.length} {espacios.length === 1 ? 'espacio' : 'espacios'}
          </span>

          {puedeGestionar ? (
            <>
              <label
                className={`inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                  subiendo
                    ? 'border-primary-200 bg-primary-50 text-primary-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Upload className="h-4 w-4" />
                {subiendo ? 'Procesando…' : plano ? 'Cambiar plano' : 'Subir plano'}
                <input
                  type="file"
                  accept="image/*,.pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    void subir(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </label>
              <Button onClick={() => abrirNuevo()} disabled={!plano && !tipos.length} className="h-10">
                <Plus className="h-4 w-4" /> Espacio
              </Button>
              <Button
                variant="secondary"
                onClick={() => setLimpiando(true)}
                disabled={!espacios.length}
                className="h-10"
                title="Quitar todos los puntos de este plano: los espacios quedan guardados pero sin ubicar"
              >
                <Eraser className="h-4 w-4" /> Limpiar puntos
              </Button>
              {/* Sólo con plano en PDF: el escaneo no tiene trazos que leer. */}
              {esPdf && plano ? (
                <Button
                  variant="secondary"
                  onClick={() => onExtraer()}
                  className="h-10"
                  title="Leer los cuadros del plano PDF y pasarlos a espacios de la sucursal"
                >
                  <Scan className="h-4 w-4" /> Extraer espacios
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </PortalCabecera>

      {!plano ? (
        <EmptyState
          title="Sin plano para esta sucursal"
          subtitle={
            puedeGestionar
              ? 'Subí la imagen del piso de venta —o el plano en PDF, que se guarda como PDF y se dibuja nítido a cualquier zoom— para empezar a ubicar los espacios (cabezales, góndolas, checkout…).'
              : 'El Coordinador de Acuerdos todavía no cargó el plano de esta sucursal.'
          }
        />
      ) : (
        <div className="space-y-2">
          {eligiendo && form ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-primary-50 px-4 py-2">
              <p className="text-sm font-semibold text-primary-900">
                {form.forma === 'punto'
                  ? 'Hacé clic en el plano donde queda el punto.'
                  : `Arrastrá sobre el plano para dibujar ${form.forma === 'circulo' ? 'el círculo' : 'el cuadro'}.`}{' '}
                <span className="font-normal">(Esc para cancelar)</span>
              </p>
              {/* La forma se cambia acá mismo, sin volver al modal. */}
              <div className="ml-auto flex gap-1 rounded-lg bg-white p-1 shadow-sm">
                {(
                  [
                    ['punto', 'Punto'],
                    ['rectangulo', 'Cuadro'],
                    ['circulo', 'Círculo']
                  ] as const
                ).map(([valor, etiqueta]) => (
                  <button
                    key={valor}
                    type="button"
                    aria-pressed={form.forma === valor}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => cambiarForma(valor)}
                    className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                      form.forma === valor ? 'bg-primary text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {etiqueta}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* LA SELECCIÓN MÚLTIPLE: Ctrl + clic en el plano suma o saca
              espacios; ésta es la barra donde se decide qué hacer con los
              elegidos (no se borra NADA: sólo se les quita la posición). */}
          {seleccion.size > 0 && puedeGestionar ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-blue-50 px-4 py-2">
              <p className="text-sm font-semibold text-blue-900">
                {seleccion.size} {seleccion.size === 1 ? 'espacio seleccionado' : 'espacios seleccionados'}
                <span className="font-normal"> (Ctrl + clic en el plano para agregar o sacar)</span>
              </p>
              <div className="ml-auto flex gap-2">
                <Button variant="ghost" onClick={() => setSeleccion(new Set())}>
                  Cancelar
                </Button>
                <Button variant="danger" onClick={() => setQuitandoSeleccion(true)}>
                  Quitar del plano
                </Button>
              </div>
            </div>
          ) : null}

          {/* PLANO a la izquierda + LEYENDA a la derecha: el código del
              espacio en la imagen a veces ni se lee, así que la lista lo
              muestra entero y el resaltado va EN LOS DOS SENTIDOS. */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1">
          <div
            ref={contRef}
            className={`relative mx-auto block w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${
              eligiendo ? 'ring-2 ring-primary' : ''
            }`}
            // El plano NO puede empujar la página: su alto se techoa en
            // `ALTO_MAX` y el ancho máximo sale de la PROPORCIÓN de la
            // imagen (si no, el contenedor no calzaría con la foto y los
            // espacios dibujados se desalinearían). `min(100%, …)` evita
            // también el desborde horizontal en pantallas angostas.
            style={dim ? { maxWidth: `min(100%, calc(${ALTO_MAX} * ${dim.w / dim.h}))` } : undefined}
          >
            {/* El VISOR: la imagen y sus espacios, ampliables con la rueda
                y desplazables con el arrastre. El `transform` NO altera el
                layout, así que la página no crece ni genera scroll. */}
            <div
              className="relative"
              style={{
                transform: `translate(${visor.x}px, ${visor.y}px) scale(${visor.zoom})`,
                transformOrigin: 'top left',
                touchAction: eligiendo || visor.zoom > 1 ? 'none' : undefined,
                cursor: eligiendo ? 'crosshair' : visor.zoom > 1 ? (paneo ? 'grabbing' : 'grab') : undefined,
                // El PDF no trae una <img> que le dé alto: la PÁGINA da la
                // proporción y con eso el contenedor tiene su altura (los
                // espacios se posicionan en % sobre ése).
                ...(esPdf && planoPdf ? { aspectRatio: `${planoPdf.ancho} / ${planoPdf.alto}` } : {})
              }}
              onPointerDown={abajoEnPlano}
              onPointerMove={moverEnPlano}
              onPointerUp={arribaEnPlano}
              role="presentation"
            >
            {/* EL PLANO: una imagen se pinta con <img>; un PDF se dibuja
                en un lienzo con SÓLO la porción visible, re-renderizada
                desde su vector en cada zoom — así la nitidez no cae. */}
            {esPdf ? (
              pdfError ? (
                <div className="flex h-64 items-center justify-center px-4 text-center text-xs font-semibold text-red-600">
                  {pdfError}
                </div>
              ) : planoPdf && lienzoPdf ? (
                <>
                  <canvas
                    ref={canvasRef}
                    aria-label="Plano de piso de venta"
                    className="absolute block select-none"
                    style={{
                      left: lienzoPdf.x,
                      top: lienzoPdf.y,
                      width: lienzoPdf.ancho,
                      height: lienzoPdf.alto
                    }}
                  />
                  {/* El primer dibujo tarda un toque: mientras no llegue
                      el lienzo está en blanco y el spinner lo cubre. */}
                  {!dibujada ? (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Spinner />
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="flex h-64 items-center justify-center">
                  <Spinner />
                </div>
              )
            ) : cargandoUrl || !url ? (
              <div className="flex h-64 items-center justify-center">
                <Spinner />
              </div>
            ) : (
              <img
                src={url}
                alt="Plano de piso de venta"
                draggable={false}
                onLoad={(e) => setDim({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                className="block h-auto w-full select-none"
              />
            )}

            {/* El trazo en curso: un contorno punteado sobre la imagen. */}
            {trazo ? (
              <div
                className="pointer-events-none absolute border-dashed border-primary bg-primary-100/40"
                style={{
                  left: `${Math.min(trazo.x1, trazo.x2)}%`,
                  top: `${Math.min(trazo.y1, trazo.y2)}%`,
                  width: `${Math.abs(trazo.x2 - trazo.x1)}%`,
                  height: `${Math.abs(trazo.y2 - trazo.y1)}%`,
                  // El borde NO se agranda con el zoom: 2 px de SIEMPRE.
                  // Con el `border-2` de la clase, a 6× serían 12 px y la
                  // línea tapaba lo que se estaba dibujando.
                  borderWidth: 2 / visor.zoom,
                  // Esquina viva en el cuadro: el mismo dibujo que después
                  // queda guardado (sólo el círculo es redondo).
                  borderRadius: form?.forma === 'circulo' ? '50%' : 0
                }}
                aria-hidden
              />
            ) : null}

            {/* EL SEMÁFORO: ROJO disponible, VERDE ocupado y al día,
                AMARILLO ocupado con cobros vencidos sin pagar. */}
            {url
              ? enElPlano.map((esp) => {
                  const acuerdo = acuerdoDe(esp.id)
                  const estado = estadoEspacio(acuerdo, cobradasPorAcuerdo.get(acuerdo?.id ?? '') ?? new Set())
                  const color = COLORES_ESTADO[estado]
                  const titulo = `${esp.codigo} · ${tipoDe(esp.tipo_id)}${
                    esp.detalle ? ` — ${esp.detalle}` : ''
                  }${agreementLabel(acuerdo) ? ` · ${agreementLabel(acuerdo)}` : ' · Disponible'}${
                    estado === 'pendiente' ? ' · CON COBROS PENDIENTES' : ''
                  }`
                  const forma = esp.forma ?? 'punto'
                  const esPunto = forma === 'punto' || !esp.ancho || !esp.alto
                  const activo = resaltado === esp.id
                  return (
                    <button
                      key={esp.id}
                      type="button"
                      title={titulo}
                      aria-label={titulo}
                      onPointerDown={(ev) => ev.stopPropagation()}
                      onMouseEnter={() => setResaltado(esp.id)}
                      onMouseLeave={() => setResaltado((r) => (r === esp.id ? null : r))}
                      onFocus={() => setResaltado(esp.id)}
                      onBlur={() => setResaltado((r) => (r === esp.id ? null : r))}
                      onClick={(ev) => {
                        ev.stopPropagation()
                        if (!puedeGestionar || eligiendo) return
                        // Ctrl + clic = sumar o sacar de la SELECCIÓN (para
                        // sacar varios del plano de una). El clic solo
                        // sigue abriendo el formulario.
                        if (ev.ctrlKey || ev.metaKey) {
                          alternarSeleccion(esp.id)
                          return
                        }
                        abrirEdit(esp)
                      }}
                      className={`absolute transition-all duration-150 ${
                        esPunto
                          ? '-translate-x-1/2 -translate-y-1/2 rounded-full'
                          : `-translate-x-1/2 -translate-y-1/2 ${
                              // El CUADRO va SIN redondeo: esquina viva, como
                              // en la extracción (el círculo sí es redondo
                              // porque es círculo y el punto también).
                              forma === 'circulo' ? 'rounded-full' : ''
                            }`
                      } ${
                        // Resaltado desde la leyenda: se agranda y se enciende
                        // el NEÓN. Sin resaltar NO hay borde ni brillo, sólo
                        // el color plano del estado (no uso `ring`: el ring y
                        // el box-shadow son la misma propiedad y se pisarían).
                        activo ? 'z-20 scale-125' : 'hover:scale-110'
                      }`}
                      style={
                        esPunto
                          ? {
                              left: `${esp.x}%`,
                              top: `${esp.y}%`,
                              backgroundColor: color,
                              // El diámetro en % DEL PLANO (no en px fijos):
                              // un punto chico queda chico en cualquier
                              // plano y es el mismo criterio que el ancho/
                              // alto de los cuadros. `aspect-ratio` lo
                              // mantiene redondo (el alto en % sería de
                              // otra base y saldría una elipse).
                              width: `${esp.ancho || PUNTO_POR_DEFECTO}%`,
                              aspectRatio: '1',
                              // Casi opaco: el plano se lee debajo del color.
                              opacity: activo ? 1 : OPACIDAD_ESPACIO,
                              // Neón si está resaltado; anillo azul si está elegido.
                              boxShadow: sombraDe(esp.id, color)
                            }
                          : {
                              left: `${esp.x}%`,
                              top: `${esp.y}%`,
                              backgroundColor: color,
                              width: `${esp.ancho}%`,
                              height: `${esp.alto}%`,
                              opacity: activo ? 1 : OPACIDAD_ESPACIO,
                              boxShadow: sombraDe(esp.id, color)
                            }
                      }
                    >
                      {/* Sin código dentro de la forma: el plano se lee con
                          la leyenda de la derecha (ahí está el código, el
                          tipo y el estado de cada espacio). */}
                    </button>
                  )
                })
              : null}
            </div>

            {/* Controles de zoom: rueda del mouse sobre el plano, o estos
                botones. «Ajustar» vuelve al 100 %. */}
            {url ? (
              <div
                className="absolute right-2 top-2 z-10 flex flex-col gap-1"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  title="Acercar"
                  aria-label="Acercar"
                  onClick={() => cambiarZoom(PASO_ZOOM)}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white/95 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer"
                >
                  +
                </button>
                <button
                  type="button"
                  title="Alejar"
                  aria-label="Alejar"
                  onClick={() => cambiarZoom(1 / PASO_ZOOM)}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white/95 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer"
                >
                  −
                </button>
                <button
                  type="button"
                  title="Ajustar al 100 %"
                  aria-label="Ajustar al 100 %"
                  onClick={() => setVisor({ zoom: 1, x: 0, y: 0 })}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white/95 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-50 cursor-pointer"
                >
                  ⤢
                </button>
                {visor.zoom !== 1 ? (
                  <span className="rounded-lg bg-white/95 px-1 py-0.5 text-center text-[10px] font-bold tabular-nums text-slate-600 shadow-sm">
                    {Math.round(visor.zoom * 100)}%
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          </div>

          {/* LA TABLA DE ESPACIOS: cada dato en SU columna —antes iban
              «tipo · detalle» pegados—, ordenable al tocar el encabezado.
              Vive AL LADO del plano para que el hover siga cruzándose
              (punto → fila, fila → punto). El 45 % es PROPORCIONAL: en una
              pantalla angosta baja la suya y le da el resto al plano. */}
          <aside
            className="w-full shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:w-[45%]"
            aria-label="Espacios de la sucursal"
          >
            <div className="border-b border-slate-100 px-4 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Espacios ({espacios.length})
                {sinUbicar ? (
                  <span className="ml-1.5 text-amber-600">· {sinUbicar} sin ubicar</span>
                ) : null}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Pasá el mouse por uno para verlo en el plano; tocá un encabezado para ordenar.
                {puedeGestionar ? ' Ctrl + clic sobre un espacio para seleccionar varios.' : ''}
              </p>
            </div>

            {espacios.length === 0 ? (
              <p className="px-4 py-4 text-xs text-slate-400">Sin espacios en esta sucursal.</p>
            ) : (
              <div ref={listaRef} className="max-h-[78vh] overflow-auto">
                <table className="w-full min-w-[40rem] border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-white">
                    <tr className="border-b border-slate-200">
                      {(
                        [
                          ['codigo', 'Código'],
                          ['tipo', 'Tipo'],
                          ['detalle', 'Detalle'],
                          ['categoria', 'Categoría'],
                          ['clase', 'Clase'],
                          ['estado', 'Estado'],
                          ['proveedor', 'Proveedor'],
                          ['ubicacion', 'Ubicación']
                        ] as [OrdenEspacio, string][]
                      ).map(([campo, etiqueta], i) => (
                        <CabeceraOrden
                          key={campo}
                          campo={campo}
                          etiqueta={etiqueta}
                          orden={ordenEspacios}
                          onOrdenar={(c) => setOrdenEspacios((o) => alternarOrden(o, c))}
                          className={i === 0 ? 'pl-3' : i === 7 ? 'pr-3' : ''}
                        />
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {espaciosOrdenados.map((esp) => {
                      const acuerdo = acuerdoDe(esp.id)
                      const estado = estadoEspacio(acuerdo, cobradasPorAcuerdo.get(acuerdo?.id ?? '') ?? new Set())
                      const activo = resaltado === esp.id
                      const textoEstado =
                        estado === 'disponible'
                          ? 'Disponible'
                          : estado === 'ocupado'
                            ? 'Ocupado'
                            : 'Cobros pendientes'
                      return (
                        <tr
                          key={esp.id}
                          data-espacio={esp.id}
                          onMouseEnter={() => setResaltado(esp.id)}
                          onMouseLeave={() => setResaltado((r) => (r === esp.id ? null : r))}
                          onFocus={() => setResaltado(esp.id)}
                          onBlur={() => setResaltado((r) => (r === esp.id ? null : r))}
                          onClick={() => {
                            if (puedeGestionar && !eligiendo) abrirEdit(esp)
                          }}
                          className={`transition-colors ${
                            activo ? 'bg-primary-50' : 'hover:bg-slate-50'
                          } ${puedeGestionar ? 'cursor-pointer' : 'cursor-default'}`}
                        >
                          <td className="py-2 pl-3 pr-2">
                            {puedeGestionar ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (!eligiendo) abrirEdit(esp)
                                }}
                                className={`font-mono text-xs font-extrabold hover:text-primary-700 hover:underline ${
                                  activo ? 'text-primary-900' : 'text-slate-800'
                                }`}
                              >
                                {esp.codigo}
                              </button>
                            ) : (
                              <span className="font-mono text-xs font-extrabold text-slate-800">{esp.codigo}</span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-slate-600">{tipoDe(esp.tipo_id)}</td>
                          <td className="max-w-[9rem] truncate px-2 py-2 text-slate-600" title={esp.detalle}>
                            {esp.detalle || '—'}
                          </td>
                          <td className="px-2 py-2">
                            {esp.categoria ? (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                                {esp.categoria}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-slate-500">{esp.clase || '—'}</td>
                          <td className="whitespace-nowrap px-2 py-2">
                            <span className="flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full border border-white shadow"
                                style={{ backgroundColor: COLORES_ESTADO[estado] }}
                                aria-hidden
                              />
                              <span
                                className={`text-[11px] font-semibold ${
                                  estado === 'pendiente'
                                    ? 'text-amber-600'
                                    : estado === 'ocupado'
                                      ? 'text-emerald-600'
                                      : 'text-red-600'
                                }`}
                              >
                                {textoEstado}
                              </span>
                            </span>
                          </td>
                          <td className="max-w-[8rem] truncate px-2 py-2 text-slate-500" title={acuerdo?.proveedor?.nombre ?? ''}>
                            {acuerdo?.proveedor?.nombre || '—'}
                          </td>
                          <td className="py-2 pl-2 pr-3">
                            {esp.x == null ? (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700">
                                sin ubicar
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                                ubicado
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </aside>
          </div>

          {/* LOS TAGS DEL SEMÁFORO: cada color con SU TOTAL de espacios
              de la sucursal. El número también sale al pasar el mouse
              (`title`), por si el tag se achica en una pantalla angosta. */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {(
              [
                { color: COLORES_ESTADO.disponible, texto: 'Disponible', total: totales.disponible },
                { color: COLORES_ESTADO.ocupado, texto: 'Ocupado, al día', total: totales.ocupado },
                {
                  color: COLORES_ESTADO.pendiente,
                  texto: 'Ocupado con cobros pendientes',
                  total: totales.pendiente
                }
              ] as const
            ).map((tag) => (
              <span
                key={tag.texto}
                title={`${tag.texto}: ${tag.total}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-1 pl-2.5 pr-1.5 font-semibold text-slate-600"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                {tag.texto}
                <b className="min-w-[1.75rem] rounded-full bg-slate-100 px-1.5 py-px text-center font-bold tabular-nums text-slate-700">
                  {tag.total}
                </b>
              </span>
            ))}
            {puedeGestionar ? (
              <span className="text-slate-400">
                Tocá un espacio —o su fila en la leyenda— para editarlo, o creá uno nuevo desde el menú.
              </span>
            ) : null}
          </div>
        </div>
      )}

      {/* Modal del espacio: la ubicación exacta en el piso. */}
      <Modal
        open={!!form && !eligiendo}
        onClose={() => {
          setForm(null)
          setEditandoId(null)
        }}
        title={editandoId ? 'Editar espacio' : 'Nuevo espacio'}
        footer={
          <div className="flex items-center justify-between gap-2">
            {editandoId ? (
              <Button
                type="button"
                variant="danger"
                onClick={() => {
                  const actual = espacios.find((e) => e.id === editandoId)
                  if (!actual) return
                  // Se cierra el formulario y la CONFIRMACIÓN la abre la
                  // página (una sola, con el mensaje completo).
                  setForm(null)
                  setEditandoId(null)
                  onBorrarEspacio(actual)
                }}
              >
                Quitar del plano
              </Button>
            ) : (
              <span />
            )}
            <span className="flex gap-2">
              <Button variant="ghost" onClick={() => setForm(null)} disabled={guardando}>
                Cancelar
              </Button>
              <Button type="submit" form="form-espacio" disabled={guardando}>
                {guardando ? <Spinner size={16} /> : null}
                {editandoId ? 'Guardar cambios' : 'Crear espacio'}
              </Button>
            </span>
          </div>
        }
      >
        {form ? (
          <form
            id="form-espacio"
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              void guardar()
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tipo de espacio">
                <Select
                  value={form.tipo_id}
                  onChange={(e) => setForm((f) => (f ? { ...f, tipo_id: e.target.value } : f))}
                  required
                >
                  <option value="">— Elegí —</option>
                  {tipos.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nombre}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Código (ubicación exacta)" hint="Ej: G-03, CO-1, V-2…">
                <Input
                  value={form.codigo}
                  onChange={(e) => setForm((f) => (f ? { ...f, codigo: e.target.value } : f))}
                  required
                  placeholder="Ej: G-03"
                />
              </Field>
            </div>

            <Field label="Detalle de la ubicación" hint="Dónde queda exactamente (opcional).">
              <Input
                value={form.detalle}
                onChange={(e) => setForm((f) => (f ? { ...f, detalle: e.target.value } : f))}
                placeholder="Ej: entrada del supermercado, a la derecha"
              />
            </Field>

            {editando?.categoria || editando?.clase ? (
              <p className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                <span className="font-bold uppercase tracking-wide text-slate-400">Del archivo</span>
                <span className="ml-2 text-slate-700">
                  {[editando.categoria, editando.clase].filter(Boolean).join(' · ')}
                </span>
                <span className="ml-1">(viene de la importación)</span>
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Forma en el plano">
                <Select
                  value={form.forma}
                  onChange={(e) =>
                    setForm((f) =>
                      f
                        ? {
                            ...f,
                            forma: e.target.value as 'punto' | 'rectangulo' | 'circulo',
                            // Al pasar a una forma con tamaño, arranca con un tamaño inicial.
                            ancho:
                              e.target.value === 'punto' ? 0 : f.ancho || 10,
                            alto: e.target.value === 'punto' ? 0 : f.alto || 10
                          }
                        : f
                    )
                  }
                >
                  <option value="punto">Punto (un clic)</option>
                  <option value="rectangulo">Cuadro (arrastrando)</option>
                  <option value="circulo">Círculo (arrastrando)</option>
                </Select>
              </Field>
              <Field label="Posición X (%)">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step={0.01}
                  value={form.x}
                  onChange={(e) => setForm((f) => (f ? { ...f, x: Number(e.target.value), ubicado: true } : f))}
                />
              </Field>
              <Field label="Posición Y (%)">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step={0.01}
                  value={form.y}
                  onChange={(e) => setForm((f) => (f ? { ...f, y: Number(e.target.value), ubicado: true } : f))}
                />
              </Field>
            </div>

            {form.forma !== 'punto' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Ancho (% del plano)">
                  <Input
                    type="number"
                    min={0.5}
                    max={100}
                    step={0.01}
                    value={form.ancho}
                    onChange={(e) => setForm((f) => (f ? { ...f, ancho: Number(e.target.value) } : f))}
                  />
                </Field>
                <Field label="Alto (% del plano)">
                  <Input
                    type="number"
                    min={0.5}
                    max={100}
                    step={0.01}
                    value={form.alto}
                    onChange={(e) => setForm((f) => (f ? { ...f, alto: Number(e.target.value) } : f))}
                  />
                </Field>
              </div>
            ) : (
              <Field
                label="Tamaño del punto (% del plano)"
                hint="El diámetro sobre el plano: 2 = 2 % de su ancho. Más chico = más preciso al ubicarlo."
              >
                <Input
                  type="number"
                  min={0.5}
                  max={100}
                  step={0.01}
                  value={form.ancho}
                  onChange={(e) =>
                    setForm((f) => (f ? { ...f, ancho: Number(e.target.value), alto: Number(e.target.value) } : f))
                  }
                />
              </Field>
            )}

            {!form.ubicado ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-700">
                Este espacio está <b>sin ubicar</b>: tocá «Elegir en el plano» y después el punto donde queda.
                Si lo guardás así, sigue sin aparecer en el plano.
              </p>
            ) : null}

            <div className="flex items-end">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEligiendo(true)}
                className="w-full"
              >
                <MapPin className="h-4 w-4" />
                {form.forma === 'punto' ? 'Elegir en el plano' : 'Dibujar en el plano'}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Confirmar
        open={quitandoSeleccion}
        texto={`¿Quitar del plano los ${seleccion.size} ${
          seleccion.size === 1 ? 'espacio seleccionado' : 'espacios seleccionados'
        }? Siguen en la lista, sin ubicar.`}
        textoConfirmar="Quitar del plano"
        onConfirm={() => void quitarSeleccionados()}
        onCancel={() => setQuitandoSeleccion(false)}
      />

      <Confirmar
        open={limpiando}
        texto={`¿Quitar TODOS los puntos del plano de ${
          sucursales.find((s) => s.id === sucursalId)?.nombre ?? 'esta sucursal'
        }? Los espacios quedan guardados —con su tipo, sus datos y sus acuerdos— pero SIN UBICAR: después los volvés a ubicar uno por uno tocando el plano.`}
        onConfirm={() => {
          setLimpiando(false)
          void limpiar()
        }}
        onCancel={() => setLimpiando(false)}
      />
    </section>
  )
}

/** El texto de estado que acompaña a un espacio en su tooltip. */
function agreementLabel(acuerdo: { proveedor?: { nombre: string } | null; fecha_fin: string } | null): string {
  if (!acuerdo) return ''
  return `Rentado a ${acuerdo.proveedor?.nombre ?? 'proveedor'} hasta ${acuerdo.fecha_fin}`
}
