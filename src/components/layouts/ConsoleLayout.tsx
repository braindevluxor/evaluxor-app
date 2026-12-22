import { FileUp, Gavel, Gauge, Handshake, LogOut, MapPin, Menu, PanelLeftClose, PanelLeftOpen, Settings, SlidersHorizontal, X, ChevronDown } from 'lucide-react'
import { FaBookOpen, FaChartColumn, FaClipboardCheck, FaClockRotateLeft, FaFolderOpen, FaGear, FaGlobe, FaHeadset, FaListCheck, FaScaleBalanced, FaSeedling, FaStore, FaStar, FaTable, FaTrophy, FaUsers, FaWallet } from 'react-icons/fa6'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { DashboardFiltersProvider, useDashboardFilters } from '../../context/DashboardFiltersContext'
import { puedeConfigurar, homePorRol } from '../../lib/roles'
import { accesoDe, vistaDeRuta } from '../../lib/data/accesos'
import { avisar } from '../../lib/aviso'
import { TemaInterruptor } from '../TemaInterruptor'
import { SyncBanner } from './MobileLayout'
import { BarraKpis } from '../dashboard/BarraKpis'
import { cn } from '../ui'

interface EnlaceMenu {
  to: string
  label: string
  icon: ReactNode
  end?: boolean
  /** Sólo para el Líder: la misma cerradura que su guard y su RLS. */
  soloLider?: boolean
  /**
   * A quién se le muestra: si va, sólo para esos roles. Sirve para no poner en
   * el menú un enlace que el `RequireRol` de la ruta rebotaría —el editor del
   * contenido es de JUEZ y LÍDER, y para el resto sería un callejón—.
   */
  roles?: string[]
}

interface SeccionMenu {
  seccion: string
  items: EnlaceMenu[]
  /**
   * Si la sección es un SUBMENÚ desplegable: rótulo e icono de la fila padre
   * que abre y cierra sus `items`. Sin esto, la sección se pinta como siempre:
   * título chico y sus enlaces debajo.
   *
   * Existe para no gastar varios renglones del menú lateral en un solo
   * módulo. En el objeto literal va DESPUÉS de `items`: varios tests leen
   * estos bloques con `/seccion: '…',\s*items: \[/` y un campo en medio los
   * rompe (ver el comentario en «Gestión»).
   */
  submenu?: { label: string; icon: ReactNode }
}

const enlaces: SeccionMenu[] = [
  { seccion: 'Resultados', items: [
    { to: '/dashboard', label: 'Dashboard', end: true, icon: <Gauge className="h-5 w-5" /> },
    { to: '/dashboard/historial', label: 'Historial', icon: <FaClockRotateLeft className="h-5 w-5" /> },
    // EL CORTE MENSUAL de un departamento para el pago del bono: venía en su
    // propia sección «Cierres» (que era un solo enlace) y se muda acá como un
    // hijo más de Resultados, con el nombre nuevo. Van los MISMOS dos roles
    // que la RLS (`es_lider() or es_evaluador()`) y el RequireRol de la ruta.
    { to: '/cierres', label: 'Cierre de KPI', icon: <FaClipboardCheck className="h-5 w-5" />, roles: ['LIDER', 'EVALUADOR'] }
  ], submenu: { label: 'Resultados', icon: <FaChartColumn className="h-5 w-5" /> } },
  // Gran Cosecha va en SU sección y no dentro de «Resultados»: es un concurso
  // al que entra toda la empresa (presentan los trabajadores, dan seguimiento
  // los jueces), no una pantalla de indicadores.
  { seccion: 'Gran Cosecha', items: [
    // El concurso es de toda la empresa MENOS el Gerente de Sucursal: ni
    // lo ofrece el menú ni lo deja la ruta (RequireRol con estos mismos
    // roles). La lista es la de «quién entra»: Líder, evaluadores, los dos
    // gerentes corporativos y el juez que lo juzga.
    {
      to: '/gran-cosecha/proyectos',
      label: 'Proyectos',
      icon: <FaSeedling className="h-5 w-5" />,
      roles: ['LIDER', 'EVALUADOR', 'GERENTE_C', 'GERENTE_TH', 'JUEZ']
    },
    // La landing /gran-cosecha.html: su contenido lo escribe sólo el Líder,
    // así que el item tampoco se muestra a nadie más (no es un guard, es
    // sólo el menú: la ruta y la RLS siguen pidiendo lo mismo).
    { to: '/gran-cosecha/pagina', label: 'Página', icon: <FaGlobe className="h-5 w-5" />, soloLider: true }
  ], submenu: { label: 'Gran Cosecha', icon: <FaTrophy className="h-5 w-5" /> } },
  // MÉTRICAS DEV (antes «Mesa de Ayuda»): el tablero de proyectos y
  // solicitudes del equipo Dev, con sus DOS vistas como SUBMENÚ —el mismo
  // patrón que Acuerdos Comerciales—. Van SÓLO el Líder —que lo vigila— y
  // el DEVELOPER: las sucursales ya no reportan casos ni ven el módulo
  // (`RequireRol` en cada ruta y la RLS `es_equipo_dev()` piden lo mismo),
  // y así tampoco le llegan solicitudes a nadie más.
  { seccion: 'Métricas Dev', items: [
    { to: '/helpdesk', label: 'Dashboard', end: true, icon: <FaChartColumn className="h-5 w-5" />, roles: ['LIDER', 'DEVELOPER'] },
    { to: '/helpdesk/casos', label: 'Casos', icon: <FaHeadset className="h-5 w-5" />, roles: ['LIDER', 'DEVELOPER'] },
    // LA BITÁCORA: todo lo que se fue registrando en el módulo, día por
    // día —los casos, lo que se escribió en su chat y los proyectos. El
    // icono va en UIcons SÓLIDO (`fi-sr-`): el pedido era «daily calendar»
    // y el prefijo `ss` (square) no existe en el CDN —sólo sirve estilos
    // redondos—, así que va en `sr`, que es el mismo peso con la esquina
    // redonda. Su hoja ya está en `index.html`.
    { to: '/helpdesk/bitacora', label: 'Bitácora', icon: <i className="fi fi-sr-daily-calendar text-lg leading-none" aria-hidden="true" />, roles: ['LIDER', 'DEVELOPER'] }
    // El icono de la SECCIÓN es de UIcons (Flaticon, «ventana de código» en
    // su peso SOLIDO): la fuente se carga en `index.html`, por eso va como
    // <i> y no como los demás, que son de react-icons (FA6 sólido) o de
    // lucide (los dos que se quedaron en outline: Dashboard y Acuerdos).
  ], submenu: { label: 'Métricas Dev', icon: <i className="fi fi-sr-code-window text-lg leading-none" aria-hidden="true" /> } },
  // ACUERDOS COMERCIALES: el alquiler de espacios del piso de venta. Van
  // los TRES roles del módulo —el Líder sólo ve— y para los otros dos es
  // TODO lo que ven (el filtro de `seccionesDe` más abajo). Cada vista del
  // módulo es un enlace con SU ruta: así se comparte el enlace y recargar
  // no devuelve a la primera pantalla.
  //
  // Las SEIS vistas colgan de un SUBMENÚ desplegable («Acuerdos comerciales»):
  // para el Coordinador y el Auditor este módulo es el menú entero, y los
  // renglones fijos dejaban el resto de la barra sin aire. El submenú nace
  // abierto cuando el menú está parado en una de sus rutas. La vista
  // «Acuerdos» (la lista) se fue: el ALTA y la GESTIÓN viven en el Historial
  // y su URL vieja redirige a `/acuerdos/historial`.
  { seccion: 'Comercial', items: [
    { to: '/acuerdos', label: 'Dashboard', end: true, icon: <Gauge className="h-5 w-5" />, roles: ['LIDER', 'COOR_ACU', 'AUD_EX'] },
    { to: '/acuerdos/planos', label: 'Planos', icon: <FaTable className="h-5 w-5" />, roles: ['LIDER', 'COOR_ACU', 'AUD_EX'] },
    { to: '/acuerdos/proveedores', label: 'Proveedores', icon: <FaUsers className="h-5 w-5" />, roles: ['LIDER', 'COOR_ACU', 'AUD_EX'] },
    // El hijo usa la firma y no el apretón de manos: el apretón es el del
    // padre, y con el mismo icono uno encima del otro parecían el mismo botón.
    { to: '/acuerdos/calendario', label: 'Calendario', icon: <FaClockRotateLeft className="h-5 w-5" />, roles: ['LIDER', 'COOR_ACU', 'AUD_EX'] },
    { to: '/acuerdos/historial', label: 'Historial', icon: <FaFolderOpen className="h-5 w-5" />, roles: ['LIDER', 'COOR_ACU', 'AUD_EX'] },
    // Importar el archivo del sistema origen es GESTIÓN: sólo el Coordinador
    // —el mismo que la RLS de la tabla y la guarda de la pantalla—, así que
    // para el Líder y el Auditor este enlace ni aparece.
    { to: '/acuerdos/importar', label: 'Importar espacios', icon: <FileUp className="h-5 w-5" />, roles: ['COOR_ACU'] }
  ], submenu: { label: 'Acuerdos comerciales', icon: <Handshake className="h-5 w-5" /> } },
  // LEGALES: los casos de la empresa con sus trabajadores. Van los DOS roles
  // del módulo —el mismo par que los bonos, porque la casa de los casos
  // legales es RRHH— con la misma cerradura en la ruta (`RequireRol`) y en
  // la RLS (`puede_legales()`), y la vista se puede vetar por persona.
  // La lista lleva `end` porque sus DOS hermanas cuelgan debajo: sin él,
  // pararse en el dashboard iluminaría también «Casos legales».
  // Es GRUPO como las demás (`submenu` DESPUÉS de `items`, que es como lo
  // leen los tests del bloque): con tres vistas seguidas, un título chico
  // siempre desplegado dejaría dos secciones abiertas a la vez.
  { seccion: 'Legales', items: [
    { to: '/legales', label: 'Casos legales', end: true, icon: <FaScaleBalanced className="h-5 w-5" />, roles: ['LIDER', 'GERENTE_TH'] },
    { to: '/legales/dashboard', label: 'Dashboard', icon: <Gauge className="h-5 w-5" />, roles: ['LIDER', 'GERENTE_TH'] },
    { to: '/legales/calendario', label: 'Calendario', icon: <i className="fi fi-br-calendar-check text-lg leading-none" aria-hidden="true" />, roles: ['LIDER', 'GERENTE_TH'] }
  ], submenu: { label: 'Legales', icon: <Gavel className="h-5 w-5" /> } }
]

/**
 * El menú de quien sólo da seguimiento al concurso.
 *
 * El JUEZ no tiene acceso a las vistas de Resultados (ninguna lo incluye en
 * su `RequireRol`), así que un enlace de ahí lo rebotaría a su propia casa.
 * Se le arma el menú con la sección que sí puede abrir y nada más.
 *
 * Los enlaces con `roles` se filtran primero: el de Contenido no le sirve a
 * nadie que no sea JUEZ o LÍDER, y un enlace que la ruta rechaza sólo ensucia
 * el menú.
 */
function seccionesDe(rol: string | undefined): SeccionMenu[] {
  // Los dos filtros conviven: primero `roles` (el de Contenido sólo es de
  // JUEZ/LÍDER) y después `soloLider` (la página de la landing la edita sólo
  // el Líder). Una sección que queda sin items no se pinta.
  const visibles = enlaces
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => !i.roles || i.roles.includes(rol ?? '')).filter((i) => !i.soloLider || rol === 'LIDER')
    }))
    .filter((s) => s.items.length > 0)
  // El JUEZ no ve Resultados: sólo la sección del concurso (el enlace de
  // Métricas Dev ya no le sigue: se lo saca su `roles`).
  if (rol === 'JUEZ') return visibles.filter((s) => s.seccion === 'Gran Cosecha')
  // El equipo Dev entra SÓLO a Métricas Dev: su consola es su tablero de
  // proyectos y solicitudes (mismo criterio que el JUEZ con Gran Cosecha),
  // y así ningún enlace los rebotaría.
  if (rol === 'DEVELOPER') return visibles.filter((s) => s.seccion === 'Métricas Dev')
  // El equipo de Acuerdos Comerciales sólo ve SU sección: el Coordinador
  // gestiona y el Auditor cobra, y ninguna otra pantalla les sirve.
  if (rol === 'COOR_ACU' || rol === 'AUD_EX') return visibles.filter((s) => s.seccion === 'Comercial')
  // El analista de costos no entra a NINGUNA sección principal: su consola
  // es sólo el menú público, que se arma en `config` (mismo criterio que el
  // JUEZ con Gran Cosecha y el DEVELOPER con Métricas Dev).
  if (rol === 'ANALITICS_COST') return []
  return visibles
}

/**
 * ¿La ruta actual corresponde a este enlace? Misma regla que `NavLink`
 * (con `end` sólo la ruta exacta; sin él, la ruta o cualquiera de sus
 * hijas). Sirve para saber si una sección con submenú nace abierta: si el
 * menú está parado en una de sus vistas, el submenú no puede estar cerrado.
 */
function rutaActiva(to: string, end: boolean | undefined, ruta: string): boolean {
  if (end) return ruta === to
  return ruta === to || ruta.startsWith(to.endsWith('/') ? to : `${to}/`)
}

const titulosVista: Record<string, { titulo: string; subtitulo: string }> = {
  '/dashboard': { titulo: 'Indicadores de gestión', subtitulo: 'Desempeño de las evaluaciones 360' },
  '/dashboard/historial': { titulo: 'Historial de evaluaciones', subtitulo: 'Programación, seguimiento y cierre de evaluaciones' },
  '/dashboard/comparativas': { titulo: 'Comparativas', subtitulo: 'Analiza el desempeño por evaluador, mes o sucursal' },
  '/cierres': {
    titulo: 'Cierres de indicadores',
    subtitulo: 'Corte mensual de indicadores por departamento para el pago del bono'
  },
  '/config/usuarios': { titulo: 'Usuarios', subtitulo: 'Gestión de roles y accesos' },
  '/config/unidades': { titulo: 'Unidades', subtitulo: 'Registro de sucursales y departamentos' },
  '/config/modulos': { titulo: 'Módulos', subtitulo: 'Configuración y explicación de cada módulo' },
  '/config/bonos': { titulo: 'Bonos por desempeño', subtitulo: 'Cargos que gozan de bono y pago de los mismos' },
  // Las cifras de Talento Humano por cargo: salario y bonos en BS y USD.
  '/config/bonos/tabulador': {
    titulo: 'Tabulador de paquetes',
    subtitulo: 'Salario y bonos por cargo, en BS y USD — según declaración o convertidos'
  },
  // La cuenta se configura DESDE la consola, con su barra y su menú: salirse
  // de la barra para cambiar la contraseña se sentía como otra app.
  '/perfil': { titulo: 'Configuración', subtitulo: 'Administra tus datos personales y la seguridad de tu cuenta' },
  '/helpdesk': {
    titulo: 'Métricas Dev',
    subtitulo: 'Tablero de seguimiento: proyectos y solicitudes del equipo Dev'
  },
  '/helpdesk/casos': {
    titulo: 'Métricas Dev · Casos',
    subtitulo: 'Solicitudes del tablero: crear, asignar y dar seguimiento'
  },
  '/helpdesk/bitacora': {
    titulo: 'Métricas Dev · Bitácora',
    subtitulo: 'Todo lo que se registró en el módulo, día por día'
  },
  '/visitas': {
    titulo: 'Planificador de visitas',
    subtitulo: 'Qué sucursal se visitó cada día y, si no calza con el historial, por qué'
  },
  '/acuerdos': {
    titulo: 'Acuerdos comerciales',
    subtitulo: 'Espacios del piso de venta alquilados a proveedores'
  },
  // Las vistas del módulo, cada una en SU ruta (submenú «Comercial»).
  '/acuerdos/planos': {
    titulo: 'Planos de piso',
    subtitulo: 'Espacios de cada sucursal: disponible, ocupado o con cobros pendientes'
  },
  '/acuerdos/planos/extraer': {
    titulo: 'Extraer espacios del plano',
    subtitulo: 'Los cuadros del plano en PDF, uno a uno, para pasarlos a espacios de la sucursal'
  },
  '/acuerdos/proveedores': {
    titulo: 'Proveedores',
    subtitulo: 'Registro de quienes alquilan espacios: RIF, contacto, teléfono y correo'
  },
  '/acuerdos/calendario': {
    titulo: 'Calendario de cobros',
    subtitulo: 'Fechas de cobro, mora y comprobantes de cada acuerdo'
  },
  '/acuerdos/historial': {
    titulo: 'Historial de rentas',
    subtitulo: 'Todas las rentas que existieron, con su cumplimiento — y donde se crean y gestionan'
  },
  '/acuerdos/importar': {
    titulo: 'Importar espacios',
    subtitulo: 'Carga el archivo del sistema origen: los espacios de cada tienda y sus posiciones'
  },
  // OJO con la barra: `/gran-cosecha` (sin más) YA NO es la consola — es la
  // redirección a la landing pública. El concurso vive en `/gran-cosecha/proyectos`.
  '/gran-cosecha/proyectos': {
    titulo: 'Gran Cosecha',
    subtitulo: 'Concurso trimestral de proyectos: equipos, propuestas y avances'
  },
  '/gran-cosecha/pagina': {
    titulo: 'Página de la Gran Cosecha',
    subtitulo: 'Contenido que se publica en /gran-cosecha.html'
  },
  '/menu-editor': {
    titulo: 'Menú de la sucursal',
    subtitulo: 'Productos que se muestran en el menú público de clientes'
  },
  '/legales': {
    titulo: 'Legales',
    subtitulo: 'Casos legales de la empresa con sus trabajadores'
  },
  '/legales/dashboard': {
    titulo: 'Dashboard de Legales',
    subtitulo: 'Contadores, reparto por tipo y estado de las audiencias'
  },
  '/legales/calendario': {
    titulo: 'Calendario de audiencias',
    subtitulo: 'Las próximas audiencias de cada caso, día por día'
  }
}

export function ConsoleLayout() {
  return (
    <DashboardFiltersProvider>
      <ConsoleLayoutInterna />
    </DashboardFiltersProvider>
  )
}

function ConsoleLayoutInterna() {
  const { profile, signOut, accesos } = useAuth()
  const { abierto: filtrosAbiertos, alternar: alternarFiltros } = useDashboardFilters()
  const { pathname } = useLocation()
  const tituloVista =
    titulosVista[pathname] ??
    (pathname.startsWith('/dashboard/modulo/')
      ? { titulo: 'Dashboard del módulo', subtitulo: 'Ítems del módulo con el gráfico más idóneo según su tipo' }
      : // El detalle de UN proveedor tiene su propia URL con `:id`, así que
        // no puede vivir en el mapa de títulos: se resuelve por prefijo.
        pathname.startsWith('/acuerdos/proveedores/')
        ? { titulo: 'Detalle del proveedor', subtitulo: 'Todo lo negociado con este proveedor: montos, cobros y morosidad' }
        : undefined)
  const esDashboard = pathname.startsWith('/dashboard')
  // Las vistas de indicadores (panel principal y el dashboard de un módulo)
  // Y MÉTRICAS DEV se llevan todo el ancho de la pantalla: su grilla de
  // tarjetas, gráficos y TABLAS vive en columnas, y el ancho centrado de
  // 1280px dejaba media pantalla vacía —y forzaba un scroll horizontal
  // injustificado en la lista de casos, que necesita más de 1280 para
  // mostrar todas sus columnas.
  const anchoTotal =
    pathname === '/dashboard' ||
    pathname === '/dashboard/historial' ||
    pathname.startsWith('/dashboard/modulo/') ||
    pathname.startsWith('/helpdesk') ||
    // La tabla de proveedores tiene NUEVE columnas con su contenido: el
    // tope de 1280px la cortaba y forzaba un scroll horizontal mientras
    // sobraba pantalla a los lados (mismo caso que /helpdesk).
    pathname === '/acuerdos/proveedores' ||
    // El plano con su tabla de espacios: la imagen grande a la izquierda
    // y las ocho columnas a la derecha necesitan el ancho de la pantalla
    // entera (con el tope, el plano quedaba chico y la tabla cortada).
    pathname === '/acuerdos/planos' ||
    // La extracción de cuadros del plano: la vista previa del plano y la
    // tabla de candidatos, lado a lado (con el tope, el plano queda chico).
    pathname === '/acuerdos/planos/extraer'
  const puedeEvaluar = profile?.rol === 'EVALUADOR' || profile?.rol === 'LIDER'
  const navRef = useRef<HTMLElement | null>(null)
  const cuentaRef = useRef<HTMLDivElement | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [cuentaAbierta, setCuentaAbierta] = useState(false)
  // Por defecto la barra va cerrada (el modo de la imagen: sólo iconos, flotando);
  // quien la abra queda con su elección guardada.
  const [colapsado, setColapsado] = useState<boolean>(() => localStorage.getItem('evaluxor:menu_lateral_cerrado') !== '0')
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null)

  // Las DOS secciones del Líder, sacadas UNA sola vez: `config` las pinta
  // para quien pueda configurar, y el pase de excepciones de más abajo
  // las usa como CATÁLOGO para colgar el «Sí» del editor sin duplicar
  // ítems —los tests cuentan cada `to:` del archivo, así que no pueden
  // estar escritas dos veces.
  const ramasGestion: SeccionMenu[] = [
    {
      seccion: 'Gestión',
      items: [
        { to: '/config/unidades', label: 'Unidades', icon: <FaStore className="h-5 w-5" /> },
        { to: '/config/modulos', label: 'Módulos', icon: <i className="fi fi-rr-model-cube-space text-lg leading-none" aria-hidden="true" /> },
        { to: '/config/usuarios', label: 'Usuarios', icon: <FaUsers className="h-5 w-5" /> },
        // GASTOTRACK: las CUENTAS del registro de gastos con login propio
        // ya NO se administran desde acá — la pantalla se mudó al mini-app
        // (`/gastotrack/usuarios`), con su pestaña sólo para el Líder.
        // El registro en sí sigue abriéndose en /gastotrack con SU login.
        // El menú público de las sucursales: el Líder lo edita desde
        // cualquier tienda y es el ÚNICO que escribe (RLS
        // `menu_productos_gestion`); el Gerente de Sucursal lo mira.
        { to: '/menu-editor', label: 'Menús', icon: <FaBookOpen className="h-5 w-5" /> },
        // EL PLANIFICADOR DE VISITAS: el calendario de sucursales contra
        // el historial de evaluaciones. Va en GESTIÓN, que es sólo del
        // Líder —antes tenía sección propia y lo veían los cinco roles
        // que leen ese historial: al mudarlo acá, el menú queda sólo
        // para el que administra la consola.
        { to: '/visitas', label: 'Planificador', icon: <MapPin className="h-5 w-5" /> }
      ],
      // OJO: el campo va DESPUÉS de `items` — `bonos-integracion.test.ts` y
      // `tabuladorPaquetes-integracion.test.ts` leen el bloque con
      // `/seccion: 'Gestión',\s*items: \[/` y un `submenu` en medio lo rompe.
      submenu: { label: 'Gestión', icon: <FaGear className="h-5 w-5" /> }
    },
    // COMPENSACIÓN: lo que es plata de RRHH, en SU bloque —mismo criterio
    // que «Gran Cosecha»—. Los DOS roles que lo gestionan entran por acá
    // (la ruta y el RLS `puede_bonos` dicen lo mismo).
    {
      seccion: 'Compensación',
      items: [
        // Bonos por desempeño: acá entra también el Gerente de Talento Humano
        // (la ruta lo permite y `puede_bonos` es la misma cerradura en RLS).
        { to: '/config/bonos', label: 'Bonos', icon: <FaStar className="h-5 w-5" /> },
        // Las cifras de Talento Humano: misma cerradura que los bonos
        // (cifra de sueldo) y los DOS roles los editan.
        { to: '/config/bonos/tabulador', label: 'Tabulador de paquetes', icon: <FaTable className="h-5 w-5" /> }
      ],
      // Después de `items`: ver el comentario de «Gestión» (mismos tests
      // leyendo el bloque de Compensación).
      submenu: { label: 'Compensación', icon: <FaWallet className="h-5 w-5" /> }
    }
  ]

  const config: SeccionMenu[] = puedeConfigurar(profile?.rol ?? 'SIN_ROL') && profile
    ? ramasGestion
    : profile && profile.rol === 'GERENTE_TH' ? [
    // El Gerente de Talento Humano no configura evaluaciones —por eso no ve
    // «Gestión» completa— pero su área es la dueña de los bonos: su menú es
    // ese módulo y nada más.
    {
      seccion: 'Compensación',
      items: [
        { to: '/config/bonos', label: 'Bonos', icon: <FaStar className="h-5 w-5" /> },
        // Mismo dueño que los bonos: el área de Talento Humano también
        // carga y consulta el tabulador de paquetes.
        { to: '/config/bonos/tabulador', label: 'Tabulador de paquetes', icon: <FaTable className="h-5 w-5" /> }
      ],
      submenu: { label: 'Compensación', icon: <FaWallet className="h-5 w-5" /> }
    }
  ] : profile && profile.rol === 'EVALUADOR' ? [
    // El evaluador no configura nada, pero sí necesita entrar a Módulos para
    // bajar la explicación de cada uno (la página lo muestra en modo consulta,
    // sin editar ni borrar). Va en su propia sección: "Gestión" diría lo contrario.
    {
      seccion: 'Consulta',
      items: [
        { to: '/config/modulos', label: 'Módulos', icon: <i className="fi fi-rr-model-cube-space text-lg leading-none" aria-hidden="true" /> }
      ]
    }
  ] : profile && profile.rol === 'GERENTE_S' ? [
    // El Gerente de Sucursal no configura evaluaciones: su consola es el
    // menú de SU tienda —la misma sucursal que le asigna la invitación y
    // la misma que RLS le deja LEER (`es_encargado_menu`). Lo abre en SÓLO
    // LECTURA: alterar la carta es del Líder (`menu_productos_gestion`).
    {
      seccion: 'Mi sucursal',
      items: [
        { to: '/menu-editor', label: 'Menú', icon: <FaBookOpen className="h-5 w-5" /> }
      ]
    }
  ] : profile && profile.rol === 'ANALITICS_COST' ? [
    // EL ANALISTA DE COSTOS: sólo el menú público de las sucursales —lo
    // mira en SÓLO LECTURA desde cualquier tienda (la RLS
    // `es_encargado_menu` lo deja leer; escribir es sólo del Líder).
    {
      seccion: 'Menús',
      items: [{ to: '/menu-editor', label: 'Menú', icon: <FaBookOpen className="h-5 w-5" /> }]
    }
  ] : []

  // LA PUERTA DE «ÍTEMS» POR EXCEPCIÓN. Si el Líder le habilitó a alguien
  // que no es Líder la clave `config_items`, éste ya puede entrar a la ruta
  // (`RequireRol` mira la MISMA clave) y escribir en la tabla
  // (`puede_editar_items`), pero el menú no le mostraba NADA de Gestión:
  // `config` sólo se arma para el Líder. Se pinta como su propia sección,
  // sin tocar la del rol — si además le habilitó «Gestión» entera, las dos
  // conviven.
  const seccionItems: SeccionMenu[] =
    profile && accesos['config_items'] === true && !puedeConfigurar(profile.rol)
      ? [
          {
            seccion: 'Gestión',
            items: [{ to: '/config/items', label: 'Ítems', icon: <FaListCheck className="h-5 w-5" /> }],
            // Mismo submenú que la Gestión del Líder: se colapsa igual y no
            // aparece una segunda carpeta con otro nombre en la barra.
            submenu: { label: 'Gestión', icon: <FaGear className="h-5 w-5" /> }
          }
        ]
      : []

  // La inspección de vehículo no vive en la consola: se llena desde el
  // teléfono, en /evaluar, con su propia tarjeta en EvaluarHome.
  //
  // El menú pasa por DOS cortes: el ROL (de siempre, en `seccionesDe` y en
  // `config`) y las EXCEPCIONES por persona que definió el Líder (`accesos`).
  // `accesoDe` aplica el mismo coalesce que la base: si no hay excepción
  // manda el rol. Una sección que queda sin enlaces no se pinta.
  const estaVetado = (ruta: string) => !accesoDe(accesos, vistaDeRuta(ruta), true)
  const secciones: SeccionMenu[] = [...seccionesDe(profile?.rol), ...config, ...seccionItems]
    .map((s) => ({ ...s, items: s.items.filter((i) => !estaVetado(i.to)) }))
    .filter((s) => s.items.length > 0)

  // LAS HABILITADAS POR EXCEPCIÓN.
  //
  // Hasta acá la excepción sólo podía QUITAR: `seccionesDe` filtra por rol
  // ANTES (un Desarrollador queda sólo con Métricas Dev, un Juez sólo con
  // Gran Cosecha…) y `estaVetado` devuelve `false` únicamente ante un «No»
  // explícito. Un «Sí» del editor de accesos quedaba SIN EFECTO en el menú
  // —aunque la ruta (`RequireRol`) y la RLS (`puede_ver_vista`) sí lo
  // respetaban—: el enlace no se pintaba y había que llegar por URL.
  //
  // El CATÁLOGO es `enlaces` MÁS las dos ramas del Líder (`ramasGestion`),
  // así el «Sí» también cuelga lo que sólo pinta `config` —`gestion`,
  // `compensacion` y `menu_sucursal`, que es la que se le habilitó a
  // dev1— sin tener que escribir los ítems dos veces.
  for (const s of [...enlaces, ...ramasGestion]) {
    for (const i of s.items) {
      if (accesos[vistaDeRuta(i.to)] !== true) continue
      // Un enlace NO puede repetirse en NINGUNA sección: «Módulos» vive
      // en «Consulta» (Evaluador) y también en «Gestión», y habilitar
      // `gestion` no lo puede pintar dos veces.
      if (secciones.some((x) => x.items.some((y) => y.to === i.to))) continue
      const grupo = secciones.find((x) => x.seccion === s.seccion)
      if (grupo) grupo.items.push(i)
      else secciones.push({ ...s, items: [i] })
    }
  }

  // ACORDEÓN: SÓLO UNA sección desplegada a la vez. Guarda el NOMBRE de
  // la que se abrió a mano:
  //
  //   null       → nadie eligió todavía: manda la RUTA (nace abierta la
  //                sección de la página en la que se está)…
  //   'ninguno'  → se cerró toda a mano. Sin ese estado no se podría
  //                colapsar la sección activa: al soltarla volvería a
  //                abrir la que manda la ruta.
  //   <nombre>   → ésta abierta y TODAS las demás cerradas.
  const [submenuAbierto, setSubmenuAbierto] = useState<string | null | 'ninguno'>(null)

  // Al CAMBIAR DE PÁGINA vuelve a mandar la ruta: si no, entrar a una
  // sección que se había colapsado la dejaría cerrada con la página
  // adentro (p. ej. llegando por un enlace o por el redirect del inicio).
  useEffect(() => {
    setSubmenuAbierto(null)
  }, [pathname])

  useEffect(() => {
    // Cerrar el panel lateral móvil con Escape.
    if (!abierto) return
    const manejar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false)
    }
    window.addEventListener('keydown', manejar)
    return () => window.removeEventListener('keydown', manejar)
  }, [abierto])

  // El menú de la cuenta se cierra con Escape y con un toque afuera: un menú
  // que sólo se cierra volviendo a tocar la inicial es una trampa en el
  // teléfono.
  useEffect(() => {
    if (!cuentaAbierta) return
    const manejar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCuentaAbierta(false)
    }
    const afuera = (e: MouseEvent) => {
      if (!cuentaRef.current?.contains(e.target as Node)) setCuentaAbierta(false)
    }
    window.addEventListener('keydown', manejar)
    window.addEventListener('mousedown', afuera)
    return () => {
      window.removeEventListener('keydown', manejar)
      window.removeEventListener('mousedown', afuera)
    }
  }, [cuentaAbierta])

  /**
   * LA VISTA VETADA: el Líder le sacó esta sección a esta persona. Se cierra
   * ACÁ, en un solo lugar, porque por este layout pasan TODAS las rutas de la
   * consola — es la misma regla que pinta el menú, así que el enlace no puede
   * existir si la ruta está cerrada (ni al revés).
   *
   * Si la casa también está vetada se va a Configuración, que no es de
   * ninguna sección: con eso no hay bucle posible.
   */
  const vistaVetada = accesos[vistaDeRuta(pathname)] === false
  useEffect(() => {
    if (vistaVetada) avisar('No tenés acceso a esa sección.', 'error')
  }, [vistaVetada])

  if (vistaVetada) {
    const casa = homePorRol(profile?.rol ?? 'SIN_ROL')
    return <Navigate to={accesos[vistaDeRuta(casa)] === false ? '/perfil' : casa} replace />
  }

  function mostrarTip(label: string, el: HTMLElement) {
    const r = el.getBoundingClientRect()
    setTip({ label, top: r.top + r.height / 2 })
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <aside
        className={cn(
          // La barra FLOTA sobre el fondo: redondeada, sin borde y con sombra,
          // pegada al borde izquierdo con un margen. En el teléfono sigue siendo
          // un cajón que cubre la pantalla entera, por eso sólo flota en
          // escritorio.
          //
          // El ancho cambia con `duration-200 ease-out` para que la apertura se
          // sienta ágil. NO lleva `overflow-hidden`: el menú de la cuenta se
          // despliega hacia afuera de los 64px de la barra y ese recorte se lo
          // comía en escritorio (en el teléfono no, porque el cajón es ancho y
          // el menú cae adentro). El recorte de los rótulos durante la animación
          // lo hace el `nav`, que ya es scroller.
          'fixed inset-y-0 left-0 z-40 my-4 ml-3 flex w-64 flex-col rounded-2xl bg-white text-slate-800 shadow-xl transition-[width,transform] duration-200 ease-out max-lg:my-0 max-lg:ml-0 max-lg:rounded-none max-lg:shadow-none',
          colapsado && 'lg:w-16',
          abierto ? 'translate-x-0' : '-translate-x-full',
          'lg:translate-x-0'
        )}
      >
        <div className={cn('flex items-center justify-between px-4 py-4', colapsado && 'lg:justify-center lg:px-1')}>
          {/* La marca se adapta al ancho del menú: desplegado entra el logo
              completo (isotipo + nombre) y cerrado queda sólo el isotipo, que es
              lo único que cabe en los 64px sin recortarse. El título sigue
              siendo un <h1>, aunque oculto, para que el nombre de la app no
              desaparezca del árbol accesible. */}
          <h1 className="sr-only">EvaLuxor</h1>
          <div className={cn(colapsado && 'lg:hidden')}>
            {/* `logo-invitado`: en modo OSCURO la palabra del logo (navy)
                se pintaba sobre la barra también oscura y no se leía —
                el mismo filtro con el que ya va el isotipo de la barra
                móvil. En claro no hace nada. */}
            <img src="/completo.webp" alt="" className="h-auto w-40 max-w-full logo-invitado" />
            <p className="mt-1 text-xs text-slate-500">Indicadores de gestión</p>
          </div>
          {/* El isotipo cerrado es el ancla visual de la barra: en su círculo,
              arriba del todo, como en cualquier barra de atajos. El chip es
              `bg-slate-50`, que en oscuro se va a casi negro, así que el
              isotipo también se pinta de blanco. */}
          <img
            src="/isotipo.webp"
            alt=""
            className={cn(
              'hidden h-10 w-10 rounded-full bg-slate-50 object-contain p-1 logo-invitado',
              colapsado && 'lg:block'
            )}
          />
          <button onClick={() => setAbierto(false)} className="grid h-9 w-9 place-items-center rounded-full text-slate-400 hover:bg-slate-100 lg:hidden"><X className="h-5 w-5" /></button>
        </div>

        {/* `overflow-x-hidden`: durante el cambio de ancho los rótulos se
            recortan acá (y no saliéndose de la barra) sin que el menú de la
            cuenta se vea afectado, que vive en el pie. */}
        <nav ref={navRef} className={cn('relative min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-3 pb-4', colapsado && 'lg:px-2')}>
          <div className="space-y-4">
            {/* «Ir a evaluaciones» estaba en la cabecera, a la derecha de
                Filtros; se muda al menú para que la barra superior quede sólo
                para filtros y acciones de la vista. Mismo destino de siempre,
                y sólo para quien puede evaluar (antes el botón existía para
                todos pero no hacía nada si no era EVALUADOR/LÍDER). Es la
                acción principal de la barra: por eso va en su cuadrito
                azul, no como un enlace más. */}
            {puedeEvaluar ? (
              <Link
                to="/evaluar"
                onClick={() => setAbierto(false)}
                title="Ir a evaluaciones"
                className={cn(
                  // Amarillo con el icono azul: es la acción que no es de
                  // navegación y tiene que leerse como un botón, no como un
                  // enlace más de la lista.
                  // Amarillo con icono y texto de marca FIJOS: el amarillo
                  // `bg-yellow-400` no cambia en oscuro, así que tampoco puede
                  // cambiar el azul que va encima. Con `text-primary-700` el
                  // tema oscuro lo aclaraba a `#9cc1ef` y quedaba azul
                  // clarito sobre amarillo, ilegible.
                  'flex items-center gap-3 rounded-2xl bg-yellow-400 px-3 py-2.5 text-sm font-semibold text-[#28315F] shadow-md transition-colors hover:bg-yellow-300',
                  colapsado && 'lg:justify-center lg:px-0'
                )}
              >
                <FaClipboardCheck className="h-5 w-5 shrink-0 text-[#28315F]" />
                <span className={cn(colapsado && 'lg:hidden')}>Ir a evaluaciones</span>
              </Link>
            ) : null}
            {secciones.length ? secciones.map((s) => {
              // `submenu` en la sección = fila padre que abre y cierra sus
              // items. Sin él no cambia nada: título chico y enlaces, como
              // siempre. El estado guardado del usuario manda sobre el que
              // se deduce de la ruta.
              const submenu = s.submenu
              const activa = s.items.some((i) => rutaActiva(i.to, i.end, pathname))
              // ACORDEÓN: sólo UNA sección abierta. Si nadie eligió a mano,
              // manda la ruta (nace abierta la de la página actual).
              const abierto = submenu
                ? submenuAbierto === 'ninguno'
                  ? false
                  : submenuAbierto === s.seccion || (submenuAbierto === null && activa)
                : true
              return (
            <div key={s.seccion}>
              {submenu ? (
                <button
                  type="button"
                  aria-expanded={abierto}
                  aria-controls={`submenu-${s.seccion}`}
                  onClick={() => setSubmenuAbierto(abierto ? 'ninguno' : s.seccion)}
                  onMouseEnter={(e) => mostrarTip(submenu.label, e.currentTarget)}
                  onMouseLeave={() => setTip(null)}
                  onFocus={(e) => mostrarTip(submenu.label, e.currentTarget)}
                  onBlur={() => setTip(null)}
                  className={cn(
                    'mb-1 flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-xs font-semibold transition-colors',
                    colapsado && 'lg:justify-center lg:px-0',
                    // La sección activa se marca igual que la página activa:
                    // el anillo amarillo dice «hay pantallas de acá abajo».
                    activa ? 'bg-yellow-50 text-primary-900 shadow-[0_0_0_2px_#facc15]' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-800'
                  )}
                >
                  <span className="shrink-0">{submenu.icon}</span>
                  <span className={cn('truncate', colapsado && 'lg:hidden')}>{submenu.label}</span>
                  <ChevronDown
                    className={cn('ml-auto h-4 w-4 shrink-0 transition-transform duration-200', abierto && 'rotate-180', colapsado && 'lg:hidden')}
                  />
                </button>
              ) : (
                <p className={cn('px-3 pb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400', colapsado && 'lg:hidden')}>{s.seccion}</p>
              )}
              {/* EL DESPLIEGUE ANIMADO.
                  `hidden` es `display:none`, que NO se puede transicionar:
                  el grupo aparecía y desaparecía de golpe. Se va por
                  GRID-ROWS (0fr → 1fr), el mismo truco que el panel de
                  filtros del dashboard: el alto crece suave y el
                  contenido sale recortado desde arriba, con un fundido
                  de opacidad encima.
                  La lista sigue MONTADA siempre —que es lo que pide el
                  `aria-controls` de la fila padre— y `invisible` la saca
                  del tabulador mientras está cerrada: sin ésto, con el
                  alto a 0 los enlaces seguirían siendo enfocables con la
                  tecla Tab y entrarías a un grupo cerrado.
                  En la barra de sólo iconos se cae la guía y la sangría
                  para que los iconos sigan centrados en los 64px. */}
              <div
                className={cn(
                  'grid transition-[grid-template-rows] duration-200 ease-out',
                  abierto ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                )}
              >
                <ul
                  id={submenu ? `submenu-${s.seccion}` : undefined}
                  className={cn(
                    'min-h-0 overflow-hidden space-y-1 transition-[visibility,opacity] duration-200',
                    abierto ? 'visible opacity-100' : 'invisible opacity-0',
                    submenu && 'ml-2 border-l border-slate-200 py-1 pl-3',
                    submenu && colapsado && 'lg:ml-0 lg:border-l-0 lg:pl-0'
                  )}
                >
                {s.items.map((i) => (
                  <li key={i.to}>
                    <NavLink
                      to={i.to}
                      end={i.end}
                      onClick={() => setAbierto(false)}
                      onMouseEnter={(e) => mostrarTip(i.label, e.currentTarget)}
                      onMouseLeave={() => setTip(null)}
                      onFocus={(e) => mostrarTip(i.label, e.currentTarget)}
                      onBlur={() => setTip(null)}
                      className={({ isActive }) =>
                        cn('relative flex items-center gap-3 rounded-2xl px-3 py-2.5 text-xs font-medium transition-colors',
                          colapsado && 'lg:justify-center lg:px-0',
                          // La página activa se marca con una sombra amarilla:
                          // en una barra sólo de iconos es lo único que dice
                          // «estás acá» sin depender del hover.
                          isActive ? 'bg-yellow-50 text-primary-900 shadow-[0_0_0_2px_#facc15]' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800')
                      }
                    >
                      {() => (
                        <>
                          <span className="shrink-0">{i.icon}</span>
                          <span className={cn('truncate', colapsado && 'lg:hidden')}>{i.label}</span>
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
                </ul>
              </div>
            </div>
              )
            }) : null}
          </div>
        </nav>

        {/* El pie es `shrink-0` y el nav de arriba `min-h-0`: sin eso el nav no
            puede bajar de su contenido y empuja el pie fuera de la barra, donde
            `overflow-hidden` se lo comía. */}
        <div className={cn('relative shrink-0 border-t border-slate-200 px-3 py-3', colapsado && 'lg:flex lg:flex-col lg:items-center lg:px-0')}>
          {/* Sólo UNA pieza a la vez: cerrada, la inicial en su pastilla azul;
              abierta, el nombre del usuario. En el teléfono el cajón está
              abierto, así que manda el nombre (las clases del modo cerrado son
              de escritorio). */}
          <div ref={cuentaRef} className="relative flex w-full flex-col items-center">
            {cuentaAbierta ? (
              <div
                role="menu"
                className={cn(
                  'absolute z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl',
                  // Sale HACIA ARRIBA del nombre, sobre la barra. Sólo con la
                  // barra cerrada se corre a su derecha: ahí no hay ancho para
                  // desplegarlo encima sin taparlo con su propia pastilla.
                  'bottom-[calc(100%+0.5rem)] left-1/2 -translate-x-1/2',
                  colapsado ? 'w-60 lg:bottom-0 lg:left-full lg:translate-x-3' : 'w-full'
                )}
              >
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-sm font-black text-white" aria-hidden>
                    {(profile?.nombre || profile?.email || 'U').slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-slate-900">
                      {profile?.nombre || 'Sin nombre'}
                    </span>
                    <span className="block truncate text-xs text-slate-500">{profile?.email}</span>
                  </span>
                </div>
                <div className="border-t border-slate-100">
                  <Link
                    to="/perfil"
                    role="menuitem"
                    onClick={() => setCuentaAbierta(false)}
                    className="flex items-center gap-3 px-4 py-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    <Settings className="h-4 w-4 text-slate-400" />
                    Configuración
                  </Link>
                </div>
                <div className="border-t border-slate-100">
                  {/* El mismo interruptor del modo de evaluación: una pieza,
                      dos menús. */}
                  <TemaInterruptor className="px-4" />
                </div>
                <div className="border-t border-slate-100">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void signOut()}
                    className="flex w-full items-center gap-3 px-4 py-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    <LogOut className="h-4 w-4 text-slate-400" />
                    Cerrar sesión
                  </button>
                </div>
              </div>
            ) : null}
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={cuentaAbierta}
              aria-label="Mi cuenta"
              title="Mi cuenta"
              onClick={() => setCuentaAbierta((v) => !v)}
              className={cn(
                // `items-center justify-center` y no `place-items-center`: éste
                // sólo centra en grid y el botón es flex, así que la inicial
                // se iba pegada al borde izquierdo de la pastilla.
                'hidden h-10 w-10 items-center justify-center rounded-2xl bg-primary text-sm font-black text-white transition-colors hover:bg-primary-700',
                colapsado && 'lg:flex'
              )}
            >
              <span aria-hidden>{(profile?.nombre || profile?.email || 'U').slice(0, 1).toUpperCase()}</span>
            </button>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={cuentaAbierta}
              aria-label="Mi cuenta"
              title="Mi cuenta"
              onClick={() => setCuentaAbierta((v) => !v)}
              className={cn(
                'flex w-full items-center justify-center rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900',
                colapsado && 'lg:hidden'
              )}
            >
              <span className="truncate">{profile?.nombre || profile?.email}</span>
            </button>
          </div>
        </div>
      </aside>

      {abierto ? <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" /> : null}

      <span
        className={cn(
          'pointer-events-none fixed left-[4.5rem] z-[60] flex -translate-y-1/2 items-center',
          colapsado && tip ? 'opacity-100' : 'opacity-0'
        )}
        style={{ top: tip?.top ?? 0 }}
      >
        <span aria-hidden className="h-0 w-0 border-y-[5px] border-r-[6px] border-y-transparent border-r-primary" />
        <span className="whitespace-nowrap rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg">
          {tip?.label}
        </span>
      </span>

      {/* Sin transición de padding: reacomodar el alto entero de la ventana por
          cuadro era lo que hacía pesada la apertura de la barra. En el teléfono
          no hay margen: el cajón se superpone. */}
      <div className={cn(colapsado ? 'lg:pl-20' : 'lg:pl-72')}>
        <div className="sticky top-0 z-20 bg-white">
          <header className="flex min-h-16 flex-wrap items-center gap-1 border-b border-slate-200 bg-white px-4 py-2.5">
          <button
            onClick={() => {
              setColapsado((c) => {
                localStorage.setItem('evaluxor:menu_lateral_cerrado', c ? '0' : '1')
                return !c
              })
            }}
            title={colapsado ? 'Mostrar menú completo' : 'Compactar menú'}
            className="hidden h-10 w-10 place-items-center rounded-full text-primary hover:bg-primary-50 lg:grid"
          >
            {colapsado ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
          <button onClick={() => setAbierto(true)} className="grid h-10 w-10 place-items-center rounded-full text-primary hover:bg-primary-50 lg:hidden">
            <Menu className="h-6 w-6" />
          </button>
          {tituloVista ? (
            <div className="min-w-0">
              <h1 className="truncate text-base font-extrabold leading-tight text-primary-900">{tituloVista.titulo}</h1>
              <p className="truncate text-xs leading-tight text-slate-500">{tituloVista.subtitulo}</p>
            </div>
          ) : <div className="text-primary font-extrabold lg:hidden">EvaLuxor</div>}
          {/* ZONA CENTRAL: acá se cuelga por portal el filtro de rango del
              dashboard de Acuerdos (PortalCabecera con destino
              "centro-cabecera"). Con `grow shrink basis-auto` su ancho es el
              de SU CONTENIDO — 0 cuando está vacía, así que las acciones
              siguen pegadas a la derecha como siempre—, crece para centrar
              el contenido entre el título y las acciones, y en pantallas
              angostas el header envuelve a una segunda línea en vez de
              desbordar con scroll horizontal. */}
          <div id="centro-cabecera" className="flex grow shrink basis-auto flex-wrap items-center justify-center px-2" />
          {/* Acciones de la vista, a la derecha: «Filtros» (sólo en el
              dashboard) y el hueco al que cada página se cuelga sus botones
              por portal —el Historial el de aperturar, Unidades el selector
              de pestañas y «+ Nueva». `min-w-0 flex-wrap`: en pantallas
              angostas se acomoda en varias líneas en vez de desbordar. */}
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            {esDashboard ? (
              <button
                type="button"
                onClick={alternarFiltros}
                aria-expanded={filtrosAbiertos}
                aria-controls="dashboard-filters-panel"
                className={cn('inline-flex h-10 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors', filtrosAbiertos ? 'border-primary bg-primary-50 text-primary-800' : 'border-slate-200 text-slate-600 hover:border-primary-300 hover:bg-primary-50 hover:text-primary')}
              >
                <SlidersHorizontal className="h-4 w-4" />
                Filtros
              </button>
            ) : null}
            <div id="acciones-vista" className="flex min-w-0 flex-wrap items-center gap-2" />
          </div>
        </header>
        {esDashboard ? (
          <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', filtrosAbiertos ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
            {/* El panel de filtros es de las vistas del dashboard: mismo gris
                que su `<main>` (ver CLASE_CONTENEDOR_DASHBOARD en diseno.ts). */}
            <div className="min-h-0 overflow-hidden border-b border-slate-200 bg-slate-100">
              <div id="dashboard-filters-panel" />
            </div>
          </div>
        ) : null}
        </div>
        {pathname === '/dashboard' || pathname.startsWith('/dashboard/modulo/') ? (
          <BarraKpis ancho={anchoTotal} />
        ) : null}
        <SyncBanner />
        <main className={cn('px-4 py-6 lg:px-8', !anchoTotal && 'mx-auto max-w-7xl')}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}