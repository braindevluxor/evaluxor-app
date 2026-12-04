import { useState, useEffect, useMemo, useRef, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PortalCabecera } from '../../components/PortalCabecera';
import { esEquipoDev, gestionaMetricasDev } from '../../lib/roles';
import {
  listarTicketsHelpdesk,
  listarMensajesHelpdesk,
  crearTicketHelpdesk,
  borrarTicketHelpdesk,
  listarSubcategorias,
  agregarSubcategoria,
  type SubcategoriaHelpdesk,
  enviarMensajeHelpdesk,
  actualizarTicketHelpdesk,
  listarCandidatosHelpdesk,
  type TicketHelpdesk,
  type MensajeHelpdesk,
  type TecnicoHelpdesk,
  type EstadoHelpdesk,
  type PrioridadHelpdesk,
} from '../../lib/data/helpdesk';
import { Proyectos } from './Proyectos';
import {
  agregarHito,
  alternarHito,
  borrarHito,
  borrarProyecto,
  crearProyecto,
  editarProyecto,
  listarProyectos,
  responsablesDev,
  type DatosProyecto,
  type Proyecto,
} from '../../lib/data/devproyectos';
import { sucursalesPublicas } from '../../lib/data/menuSucursal';
import {
  Store,
  Plus,
  Search,
  Send,
  UserCheck,
  Clock,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  Building2,
  Wrench,
  Monitor,
  Wifi,
  Printer,
  KeyRound,
  ChevronRight,
  ChevronDown,
  Paperclip,
  Lock,
  Sparkles,
  Inbox,
  ArrowLeft,
  TrendingUp,
  Users,
  Flame,
  BarChart3,
  X,
  Trash2,
  Loader2,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

// ============================================================================
// CATÁLOGOS DE LA PANTALLA (categorías y prioridades)
// ============================================================================



/**
 * Las TRES categorías del tablero Dev. Las viejas (POS, redes, impresoras…)
 * no se ofrecen más, pero SIGUEN VÁLIDAS en la base para el histórico —
 * el check de `categoria` las conserva (ver `helpdesk_ticket_categoria_check`).
 */
const CATEGORIES = [
  'Credenciales y permisos',
  'Reportes y descargas',
  'Mejoras y funciones',
];

const PRIORITIES = ['Baja', 'Media', 'Alta', 'Crítica'];
const STATUSES = ['Abierto', 'En Progreso', 'Resuelto', 'Cerrado'];

/**
 * La vista que corresponde a la RUTA: las tres vistas de Métricas Dev son
 * el submenú del lateral (Dashboard, Proyectos y Casos), así que manda la
 * dirección y no un botón interno. El DETALLE del caso es estado propio de
 * la vista de Casos (se abre con un clic y vuelve con «Atrás»).
 */
function vistaDeRutaAyuda(ruta: string): 'dashboard' | 'proyectos' | 'tickets' {
  if (ruta.endsWith('/proyectos')) return 'proyectos';
  if (ruta.endsWith('/casos')) return 'tickets';
  return 'dashboard';
}

/**
 * El caso coincide con la SELECCIÓN de sucursales (vacío = TODAS): con
 * selección, el caso tiene que tocar alguna de las elegidas —los casos
 * INTERNOS (sin sucursal) sólo si se pidió «Sin sucursal»—.
 */
function coincideSucursales(ticket: TicketHelpdesk, filtro: string[]): boolean {
  if (filtro.length === 0) return true;
  if (ticket.sucursalesNombres.length === 0) return filtro.includes('');
  return ticket.sucursalesNombres.some((s) => filtro.includes(s));
}

/**
 * Filtro de sucursales MÚLTIPLE (el de la barra de la consola): una
 * casilla por tienda + «Sin sucursal» (los casos internos), con «Todas»
 * para limpiar. El botón resume: «Todas las sucursales» o «n
 * seleccionadas». Estado vacío = TODAS.
 */
function FiltroSucursales({
  sucursales,
  seleccion,
  onCambio,
}: {
  sucursales: string[];
  seleccion: string[];
  onCambio: (s: string[]) => void;
}) {
  const todas = seleccion.length === 0;
  const alternar = (v: string) =>
    onCambio(seleccion.includes(v) ? seleccion.filter((x) => x !== v) : [...seleccion, v]);
  return (
    <details className="relative">
      <summary
        className="inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        aria-label="Filtrar por sucursales"
      >
        <Store className="h-4 w-4 shrink-0 text-primary-700" />
        {todas ? 'Todas las sucursales' : `${seleccion.length} seleccionadas`}
        <ChevronDown className="h-3.5 w-3.5" />
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
        <button
          type="button"
          onClick={() => onCambio([])}
          className="w-full rounded-lg px-2 py-1.5 text-left text-xs font-bold text-primary-700 hover:bg-primary-50"
        >
          Todas (limpiar)
        </button>
        <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          <input
            type="checkbox"
            checked={seleccion.includes('')}
            onChange={() => alternar('')}
            className="h-4 w-4 rounded accent-primary"
          />
          Sin sucursal (casos internos)
        </label>
        <div className="my-1 border-t border-slate-100" />
        <div className="max-h-56 overflow-y-auto">
          {sucursales.map((s) => (
            <label
              key={s}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <input
                type="checkbox"
                checked={seleccion.includes(s)}
                onChange={() => alternar(s)}
                className="h-4 w-4 rounded accent-primary"
              />
              <span className="truncate">{s}</span>
            </label>
          ))}
        </div>
      </div>
    </details>
  );
}

// ============================================================================
// DATOS INICIALES REALISTAS DE CASOS (TICKETS)
// ============================================================================


// ============================================================================
// UTILIDADES VISUALES DE ESTADOS, PRIORIDADES Y CATEGORÍAS
// ============================================================================

function getStatusStyle(status: string) {
  switch (status) {
    case 'Abierto':
      return 'bg-primary-50 text-primary-700 border-primary-200';
    case 'En Progreso':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'Resuelto':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Cerrado':
      return 'bg-slate-100 text-slate-600 border-slate-300';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function getStatusDot(status: string): string {
  switch (status) {
    case 'Abierto':
      return 'bg-primary-500';
    case 'En Progreso':
      return 'bg-amber-500 animate-pulse';
    case 'Resuelto':
      return 'bg-emerald-500';
    case 'Cerrado':
      return 'bg-slate-500';
    default:
      return 'bg-slate-500';
  }
}

function getPriorityStyle(priority: string) {
  switch (priority) {
    case 'Crítica':
      return 'bg-rose-50 text-rose-700 border-rose-200 font-semibold';
    case 'Alta':
      return 'bg-orange-50 text-orange-700 border-orange-200 font-semibold';
    case 'Media':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Baja':
      return 'bg-slate-100 text-slate-600 border-slate-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

function getCategoryIcon(category: string) {
  switch (category) {
    // Las TRES categorías del tablero Dev…
    case 'Credenciales y permisos':
      return <KeyRound className="w-3.5 h-3.5" />;
    case 'Reportes y descargas':
      return <Printer className="w-3.5 h-3.5" />;
    case 'Mejoras y funciones':
      return <Wrench className="w-3.5 h-3.5" />;
    // …y las VIEJAS, sólo para el histórico de los casos ya creados (ya no
    // se ofrecen en el formulario, pero siguen válidas en la base).
    case 'Punto de Venta (POS)':
      return <Monitor className="w-3.5 h-3.5" />;
    case 'Redes y Wi-Fi':
      return <Wifi className="w-3.5 h-3.5" />;
    case 'Impresoras y Etiquetadoras':
      return <Printer className="w-3.5 h-3.5" />;
    case 'Sistema / ERP':
      return <Wrench className="w-3.5 h-3.5" />;
    case 'Accesos y Cuentas':
      return <KeyRound className="w-3.5 h-3.5" />;
    default:
      return <Building2 className="w-3.5 h-3.5" />;
  }
}

function formatTimeNow(): string {
  const now = new Date();
  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ============================================================================
// COMPONENTE PRINCIPAL DE LA APLICACIÓN
// ============================================================================

export function HelpdeskPage() {
  // El rol SALE DE LA SESIÓN: la vista es del EQUIPO —Líder o
  // DEVELOPER—, la misma cerradura que `es_equipo_dev()` en RLS y
  // la que arma el menú; el resto ni llega (RequireRol).
  const { profile } = useAuth();
  const rol = profile?.rol ?? 'SIN_ROL';
  const role = esEquipoDev(rol) ? 'it' : 'branch';
  /** Sólo Líder o DEVELOPER arman el equipo del caso y reparten. */
  const puedeAdministrarTecnicos = gestionaMetricasDev(rol);
  /**
   * El Gerente de Sucursal sólo mira lo SUYO: sus estadísticas no deben
   * mezclar las de las demás tiendas, así que su dashboard se acota a su
   * sucursal — y el gráfico «por sucursal» (que sólo tendría una curva)
   * no se muestra.
   */
  const esGerenteSucursal = rol === 'GERENTE_S';

  // Vista activa: 'dashboard' | 'tickets' | 'detail'
  const [activeView, setActiveView] = useState<'dashboard' | 'proyectos' | 'tickets' | 'detail'>(() =>
    vistaDeRutaAyuda(window.location.pathname)
  );
  const [previousView, setPreviousView] = useState<'dashboard' | 'proyectos' | 'tickets'>('tickets');
  // LA RUTA manda las tres vistas (el submenú «Métricas Dev»): al cambiar
  // de sección se sale del detalle si estaba abierto.
  const ubicacion = useLocation();
  useEffect(() => {
    setActiveView(vistaDeRutaAyuda(ubicacion.pathname));
  }, [ubicacion.pathname]);

  // Los casos: se cargan de la base al abrir la pantalla (vacía mientras).
  const [tickets, setTickets] = useState<TicketHelpdesk[]>([]);
  const [cargandoCasos, setCargandoCasos] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  /** El caso esperando confirmación de borrado (DOS toques: es para siempre). */
  const [confirmarBorrar, setConfirmarBorrar] = useState<string | null>(null);

  // Sucursales reales (la RPC pública de la carta).
  const [sucursales, setSucursales] = useState<{ id: string; nombre: string }[]>([]);
  /** La LISTA DE ASIGNACIÓN: los usuarios con rol DEVELOPER (ver data layer). */
  const [candidatos, setCandidatos] = useState<TecnicoHelpdesk[]>([]);

  // Filtros de la vista de casos
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('Todos');
  const [priorityFilter, setPriorityFilter] = useState('Todas');
  /** Las sucursales del FILTRO (una, varias, «sin sucursal»); vacío = TODAS. */
  const [sucursalesFiltro, setSucursalesFiltro] = useState<string[]>([]);
  const [techFilter, setTechFilter] = useState('Todos');

  // Modal de creación de nuevo caso
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  /** Las sucursales del caso nuevo: UNA, VARIAS, TODAS o NINGUNA. */
  const [newSucursales, setNewSucursales] = useState<string[]>([]);
  const [newReporter, setNewReporter] = useState('');
  const [newCategory, setNewCategory] = useState(CATEGORIES[0]);
  /** La subcategoría elegida ('' = sin subcategoría) y el texto para CREAR. */
  const [newSubcategoriaId, setNewSubcategoriaId] = useState('');
  const [nuevaSubcategoria, setNuevaSubcategoria] = useState('');
  const [subcategorias, setSubcategorias] = useState<SubcategoriaHelpdesk[]>([]);
  const [newPriority, setNewPriority] = useState('Media');
  const [newAssignTo, setNewAssignTo] = useState('');
  /** El proyecto al que cuelga la solicitud (opcional, '' = sin proyecto). */
  const [newProyecto, setNewProyecto] = useState('');
  /** Los PROYECTOS del tablero y el selector de responsable (pestaña Proyectos). */
  const [proyectos, setProyectos] = useState<Proyecto[]>([]);
  const [responsables, setResponsables] = useState<{ id: string; nombre: string }[]>([]);

  // Estado del COMENTARIO en el detalle del caso
  const [comentarioInput, setComentarioInput] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [simulatedAttachment, setSimulatedAttachment] = useState('');

  // Notificación toast discreta
  const [toast, setToast] = useState<string | null>(null);

  const comentarioEndRef = useRef<HTMLDivElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  // La carga inicial, con cada cosa POR SEPARADO: si una petición falla,
  // las otras siguen (un caso roto no puede dejar el selector de sucursales
  // vacío ni la pantalla en blanco), y el aviso dice CUÁL falló.
  useEffect(() => {
    let vivo = true;
    const aviso = (que: string, e: unknown) => {
      if (!vivo) return;
      // El error de Supabase NO es una instancia de Error: es un objeto
      // { message, code, hint }. Sin esto el aviso diría "[object Object]".
      const detalle =
        e instanceof Error
          ? e.message
          : e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string'
            ? (e as { message: string }).message
            : JSON.stringify(e);
      showToast(`${que} — ${detalle}`);
    };

    // 1) Sucursales: la RPC pública, que es la que usa la carta y no
    //    depende de ninguna tabla nueva. Va primero porque es lo que llena
    //    el selector del «Nuevo Caso».
    void (async () => {
      try {
        const suc = await sucursalesPublicas();
        if (!vivo) return;
        setSucursales(suc);
        // El modal nace con la SUCURSAL DEL QUE REPORTA (la del perfil):
        // así no se cuelga un caso en la sucursal equivocada. Las demás
        // quedan disponibles para agregar (una, varias o todas).
        const mia = suc.find((s) => s.id === profile?.sucursal_id);
        setNewSucursales((actual) => actual.length ? actual : mia ? [mia.nombre] : []);
        setNewReporter((actual) => actual || profile?.nombre || '');
      } catch (e) {
        aviso('No se pudieron cargar las sucursales', e);
      }
    })();

    // 2) Los casos: de acá depende sólo el spinner de la lista.
    void (async () => {
      try {
        const casos = await listarTicketsHelpdesk();
        if (vivo) setTickets(casos);
      } catch (e) {
        aviso('No se pudieron cargar los casos', e);
      } finally {
        if (vivo) setCargandoCasos(false);
      }
    })();

    // 3) La LISTA DE ASIGNACIÓN: los usuarios con rol DEVELOPER. De acá salen
    //    los selectores de «Responsable» y los filtros por responsable.
    void (async () => {
      try {
        const cand = await listarCandidatosHelpdesk();
        if (vivo) setCandidatos(cand);
      } catch (e) {
        aviso('No se pudo cargar la lista de Devs', e);
      }
    })();

    // 4) El CATÁLOGO DE SUBCATEGORÍAS: alimenta el selector del modal de
    //    alta y el atajo para crear una nueva.
    void (async () => {
      try {
        const sub = await listarSubcategorias();
        if (vivo) setSubcategorias(sub);
      } catch (e) {
        aviso('No se pudieron cargar las subcategorías', e);
      }
    })();

    // 5) Los PROYECTOS y el selector de responsable (submenú Proyectos).
    void (async () => {
      try {
        const [proy, resp] = await Promise.all([listarProyectos(), responsablesDev()]);
        if (!vivo) return;
        setProyectos(proy);
        setResponsables(resp);
      } catch (e) {
        aviso('No se pudieron cargar los proyectos', e);
      }
    })();

    return () => {
      vivo = false;
    };
  }, [profile?.nombre, profile?.sucursal_id]);

  /**
   * Quiénes pueden APARECER como dueño de un caso: la LISTA DE ASIGNACIÓN
   * (usuarios con rol DEVELOPER) — sirve para los filtros, la carga por
   * responsable y para buscar quién está asignado.
   *
   * El «equipo de guardia» que se declaraba antes YA NO EXISTE: son dos
   * personas que siempre están activas con el rol DEVELOPER, así que no
   * hace falta registrar a nadie para poder asignarle un caso.
   */
  const atendedores = useMemo(() => candidatos, [candidatos]);

  // Sucursales como lista de nombres: lo que usan los selects y el
  // gráfico de distribución (antes era el array fijo de maqueta).
  const sucursalesNombres = useMemo(() => sucursales.map((s) => s.nombre), [sucursales]);

  /**
   * LA SUCURSAL DEL USUARIO: la de su perfil.
   *
   * Con ella, el alta de un caso queda PEGADA a la tienda de quien reporta
   * —se muestra como dato, no como selector—, así nadie cuelga un caso en
   * una sucursal que no es la suya. Sin sucursal en el perfil (el Líder de
   * oficina, p. ej.) el selector sigue disponible, porque no hay de dónde
   * tomarla.
   */
  const sucursalPropia = useMemo(
    () => sucursales.find((s) => s.id === profile?.sucursal_id)?.nombre ?? '',
    [sucursales, profile?.sucursal_id]
  );
  const sucursalBloqueada = Boolean(sucursalPropia);

  // Ticket seleccionado actualmente
  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  // Auto-scroll de los comentarios al recibir o enviar uno en el detalle
  useEffect(() => {
    if (activeView === 'detail') {
      comentarioEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [selectedTicket?.messages?.length, selectedTicketId, activeView]);

  // Lista filtrada de casos para la vista de Casos / Tickets
  const filteredTickets = useMemo(() => {
    return tickets.filter((ticket) => {
      // SUCURSALES: vacío = TODAS; con selección, el caso tiene que tocar
      // alguna de las elegidas —los internos sólo si se pidió «Sin
      // sucursal»—.
      if (!coincideSucursales(ticket, sucursalesFiltro)) return false;
      if (statusFilter !== 'Todos' && ticket.status !== statusFilter) {
        return false;
      }
      if (priorityFilter !== 'Todas' && ticket.priority !== priorityFilter) {
        return false;
      }
      if (role === 'it' && techFilter !== 'Todos') {
        if (techFilter === 'unassigned' && ticket.assignedTo !== null) return false;
        if (techFilter !== 'unassigned' && ticket.assignedTo !== techFilter) return false;
      }
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const matchId = ticket.id.toLowerCase().includes(q);
        const matchTitle = ticket.title.toLowerCase().includes(q);
        const matchBranch = ticket.branch.toLowerCase().includes(q);
        const matchDesc = ticket.description.toLowerCase().includes(q);
        if (!matchId && !matchTitle && !matchBranch && !matchDesc) return false;
      }
      return true;
    });
  }, [
    tickets,
    role,
    sucursalesFiltro,
    statusFilter,
    priorityFilter,
    techFilter,
    searchQuery,
  ]);

  /**
   * Los casos con los que se calcula el DASHBOARD.
   *
   * Para el Gerente de Sucursal son los de SU tienda (o ninguno, si su
   * perfil no tiene sucursal cargada): el KPI, la categoría, la carga por
   * responsable y las urgencias no pueden contar lo de las demás. Para el
   * equipo Dev son TODOS.
   */
  const ticketsDelDashboard = useMemo(
    () => (esGerenteSucursal ? tickets.filter((t) => t.branch === sucursalPropia) : tickets),
    [tickets, esGerenteSucursal, sucursalPropia]
  );

  // Métricas ejecutivas del Dashboard
  const stats = useMemo(() => {
    const total = ticketsDelDashboard.length;
    const open = ticketsDelDashboard.filter((t) => t.status === 'Abierto').length;
    const inProgress = ticketsDelDashboard.filter((t) => t.status === 'En Progreso').length;
    const resolved = ticketsDelDashboard.filter(
      (t) => t.status === 'Resuelto' || t.status === 'Cerrado'
    ).length;
    const critical = ticketsDelDashboard.filter(
      (t) =>
        (t.priority === 'Crítica' || t.priority === 'Alta') &&
        t.status !== 'Resuelto' &&
        t.status !== 'Cerrado'
    ).length;

    const resolvedWithTime = ticketsDelDashboard.filter(
      (t) => typeof t.resolutionMinutes === 'number' && t.resolutionMinutes > 0
    );
    const avgMinutes =
      resolvedWithTime.length > 0
        ? Math.round(
            resolvedWithTime.reduce((acc, item) => acc + (item.resolutionMinutes ?? 0), 0) /
              resolvedWithTime.length
          )
        : 78;

    const avgResolution =
      avgMinutes >= 60
        ? `${(avgMinutes / 60).toFixed(1)}h`
        : `${avgMinutes} min`;

    return { total, open, inProgress, resolved, critical, avgResolution };
  }, [ticketsDelDashboard]);

  // Incidencias por sucursal para las DOS CURVAS del Dashboard: el total
  // histórico y los que siguen activos. Para el Gerente de Sucursal no se
  // pinta (su dashboard es de SU tienda y esto sólo tendría una curva).
  const branchDistribution = useMemo(() => {
    return sucursalesNombres.map((branch) => {
      const branchTickets = ticketsDelDashboard.filter((t) => t.branch === branch);
      const activeCount = branchTickets.filter(
        (t) => t.status === 'Abierto' || t.status === 'En Progreso'
      ).length;
      return {
        branch,
        total: branchTickets.length,
        active: activeCount,
      };
    }).sort((a, b) => b.total - a.total);
  }, [ticketsDelDashboard, sucursalesNombres]);

  // Distribución por categoría para el Dashboard
  const categoryDistribution = useMemo(() => {
    return CATEGORIES.map((cat) => ({
      name: cat,
      count: ticketsDelDashboard.filter((t) => t.category === cat).length,
    })).sort((a, b) => b.count - a.count);
  }, [ticketsDelDashboard]);

  // Carga de trabajo por responsable para el Dashboard
  const techWorkload = useMemo(() => {
    return atendedores.map((tech) => {
      const assigned = ticketsDelDashboard.filter((t) => t.assignedTo === tech.id);
      const activeCount = assigned.filter(
        (t) => t.status === 'Abierto' || t.status === 'En Progreso'
      ).length;
      const resolvedCount = assigned.filter(
        (t) => t.status === 'Resuelto' || t.status === 'Cerrado'
      ).length;
      return {
        ...tech,
        activeCount,
        resolvedCount,
        totalAssigned: assigned.length,
      };
    });
  }, [ticketsDelDashboard, atendedores]);

  // Casos urgentes o recientes para vista rápida en el Dashboard
  const urgentRecentTickets = useMemo(() => {
    const priorityRank = { Crítica: 4, Alta: 3, Media: 2, Baja: 1 };
    return [...ticketsDelDashboard]
      .sort((a, b) => {
        const aOpen = a.status !== 'Resuelto' && a.status !== 'Cerrado' ? 1 : 0;
        const bOpen = b.status !== 'Resuelto' && b.status !== 'Cerrado' ? 1 : 0;
        if (aOpen !== bOpen) return bOpen - aOpen;
        return (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0);
      })
      .slice(0, 4);
  }, [ticketsDelDashboard]);

  // ==========================================================================
  // ACCIONES DE NAVEGACIÓN Y GESTIÓN DE CASOS
  // ==========================================================================

  /**
   * ELIMINA el caso para siempre —sus mensajes caen en cascada—, con DOS
   * toques para no borrar por accidente. Lo permite la RLS `for all` del
   * equipo; si era el caso abierto, se vuelve a la lista.
   */
  const handleBorrar = async (codigo: string) => {
    setConfirmarBorrar(null);
    try {
      await borrarTicketHelpdesk(codigo);
      setTickets((prev) => prev.filter((t) => t.id !== codigo));
      if (selectedTicketId === codigo) {
        setSelectedTicketId(null);
        setActiveView(previousView || 'tickets');
      }
      showToast(`Caso ${codigo} eliminado`);
    } catch {
      showToast('No se pudo eliminar el caso.');
    }
  };

  /**
   * PROYECTOS: cada acción recarga la pestaña entera (son pocas filas y
   * así el avance de los hitos siempre se ve fresco).
   */
  const recargarProyectos = async () => {
    try {
      setProyectos(await listarProyectos());
    } catch {
      showToast('No se pudieron recargar los proyectos.');
    }
  };

  const onCrearProyecto = async (datos: DatosProyecto): Promise<string> => {
    const codigo = await crearProyecto(datos);
    await recargarProyectos();
    return codigo;
  };

  const onEditarProyecto = async (codigo: string, datos: Omit<DatosProyecto, 'hitos'>) => {
    await editarProyecto(codigo, datos);
    await recargarProyectos();
  };

  const onBorrarProyecto = async (codigo: string) => {
    await borrarProyecto(codigo);
    await recargarProyectos();
  };

  const onAgregarHito = async (proyecto: string, nombre: string, orden: number) => {
    await agregarHito(proyecto, nombre, orden);
    await recargarProyectos();
  };

  const onAlternarHito = async (id: string, listo: boolean) => {
    await alternarHito(id, listo);
    await recargarProyectos();
  };

  const onBorrarHito = async (id: string) => {
    await borrarHito(id);
    await recargarProyectos();
  };

  // Abrir el caso: primero los comentarios (lo que más tarda), después
  // la vista — así nunca se ve un detalle sin su conversación.
  const handleOpenTicketDetail = async (ticketId: string) => {
    setPreviousView(activeView === 'detail' ? 'tickets' : activeView);
    setSelectedTicketId(ticketId);
    setConfirmarBorrar(null);
    setIsInternalNote(false);
    setSimulatedAttachment('');
    setActiveView('detail');
    try {
      const mensajes = await listarMensajesHelpdesk(ticketId);
      setTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, messages: mensajes } : t)));
    } catch {
      showToast('No se pudo cargar la conversación del caso.');
    }
  };


  const handleBackFromDetail = () => {
    setActiveView(previousView || 'tickets');
  };


  // Crear un nuevo ticket desde una sucursal: el caso con su primer
  // mensaje (la descripción) y, si al crear ya se eligió responsable, con
  // la asignación inicial — el mismo flujo de la maqueta, ahora persistido.
  const handleCreateTicket = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDescription.trim()) return;

    // Las sucursales del caso: UNA, VARIAS, TODAS o NINGUNA (vacío =
    // interno). Con perfil de sucursal, la única posible es la propia.
    const elegidas = sucursalBloqueada ? [sucursalPropia] : newSucursales;
    const listaSucursales = elegidas
      .map((nombre) => ({ nombre, id: sucursales.find((s) => s.nombre === nombre)?.id ?? null }))
      .filter((s) => s.nombre);
    const nombreSucursal = listaSucursales[0]?.nombre ?? '';
    const reporter =
      newReporter.trim() ||
      `Encargado ${(nombreSucursal || 'Equipo Dev').replace('Sucursal ', '')}`;
    const assignedTech =
      puedeAdministrarTecnicos && newAssignTo
        ? atendedores.find((t) => t.id === newAssignTo) ?? null
        : null;

    // La SUBCATEGORÍA: si tipearon una nueva, primero se crea en el
    // catálogo (mismo criterio de categoría) y se usa recién creada.
    let subcategoria = subcategorias.find((s) => s.id === newSubcategoriaId) ?? null;
    const textoNueva = nuevaSubcategoria.trim();
    try {
      if (textoNueva) subcategoria = await agregarSubcategoria(newCategory, textoNueva);
    } catch {
      showToast(`Ya existe «${textoNueva}» en ${newCategory}; se usa la existente.`);
      subcategoria = subcategorias.find(
        (s) => s.categoria === newCategory && s.nombre.toLowerCase() === textoNueva.toLowerCase()
      ) ?? null;
    }

    try {
      const creado = await crearTicketHelpdesk({
        titulo: newTitle.trim(),
        descripcion: newDescription.trim(),
        sucursalId: listaSucursales[0]?.id ?? null,
        sucursalNombre: nombreSucursal,
        sucursalesIds: listaSucursales.map((s) => s.id).filter((id): id is string => Boolean(id)),
        sucursalesNombres: listaSucursales.map((s) => s.nombre),
        reporterName: reporter,
        categoria: newCategory,
        subcategoriaId: subcategoria?.id ?? null,
        subcategoriaNombre: subcategoria?.nombre ?? '',
        prioridad: newPriority as PrioridadHelpdesk,
        proyectoId: newProyecto || null,
      });
      setTickets((prev) => [creado, ...prev]);
      setSelectedTicketId(creado.id);

      if (assignedTech) {
        const sysText = `Caso asignado a ${assignedTech.name} al momento de su creación.`;
        await actualizarTicketHelpdesk(
          creado.id,
          {
            estado: 'En Progreso',
            devsAsignados: assignedTech.usuarioId ? [assignedTech.usuarioId] : [],
            tecnicoDni: assignedTech.usuarioId ? null : assignedTech.dni,
            tecnicoUsuario: assignedTech.usuarioId ?? null,
            tecnicoNombre: assignedTech.name
          },
          sysText
        );
        setTickets((prev) =>
          prev.map((t) =>
            t.id === creado.id
              ? {
                  ...t,
                  status: 'En Progreso',
                  assignedTo: assignedTech.id,
                  devsAsignados: assignedTech.usuarioId ? [assignedTech.usuarioId] : [],
                  messages: [
                    ...t.messages,
                    {
                      id: `m-sys-${Date.now()}`,
                      senderType: 'system',
                      senderName: 'Sistema HelpDesk',
                      text: sysText,
                      timestamp: formatTimeNow(),
                    },
                  ],
                }
              : t
          )
        );
      }

      setNewTitle('');
      setNewDescription('');
      setNewSucursales([]);
      setNewSubcategoriaId('');
      setNuevaSubcategoria('');
      setNewReporter('');
      setNewAssignTo('');
      setNewProyecto('');
      setIsCreateModalOpen(false);
      setActiveView('detail');
      showToast(`Caso ${creado.id} creado`);
    } catch {
      showToast('No se pudo crear el caso. Revisá los datos e intentá de nuevo.');
    }
  };



  /**
   * EL EQUIPO DEL CASO: la LISTA de Devs que lo atienden (pueden ser los
   * DOS) y el RESPONSABLE de ellos. Reglas de la casa:
   *
   *  - con la lista vacía el caso queda SIN ASIGNAR;
   *  - con UNO, ese es el responsable (no hay nada que elegir);
   *  - con DOS o más, se escoge quién responde — si no se eligió, queda
   *    el primero;
   *  - el responsable siempre cierra DENTRO de la lista (lo exige el
   *    disparador de la base).
   *
   * Asignar un responsable a un caso Abierto lo pasa a «En Progreso»,
   * como siempre.
   */
  const handleEquipoDelCaso = async (
    ticketId: string,
    devs: string[],
    responsable: string | null
  ) => {
    if (!puedeAdministrarTecnicos) return;
    const actual = tickets.find((t) => t.id === ticketId);
    if (!actual) return;

    const lista = [...new Set(devs.filter(Boolean))];
    const resp =
      lista.length === 0
        ? null
        : responsable && lista.includes(responsable)
          ? responsable
          : lista[0];
    if (lista.join(',') === (actual.devsAsignados ?? []).join(',') && resp === actual.assignedTo)
      return;

    const nombreDe = (id: string) =>
      atendedores.find((t) => t.id === id)?.name ?? id;
    const nombreResp = resp ? nombreDe(resp) : null;
    const nextStatus = resp && actual.status === 'Abierto' ? 'En Progreso' : actual.status;
    const sysText =
      lista.length === 0
        ? 'Asignación removida; el caso queda sin Devs.'
        : `Devs del caso: ${lista.map(nombreDe).join(', ')}. Responsable: ${nombreResp}.${
            nextStatus !== actual.status ? ` Estado actualizado a "${nextStatus}".` : ''
          }`;

    const candidato = resp ? atendedores.find((t) => t.id === resp) ?? null : null;
    // Un caso viejo puede tener por responsable un DNI de la nómina que
    // no está en la lista de candidatos: se conserva tal cual.
    const dniViejo = resp && !candidato && /^\d+$/.test(resp) ? Number(resp) : null;
    const cambios = {
      ...(lista.length ? { devsAsignados: lista } : { devsAsignados: [] }),
      tecnicoDni: dniViejo,
      tecnicoUsuario: dniViejo ? null : resp,
      tecnicoNombre: candidato ? candidato.name : dniViejo != null ? undefined : null,
      ...(nextStatus !== actual.status ? { estado: nextStatus } : {}),
    };
    try {
      await actualizarTicketHelpdesk(ticketId, cambios, sysText);
    } catch {
      showToast('No se pudo guardar el equipo del caso.');
      return;
    }

    setTickets((prev) =>
      prev.map((t) =>
        t.id !== ticketId
          ? t
          : {
              ...t,
              assignedTo: resp,
              devsAsignados: lista,
              status: nextStatus,
              updatedAt: 'recién',
              messages: [
                ...t.messages,
                {
                  id: `m-eq-${Date.now()}`,
                  senderType: 'system' as const,
                  senderName: 'Sistema HelpDesk',
                  text: sysText,
                  timestamp: formatTimeNow(),
                },
              ],
            }
      )
    );
    showToast(
      lista.length === 0
        ? 'Caso sin asignar'
        : `Equipo: ${lista.map(nombreDe).join(', ')} — responsable ${nombreResp}`
    );
  };



  // Cambiar estado del ticket
  const handleStatusChange = async (ticketId: string, nextStatus: EstadoHelpdesk) => {
    const actual = tickets.find((t) => t.id === ticketId);
    if (!actual || actual.status === nextStatus) return;

    const sysText = `Estado del caso cambiado de "${actual.status}" a "${nextStatus}".`;
    const resolucion =
      (nextStatus === 'Resuelto' || nextStatus === 'Cerrado') && !actual.resolutionMinutes
        ? 45
        : actual.resolutionMinutes;
    try {
      await actualizarTicketHelpdesk(
        ticketId,
        { estado: nextStatus, resolucionMinutos: resolucion },
        sysText
      );
    } catch {
      showToast('No se pudo actualizar el estado.');
      return;
    }

    setTickets((prev) =>
      prev.map((t) =>
        t.id !== ticketId
          ? t
          : {
              ...t,
              status: nextStatus,
              resolutionMinutes: resolucion,
              updatedAt: 'recién',
              messages: [
                ...t.messages,
                {
                  id: `m-st-${Date.now()}`,
                  senderType: 'system',
                  senderName: 'Sistema HelpDesk',
                  text: sysText,
                  timestamp: formatTimeNow(),
                },
              ],
            }
      )
    );
    showToast(`Estado actualizado a "${nextStatus}"`);
  };



  // Cambiar prioridad del ticket
  const handlePriorityChange = async (ticketId: string, nextPriority: PrioridadHelpdesk) => {
    const actual = tickets.find((t) => t.id === ticketId);
    if (!actual || actual.priority === nextPriority) return;

    const sysText = `Prioridad ajustada a "${nextPriority}".`;
    try {
      await actualizarTicketHelpdesk(ticketId, { prioridad: nextPriority }, sysText);
    } catch {
      showToast('No se pudo actualizar la prioridad.');
      return;
    }

    setTickets((prev) =>
      prev.map((t) =>
        t.id !== ticketId
          ? t
          : {
              ...t,
              priority: nextPriority,
              updatedAt: 'recién',
              messages: [
                ...t.messages,
                {
                  id: `m-pr-${Date.now()}`,
                  senderType: 'system',
                  senderName: 'Sistema HelpDesk',
                  text: sysText,
                  timestamp: formatTimeNow(),
                },
              ],
            }
      )
    );
    showToast(`Prioridad: ${nextPriority}`);
  };



  // Publicar un COMENTARIO en el caso: lo escribe la sucursal ('branch')
  // o TI ('it', que además mueve el caso a "En Progreso" si estaba abierto
  // —el auto-move de la maqueta—).
  const handlePublicarComentario = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedTicket) return;
    if (!comentarioInput.trim() && !simulatedAttachment) return;

    const senderName =
      role === 'it'
        ? `${profile?.nombre ?? 'TI'} (TI)`
        : `${selectedTicket.reporterName} (${selectedTicket.branch})`;
    const finalText = simulatedAttachment
      ? `${comentarioInput.trim() ? `${comentarioInput.trim()}\n` : ''}[Adjunto: ${simulatedAttachment}]`
      : comentarioInput.trim();
    const esNotaInterna = role === 'it' && isInternalNote;
    const autoMove = role === 'it' && !isInternalNote && selectedTicket.status === 'Abierto';

    try {
      await enviarMensajeHelpdesk(selectedTicket.id, {
        senderType: role === 'it' ? 'it' : 'branch',
        senderName,
        text: finalText,
        isInternal: esNotaInterna,
        adjunto: simulatedAttachment || null,
        cambiarA: autoMove ? 'En Progreso' : undefined,
      });
    } catch {
      showToast('No se pudo publicar el comentario.');
      return;
    }

    const nuevo: MensajeHelpdesk = {
      id: `m-${Date.now()}`,
      senderType: role === 'it' ? 'it' : 'branch',
      senderName,
      text: finalText,
      timestamp: formatTimeNow(),
      isInternal: esNotaInterna || undefined,
    };
    const extra: MensajeHelpdesk[] = autoMove
      ? [
          {
            id: `m-auto-${Date.now()}`,
            senderType: 'system',
            senderName: 'Sistema HelpDesk',
            text: 'Estado actualizado automáticamente a "En Progreso" por respuesta del equipo Dev.',
            timestamp: formatTimeNow(),
          },
        ]
      : [];

    setTickets((prev) =>
      prev.map((t) =>
        t.id !== selectedTicket.id
          ? t
          : {
              ...t,
              status: autoMove ? 'En Progreso' : t.status,
              updatedAt: 'recién',
              messages: [...t.messages, nuevo, ...extra],
            }
      )
    );

    setComentarioInput('');
    setSimulatedAttachment('');
    setIsInternalNote(false);
  };


  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('Todos');
    setPriorityFilter('Todas');
    setSucursalesFiltro([]);
    setTechFilter('Todos');
  };

  const assignedTechOfSelected = selectedTicket
    ? atendedores.find((t) => t.id === selectedTicket.assignedTo)
    : null;

  return (
    <div className="space-y-6 text-slate-800 font-sans antialiased">
      {/* NOTIFICACIÓN TOAST FLOTANTE */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 bg-white text-slate-800 px-4 py-3 rounded-xl shadow-xl border border-slate-200 text-sm font-medium">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Las acciones de la vista viven en la BARRA de la consola
          (PortalCabecera): la navegación entre las tres vistas es el
          SUBMENÚ «Métricas Dev» del lateral (Dashboard, Proyectos y
          Casos) —una ruta para cada vista—, y acá quedan sólo el filtro
          y el alta. */}
      <PortalCabecera>

      {/* El filtro por sucursal MÚLTIPLE vive en la barra de filtros de
          la lista de casos (una, varias, todas o «sin sucursal»). */}

        <button
          type="button"
          onClick={() => setIsCreateModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-primary-700 cursor-pointer"
        >
          <Plus className="h-4 w-4 stroke-[2.5]" />
          <span>Reportar Caso</span>
        </button>
      </PortalCabecera>

      <div className="space-y-6">
        {/* ===================================================================== */}
        {/* VISTA 1: DASHBOARD EJECUTIVO DE MÉTRICAS Y ANALÍTICA                  */}
        {/* ===================================================================== */}
        {/* PESTAÑA PROYECTOS: el tablero de proyectos con sus hitos y sus
            casos vinculados —presentación aparte, en `Proyectos.tsx`. */}
        {activeView === 'proyectos' && (
          <Proyectos
            proyectos={proyectos}
            casos={tickets}
            responsables={responsables}
            onVerCaso={(codigo) => void handleOpenTicketDetail(codigo)}
            onCrear={onCrearProyecto}
            onEditar={onEditarProyecto}
            onBorrar={onBorrarProyecto}
            onAgregarHito={onAgregarHito}
            onAlternarHito={onAlternarHito}
            onBorrarHito={onBorrarHito}
            avisar={showToast}
          />
        )}
        {activeView === 'dashboard' && (
          <main className="space-y-6">
            <div className="max-w-[1500px] w-full mx-auto space-y-6">
              {/* El Gerente de Sucursal sólo cuenta lo SUYO: el aviso deja
                  claro de dónde salen los números de esta fila. */}
              {esGerenteSucursal ? (
                <p className="text-xs font-semibold text-slate-500">
                  Tus estadísticas: sólo los casos de{' '}
                  <span className="font-bold text-slate-700">
                    {sucursalPropia || 'tu sucursal'}
                  </span>
                  .
                </p>
              ) : null}

              {/* FILA DE TARJETAS KPI */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">Total Casos</span>
                    <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                      <BarChart3 className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="text-2xl font-extrabold text-slate-900">{stats.total}</p>
                  <p className="text-[11px] text-slate-500 mt-1">Histórico registrado</p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">Abiertos</span>
                    <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary-700 flex items-center justify-center">
                      <Inbox className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="text-2xl font-extrabold text-primary-700">{stats.open}</p>
                  <p className="text-[11px] text-slate-500 mt-1">Pendientes por tomar</p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">En Progreso</span>
                    <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="text-2xl font-extrabold text-amber-600">{stats.inProgress}</p>
                  <p className="text-[11px] text-slate-500 mt-1">Siendo atendidos</p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">Críticos / Altos</span>
                    <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
                      <Flame className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="text-2xl font-extrabold text-rose-600">{stats.critical}</p>
                  <p className="text-[11px] text-slate-500 mt-1">Atención urgente</p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">Resueltos</span>
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="text-2xl font-extrabold text-emerald-600">{stats.resolved}</p>
                  <p className="text-[11px] text-slate-500 mt-1">Solucionados con éxito</p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">Tiempo Promedio</span>
                    <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary-700 flex items-center justify-center">
                      <TrendingUp className="w-4 h-4" />
                    </div>
                  </div>
                  <p className="text-2xl font-extrabold text-slate-900">{stats.avgResolution}</p>
                  <p className="text-[11px] text-emerald-600 font-semibold mt-1">
                    SLA Objetivo: &lt; 2h
                  </p>
                </div>
              </section>

              {/* SIN «EQUIPO TI» POR DECLARAR: eran dos personas y SIEMPRE
                  están de guardia —con el rol DEVELOPER ya aparecen en la
                  lista de asignación—, así que no hace falta registrar a
                  nadie en `helpdesk_tecnico` desde la pantalla. */}

              {/* ANALÍTICA INTERMEDIA: INCIDENCIAS POR SUCURSAL (SÓLO SI NO
                  ES EL GERENTE DE UNA) Y POR CATEGORÍA */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* El gráfico COMPARA sucursales: para el Gerente de la suya
                    no dice nada —sólo tendría su curva—, así que no se pinta
                    y la categoría ocupa el ancho completo. */}
                {esGerenteSucursal ? null : (
                <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <h3 className="text-base font-bold text-slate-900">
                        Incidencias por Sucursal
                      </h3>
                      <span className="text-xs font-medium text-slate-500">
                        Activos vs Total histórico
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mb-5">
                      Distribución operativa de reportes generados por cada sede comercial
                    </p>

                    {/* DOS CURVAS por sucursal: el total histórico en azul
                        primario y los activos en ámbar (trazo punteado, para
                        distinguirla sin depender sólo del color). El orden del
                        eje es el de más casos a menos, igual que antes. */}
                    <div className="space-y-2">
                      <ResponsiveContainer width="100%" height={264}>
                        <LineChart
                          data={branchDistribution}
                          margin={{ top: 8, right: 12, left: -18, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis
                            dataKey="branch"
                            angle={-32}
                            textAnchor="end"
                            height={74}
                            interval={0}
                            tick={{ fontSize: 10, fontWeight: 600, fill: '#475569' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 10, fill: '#94a3b8' }}
                            axisLine={false}
                            tickLine={false}
                            width={34}
                          />
                          <Tooltip
                            cursor={{ stroke: '#facc15', strokeWidth: 2 }}
                            contentStyle={{
                              borderRadius: 12,
                              border: '1px solid #e2e8f0',
                              fontSize: 12,
                            }}
                          />
                          <Legend wrapperStyle={{ fontSize: 12, fontWeight: 700 }} />
                          <Line
                            type="monotone"
                            dataKey="total"
                            name="Total histórico"
                            stroke="#0b2545"
                            strokeWidth={3}
                            dot={{ r: 4, fill: '#facc15', stroke: '#0b2545', strokeWidth: 2 }}
                            activeDot={{ r: 6 }}
                          />
                          <Line
                            type="monotone"
                            dataKey="active"
                            name="Activos"
                            stroke="#f59e0b"
                            strokeWidth={3}
                            strokeDasharray="6 4"
                            dot={{ r: 4, fill: '#ffffff', stroke: '#f59e0b', strokeWidth: 2 }}
                            activeDot={{ r: 6 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                      <p className="text-[11px] text-slate-500">
                        Cada punto es una sucursal, de más casos a menos.
                      </p>
                    </div>
                  </div>
                </div>
                )}

                <div className={`${esGerenteSucursal ? 'lg:col-span-12' : 'lg:col-span-5'} bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-sm flex flex-col justify-between`}>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 mb-1">
                      Tickets por Categoría TI
                    </h3>
                    <p className="text-xs text-slate-500 mb-5">
                      Áreas técnicas con mayor demanda de soporte
                    </p>

                    <div className="space-y-3.5">
                      {categoryDistribution.map((cat) => {
                        const pct =
                          stats.total > 0 ? Math.round((cat.count / stats.total) * 100) : 0;
                        return (
                          <div
                            key={cat.name}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-white border border-slate-200/80 flex items-center justify-center text-slate-700 shrink-0 shadow-sm">
                                {getCategoryIcon(cat.name)}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-800 truncate">
                                  {cat.name}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {pct}% del volumen total
                                </p>
                              </div>
                            </div>
                            <span className="text-sm font-extrabold text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200/80">
                              {cat.count}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>

              {/* FILA INFERIOR: CARGA DE TRABAJO POR TÉCNICO + CASOS URGENTES */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        Carga por Especialista TI
                      </h3>
                      <p className="text-xs text-slate-500">
                        Tickets activos asignados actualmente
                      </p>
                    </div>
                    <Users className="w-5 h-5 text-primary-700" />
                  </div>

                  <div className="space-y-3">
                    {techWorkload.map((tech) => (
                      <div
                        key={tech.id}
                        className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-xl ${tech.color} text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-sm`}
                          >
                            {tech.avatar}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                              {tech.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">{tech.role}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            <span className="block text-xs font-extrabold text-primary-700">
                              {tech.activeCount} activos
                            </span>
                            <span className="block text-[10px] text-emerald-600 font-semibold">
                              {tech.resolvedCount} resueltos
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          Casos Prioritarios en Curso
                        </h3>
                        <p className="text-xs text-slate-500">
                          Haz clic sobre cualquier caso para abrirlo y ver sus comentarios
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveView('tickets')}
                        className="text-xs font-bold text-primary-700 hover:text-primary-700 flex items-center gap-1 cursor-pointer"
                      >
                        <span>Ver todos</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {urgentRecentTickets.map((ticket) => {
                        const assignedTech = atendedores.find((t) => t.id === ticket.assignedTo);
                        return (
                          <div
                            key={ticket.id}
                            onClick={() => handleOpenTicketDetail(ticket.id)}
                            className="p-3.5 rounded-xl border border-slate-200/90 hover:border-primary-300 hover:bg-primary-50/30 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 group"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-[11px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md">
                                  {ticket.id}
                                </span>
                                <span
                                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${getPriorityStyle(
                                    ticket.priority
                                  )}`}
                                >
                                  {ticket.priority}
                                </span>
                                <span className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                                  <Store className="w-3 h-3 text-slate-500" />
                                  {ticket.branch}
                                </span>
                              </div>
                              <p className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-primary-700 truncate">
                                {ticket.title}
                              </p>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                              <span
                                className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full border ${getStatusStyle(
                                  ticket.status
                                )}`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${getStatusDot(
                                    ticket.status
                                  )}`}
                                />
                                {ticket.status}
                              </span>

                              <span className="text-xs text-slate-500 font-medium">
                                {assignedTech ? assignedTech.name.split(' ')[0] : 'Sin asignar'}
                              </span>

                              <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-primary-700 group-hover:translate-x-0.5 transition-all" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          </main>
        )}

        {/* ===================================================================== */}
        {/* VISTA 2: CASOS / TICKETS (LISTADO DEDICADO A ANCHO COMPLETO)          */}
        {/* ===================================================================== */}
        {activeView === 'tickets' && (
          <main className="space-y-6">
            <div className="max-w-[1500px] w-full mx-auto space-y-5">
              {/* BARRA SUPERIOR DE BÚSQUEDA Y FILTROS */}
              <section className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-sm flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar por código (HD-1042), asunto, sucursal o detalle..."
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:border-primary cursor-pointer"
                  >
                    <option value="Todos">Estado: Todos</option>
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>

                  <select
                    value={priorityFilter}
                    onChange={(e) => setPriorityFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:border-primary cursor-pointer"
                  >
                    <option value="Todas">Prioridad: Todas</option>
                    {PRIORITIES.map((pr) => (
                      <option key={pr} value={pr}>
                        {pr}
                      </option>
                    ))}
                  </select>

                  {/* SUCURSALES MÚLTIPLES: una, varias, todas o ninguna
                      («Sin sucursal» = casos internos del equipo Dev). */}
                  <FiltroSucursales
                    sucursales={sucursalesNombres}
                    seleccion={sucursalesFiltro}
                    onCambio={setSucursalesFiltro}
                  />

                  {role === 'it' && (
                    <select
                      value={techFilter}
                      onChange={(e) => setTechFilter(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:border-primary cursor-pointer"
                    >
                      <option value="Todos">Responsable: Todos</option>
                      <option value="unassigned">Sin asignar</option>
                      {atendedores.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {(searchQuery ||
                    statusFilter !== 'Todos' ||
                    priorityFilter !== 'Todas' ||
                    sucursalesFiltro.length > 0 ||
                    techFilter !== 'Todos') && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="text-xs font-bold text-rose-600 hover:bg-rose-50 px-3 py-2 rounded-xl transition-colors cursor-pointer"
                    >
                      Limpiar
                    </button>
                  )}
                </div>
              </section>

              {/* TABLA DE CASOS A ANCHO COMPLETO */}
              <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200/80 flex items-center justify-between bg-slate-50/50">
                  <span className="text-xs font-bold text-slate-700">
                    Mostrando {filteredTickets.length}{' '}
                    {filteredTickets.length === 1 ? 'caso' : 'casos'}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Haz clic en una fila para abrir el caso y ver sus comentarios
                  </span>
                </div>

                {cargandoCasos ? (
                  <div className="p-14 text-center">
                    <Loader2 className="w-8 h-8 text-slate-300 mx-auto mb-3 animate-spin" />
                    <p className="text-sm font-bold text-slate-700">Cargando los casos…</p>
                  </div>
                ) : filteredTickets.length === 0 ? (
                  <div className="p-14 text-center">
                    <Inbox className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                    <p className="text-sm font-bold text-slate-700">
                      No se encontraron casos con los filtros actuales
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Intenta limpiar los filtros o crea un nuevo caso con «Reportar Caso».
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="py-3.5 px-4">ID</th>
                          <th className="py-3.5 px-4">Asunto del Caso</th>
                          <th className="py-3.5 px-4">Sucursal</th>
                          <th className="py-3.5 px-4">Categoría</th>
                          <th className="py-3.5 px-4">Prioridad</th>
                          <th className="py-3.5 px-4">Estado</th>
                          <th className="py-3.5 px-4">Responsable</th>
                          <th className="py-3.5 px-4 text-center">Comentarios</th>
                          <th className="py-3.5 px-4 text-right">Atender</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                        {filteredTickets.map((ticket) => {
                          const assignedTech = atendedores.find(
                            (t) => t.id === ticket.assignedTo
                          );
                          return (
                            <tr
                              key={ticket.id}
                              onClick={() => handleOpenTicketDetail(ticket.id)}
                              className="hover:bg-primary-50/40 transition-colors cursor-pointer group"
                            >
                              <td className="py-3.5 px-4 font-mono text-xs font-bold text-slate-700 whitespace-nowrap">
                                {ticket.id}
                              </td>

                              <td className="py-3.5 px-4 max-w-md">
                                <p className="font-bold text-slate-900 group-hover:text-primary-700 line-clamp-1">
                                  {ticket.title}
                                </p>
                                <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                                  {ticket.description}
                                </p>
                              </td>

                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                                  <Store className="w-3.5 h-3.5 text-slate-500" />
                                  {ticket.branch}
                                </span>
                              </td>

                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
                                  {getCategoryIcon(ticket.category)}
                                  {ticket.category}
                                </span>
                              </td>

                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <span
                                  className={`text-xs px-2.5 py-1 rounded-full border ${getPriorityStyle(
                                    ticket.priority
                                  )}`}
                                >
                                  {ticket.priority}
                                </span>
                              </td>

                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${getStatusStyle(
                                    ticket.status
                                  )}`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${getStatusDot(
                                      ticket.status
                                    )}`}
                                  />
                                  {ticket.status}
                                </span>
                              </td>

                              <td
                                className="py-3.5 px-4 whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {puedeAdministrarTecnicos ? (
                                  <select
                                    value={ticket.assignedTo || ''}
                                    onChange={(e) => {
                                      // En la lista se elige el RESPONSABLE:
                                      // si no estaba en la lista del caso,
                                      // se suma — nadie sale.
                                      const nuevo = e.target.value;
                                      handleEquipoDelCaso(
                                        ticket.id,
                                        nuevo
                                          ? [...new Set([...(ticket.devsAsignados ?? []), nuevo])]
                                          : [],
                                        nuevo || null
                                      );
                                    }}
                                    className={`text-xs font-semibold rounded-lg px-2.5 py-1.5 border cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20 ${
                                      assignedTech
                                        ? 'bg-primary-50/70 border-primary-200 text-primary-900'
                                        : 'bg-amber-50/80 border-amber-200 text-amber-800'
                                    }`}
                                  >
                                    <option value="">Sin asignar</option>
                                    {candidatos.map((tech) => (
                                      <option key={tech.id} value={tech.id}>
                                        {tech.name}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="text-xs font-medium text-slate-700">
                                    {assignedTech ? assignedTech.name : 'Por asignar'}
                                  </span>
                                )}
                              </td>

                              <td className="py-3.5 px-4 text-center whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full">
                                  <MessageSquare className="w-3.5 h-3.5 text-primary-700" />
                                  {ticket.messages.length}
                                </span>
                              </td>

                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenTicketDetail(ticket.id);
                                  }}
                                  className="inline-flex items-center gap-1 text-xs font-bold text-primary-700 hover:text-white hover:bg-primary border border-primary-200 px-3 py-1.5 rounded-lg transition-all cursor-pointer"
                                >
                                  <span>Abrir</span>
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </main>
        )}

        {/* ===================================================================== */}
        {/* VISTA 3: DETALLE Y ATENCIÓN DEL CASO (PANTALLA COMPLETA DEDICADA)     */}
        {/* ===================================================================== */}
        {activeView === 'detail' && selectedTicket && (
          <main className="lg:h-[calc(100vh-7rem)]">
            <div className="max-w-[1500px] w-full h-full mx-auto flex flex-col gap-4">
              {/* BARRA DE NAVEGACIÓN SUPERIOR DEL CASO FIJA */}
              <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={handleBackFromDetail}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 text-primary-700" />
                  <span>Volver a Casos</span>
                </button>

                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-extrabold bg-slate-100 text-slate-700 px-3 py-1 rounded-lg">
                    {selectedTicket.id}
                  </span>
                  <span
                    className={`text-xs font-semibold px-3 py-1 rounded-full border ${getPriorityStyle(
                      selectedTicket.priority
                    )}`}
                  >
                    Prioridad {selectedTicket.priority}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border ${getStatusStyle(
                      selectedTicket.status
                    )}`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${getStatusDot(
                        selectedTicket.status
                      )}`}
                    />
                    {selectedTicket.status}
                  </span>
                  {/* ELIMINAR: DOS toques — borra el caso y sus mensajes
                      para siempre (los mensajes caen en cascada). */}
                  {confirmarBorrar === selectedTicket.id ? (
                    <button
                      type="button"
                      onClick={() => void handleBorrar(selectedTicket.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Confirmar borrado
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmarBorrar(selectedTicket.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-200 text-red-600 bg-white text-xs font-bold hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Eliminar
                    </button>
                  )}
                </div>
              </div>

              {/* LAYOUT DE 2 ÁREAS AJUSTADO AL ALTO DISPONIBLE */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 min-h-0">
                {/* COLUMNA PRINCIPAL: ENCABEZADO DEL PROBLEMA + COMENTARIOS
                    DEL CASO (antes era un chat: ahora cada uno deja su
                    comentario y el estado se cambia en el panel de la
                    derecha, con su entrada en la bitácora) */}
                <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col h-[580px] lg:h-full min-h-0">
                  {/* Resumen del caso fijo */}
                  <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 shrink-0">
                    <h3 className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
                      {selectedTicket.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-700 mt-2 leading-relaxed bg-white p-3 rounded-xl border border-slate-200/80">
                      {selectedTicket.description}
                    </p>
                  </div>

                  {/* Comentarios del caso, del más viejo al más reciente */}
                  <div className="px-4 sm:px-6 pt-4 shrink-0">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <MessageSquare className="w-4 h-4 text-primary-700" />
                        Comentarios del caso
                      </h4>
                      <span className="text-[11px] font-bold text-slate-500">
                        {selectedTicket.messages.filter((m) => m.senderType !== 'system').length}
                      </span>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-4 sm:pb-6 pt-3 space-y-4 bg-slate-50/40 min-h-0">
                    {selectedTicket.messages.map((msg) => {
                      if (msg.senderType === 'system') {
                        return (
                          <div key={msg.id} className="flex justify-center">
                            <div className="inline-flex items-center gap-2 bg-slate-200/75 text-slate-700 text-[11px] font-medium px-3.5 py-1.5 rounded-full">
                              <Sparkles className="w-3.5 h-3.5 text-primary-700 shrink-0" />
                              <span>{msg.text}</span>
                              <span className="text-slate-500">· {msg.timestamp}</span>
                            </div>
                          </div>
                        );
                      }

                      if (msg.isInternal && role === 'branch') {
                        return null;
                      }

                      const isIT = msg.senderType === 'it';

                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${
                            isIT ? 'items-end' : 'items-start'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1 px-1">
                            <span className="text-[11px] font-bold text-slate-600">
                              {msg.senderName}
                            </span>
                            {msg.isInternal && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-200">
                                <Lock className="w-2.5 h-2.5" />
                                Nota Interna TI
                              </span>
                            )}
                            <span className="text-[10px] text-slate-500">
                              {msg.timestamp}
                            </span>
                          </div>

                          <div
                            className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed whitespace-pre-line shadow-sm ${
                              msg.isInternal
                                ? 'bg-amber-50 border border-amber-300 text-amber-950 rounded-tr-sm'
                                : isIT
                                ? 'bg-primary text-white rounded-tr-sm'
                                : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm'
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={comentarioEndRef} />
                  </div>

                  {/* Caja de COMENTARIOS fija al fondo */}
                  <form
                    onSubmit={handlePublicarComentario}
                    className="p-3.5 sm:p-4 bg-white border-t border-slate-200 flex flex-col gap-2 shrink-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() =>
                            setSimulatedAttachment((prev) =>
                              prev ? '' : 'captura_error_pos.png'
                            )
                          }
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                            simulatedAttachment
                              ? 'bg-primary-50 border-primary-300 text-primary-700'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                          <span>
                            {simulatedAttachment
                              ? `Adjunto: ${simulatedAttachment}`
                              : 'Adjuntar evidencia'}
                          </span>
                        </button>

                        {role === 'it' && (
                          <button
                            type="button"
                            onClick={() => setIsInternalNote((prev) => !prev)}
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                              isInternalNote
                                ? 'bg-amber-100 border-amber-300 text-amber-900'
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>
                              {isInternalNote
                                ? 'Nota Interna (Sólo Dev)'
                                : 'Marcar como Nota Interna'}
                            </span>
                          </button>
                        )}
                      </div>

                      <span className="text-[11px] text-slate-500">
                        Enviando como{' '}
                        <strong className="text-slate-600">
                          {role === 'it'
                            ? (profile?.nombre ?? 'TI')
                            : selectedTicket.branch}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <input
                        type="text"
                        value={comentarioInput}
                        onChange={(e) => setComentarioInput(e.target.value)}
                        placeholder={
                          isInternalNote
                            ? 'Nota privada: sólo la ve el equipo Dev…'
                            : role === 'it'
                            ? 'Escribí un comentario con tu diagnóstico o avance…'
                            : 'Escribí un comentario…'
                        }
                        className={`flex-1 px-4 py-2.5 rounded-xl border text-xs sm:text-sm focus:outline-none focus:ring-2 transition-all ${
                          isInternalNote
                            ? 'bg-amber-50/60 border-amber-300 focus:ring-amber-400/30'
                            : 'bg-slate-50 border-slate-200 focus:bg-white focus:ring-primary/20 focus:border-primary'
                        }`}
                      />
                      <button
                        type="submit"
                        disabled={!comentarioInput.trim() && !simulatedAttachment}
                        className={`inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-white transition-all shadow-sm ${
                          !comentarioInput.trim() && !simulatedAttachment
                            ? 'bg-slate-300 cursor-not-allowed'
                            : isInternalNote
                            ? 'bg-amber-600 hover:bg-amber-700 cursor-pointer'
                            : 'bg-primary hover:bg-primary-700 cursor-pointer'
                        }`}
                      >
                        <Send className="w-4 h-4" />
                        <span className="hidden sm:inline">
                          {isInternalNote ? 'Guardar nota' : 'Publicar'}
                        </span>
                      </button>
                    </div>
                  </form>
                </div>

                {/* PANEL LATERAL DERECHO: GESTIÓN Y DATOS DEL TICKET */}
                <aside className="lg:col-span-4 space-y-4 lg:overflow-y-auto lg:pr-1">
                  {/* Tarjeta de Asignación y Estado */}
                  <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm space-y-4">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-primary-700" />
                      Gestión del Caso
                    </h4>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Devs en el caso
                      </label>
                      {/* Puede atender UNO o LOS DOS: una casilla por Dev.
                          Repartir es del Gerente (o el Líder): el resto
                          mira quién está a cargo. */}
                      <div className="space-y-1.5">
                        {candidatos.map((dev) => {
                          const activo = (selectedTicket.devsAsignados ?? []).includes(dev.id);
                          return (
                            <label
                              key={dev.id}
                              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs sm:text-sm cursor-pointer transition-colors ${
                                activo
                                  ? 'bg-primary-50/70 border-primary-200 text-primary-900'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                              } ${puedeAdministrarTecnicos ? '' : 'cursor-default'}`}
                            >
                              <input
                                type="checkbox"
                                checked={activo}
                                disabled={!puedeAdministrarTecnicos}
                                onChange={(e) => {
                                  const ya = selectedTicket.devsAsignados ?? [];
                                  const devs = e.target.checked
                                    ? [...ya, dev.id]
                                    : ya.filter((x) => x !== dev.id);
                                  handleEquipoDelCaso(
                                    selectedTicket.id,
                                    devs,
                                    selectedTicket.assignedTo
                                  );
                                }}
                                className="h-4 w-4 rounded accent-primary disabled:cursor-default"
                              />
                              <span className="min-w-0 flex-1 truncate font-semibold">
                                {dev.name}
                              </span>
                              {selectedTicket.assignedTo === dev.id ? (
                                <span className="shrink-0 text-[10px] font-black uppercase tracking-wide text-primary-700 bg-primary-100 px-1.5 py-0.5 rounded">
                                  Responsable
                                </span>
                              ) : null}
                            </label>
                          );
                        })}
                        {candidatos.length === 0 ? (
                          <p className="text-xs text-slate-500 p-3 rounded-xl bg-slate-50 border border-slate-200">
                            Sin Devs cargados todavía.
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {/* EL RESPONSABLE: se elige sólo cuando atienden LOS
                        DOS — con uno solo no hay nada que elegir. */}
                    {(selectedTicket.devsAsignados ?? []).length > 1 ? (
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Responsable del caso
                        </label>
                        {puedeAdministrarTecnicos ? (
                          <select
                            value={selectedTicket.assignedTo || ''}
                            onChange={(e) =>
                              handleEquipoDelCaso(
                                selectedTicket.id,
                                selectedTicket.devsAsignados ?? [],
                                e.target.value || null
                              )
                            }
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:border-primary cursor-pointer"
                          >
                            {(selectedTicket.devsAsignados ?? []).map((id) => (
                              <option key={id} value={id}>
                                {atendedores.find((t) => t.id === id)?.name ?? id}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm font-semibold text-slate-800">
                            {assignedTechOfSelected
                              ? `${assignedTechOfSelected.name} (${assignedTechOfSelected.role})`
                              : 'Pendiente de asignar'}
                          </div>
                        )}
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Estado del Ticket
                        </label>
                        {role === 'it' ? (
                          <select
                            value={selectedTicket.status}
                            onChange={(e) =>
                              handleStatusChange(selectedTicket.id, e.target.value as EstadoHelpdesk)
                            }
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:border-primary cursor-pointer"
                          >
                            {STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm font-bold text-slate-800">
                            {selectedTicket.status}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Prioridad
                        </label>
                        {role === 'it' ? (
                          <select
                            value={selectedTicket.priority}
                            onChange={(e) =>
                              handlePriorityChange(selectedTicket.id, e.target.value as PrioridadHelpdesk)
                            }
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:border-primary cursor-pointer"
                          >
                            {PRIORITIES.map((pr) => (
                              <option key={pr} value={pr}>
                                {pr}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm font-bold text-slate-800">
                            {selectedTicket.priority}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Tarjeta de Metadata de la Sucursal */}
                  <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm space-y-3">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-emerald-600" />
                      Información de Origen
                    </h4>

                    <div className="space-y-2.5 text-xs sm:text-sm">
                      <div className="flex items-start justify-between gap-3 py-1.5 border-b border-slate-100">
                        <span className="text-slate-500 shrink-0">Sucursales</span>
                        {/* Una, varias, todas o ninguna («Sin sucursal» =
                            caso interno del equipo Dev). */}
                        <span className="font-bold text-slate-900 text-right">
                          {selectedTicket.sucursalesNombres.length
                            ? selectedTicket.sucursalesNombres.join(' · ')
                            : 'Sin sucursal'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-500">Reportado por</span>
                        <span className="font-semibold text-slate-800">
                          {selectedTicket.reporterName}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-500">Categoría</span>
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                          {getCategoryIcon(selectedTicket.category)}
                          {selectedTicket.category}
                        </span>
                      </div>
                      {selectedTicket.subcategoriaNombre ? (
                        <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                          <span className="text-slate-500">Subcategoría</span>
                          <span className="font-semibold text-slate-800">
                            {selectedTicket.subcategoriaNombre}
                          </span>
                        </div>
                      ) : null}
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-500">Creado</span>
                        <span className="text-slate-700 font-medium">
                          {selectedTicket.createdAt}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-1.5">
                        <span className="text-slate-500">Última actividad</span>
                        <span className="text-slate-700 font-medium">
                          {selectedTicket.updatedAt}
                        </span>
                      </div>
                    </div>
                  </div>
                </aside>
              </div>
            </div>
          </main>
        )}
      </div>

      {/* ===================================================================== */}
      {/* MODAL: NUEVO CASO / SOLICITUD — lo abre el equipo con «Reportar
          Caso»; la sucursal es opcional (los casos internos van sin ella). */}
      {/* ===================================================================== */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 bg-white border-b border-slate-200 text-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary flex items-center justify-center">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm sm:text-base text-primary-900">
                    Nuevo caso en Métricas Dev
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Registra una solicitud o un proyecto del tablero
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-slate-500 hover:text-slate-700 p-1 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Sucursales
                  </label>
                  {/* UNA, VARIAS, TODAS o NINGUNA: con perfil de sucursal
                      sólo puede ser la propia (se muestra como dato). */}
                  {sucursalBloqueada ? (
                    <div className="w-full bg-primary-50 border border-primary-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold text-primary-900 flex items-center gap-2">
                      <Store className="w-4 h-4 shrink-0 text-primary" />
                      <span className="truncate">{sucursalPropia}</span>
                      <span className="ml-auto shrink-0 text-[10px] font-black uppercase tracking-wide text-primary-700">
                        Tu sucursal
                      </span>
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-1.5 space-y-0.5">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-bold text-primary-700 hover:bg-primary-50">
                        <input
                          type="checkbox"
                          checked={newSucursales.length === 0}
                          onChange={() => setNewSucursales([])}
                          className="h-4 w-4 rounded accent-primary"
                        />
                        Ninguna (caso interno)
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white">
                        <input
                          type="checkbox"
                          checked={
                            newSucursales.length > 0 &&
                            newSucursales.length === sucursalesNombres.length
                          }
                          onChange={() => setNewSucursales([...sucursalesNombres])}
                          className="h-4 w-4 rounded accent-primary"
                        />
                        Todas las sucursales
                      </label>
                      <div className="border-t border-slate-200 my-1" />
                      {sucursalesNombres.map((b) => (
                        <label
                          key={b}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white"
                        >
                          <input
                            type="checkbox"
                            checked={newSucursales.includes(b)}
                            onChange={() =>
                              setNewSucursales((prev) =>
                                prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]
                              )
                            }
                            className="h-4 w-4 rounded accent-primary"
                          />
                          <span className="truncate">{b}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Quién reporta
                  </label>
                  <input
                    type="text"
                    value={newReporter}
                    onChange={(e) => setNewReporter(e.target.value)}
                    placeholder="Ej. Carlos Suárez (Cajero)"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm focus:bg-white focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* PROYECTO (opcional): la solicitud puede colgar de uno —
                  el detalle del proyecto lista sus casos. */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Proyecto
                </label>
                <select
                  value={newProyecto}
                  onChange={(e) => setNewProyecto(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-primary"
                >
                  <option value="">Sin proyecto</option>
                  {proyectos.map((p) => (
                    <option key={p.codigo} value={p.codigo}>
                      {p.codigo} · {p.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Categoría *
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-primary"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Prioridad *
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-primary"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {puedeAdministrarTecnicos && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Asignar Responsable (Opcional)
                  </label>
                  <select
                    value={newAssignTo}
                    onChange={(e) => setNewAssignTo(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-primary"
                  >
                    <option value="">Dejar sin asignar (En cola)</option>
                    {candidatos.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {t.role}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* SUBCATEGORÍA: las que ya existen bajo la categoría
                  elegida + el atajo para CREAR una nueva ahí mismo (van al
                  catálogo de todos; lo puede hacer cualquier Dev). */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Subcategoría
                  </label>
                  <select
                    value={newSubcategoriaId}
                    onChange={(e) => setNewSubcategoriaId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-primary"
                  >
                    <option value="">Sin subcategoría</option>
                    {subcategorias
                      .filter((s) => s.categoria === newCategory)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nombre}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    …o crear una en «{newCategory}»
                  </label>
                  <input
                    type="text"
                    value={nuevaSubcategoria}
                    onChange={(e) => setNuevaSubcategoria(e.target.value)}
                    placeholder="Ej. Reimpresión de comprobantes"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm focus:bg-white focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Título breve del problema *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ej. Punto de venta #2 sin conexión al servidor"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs sm:text-sm focus:bg-white focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Descripción detallada *
                </label>
                <textarea
                  required
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Describe qué ocurre, qué mensaje de error aparece y si afecta la operación de la sucursal..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs sm:text-sm focus:bg-white focus:outline-none focus:border-primary resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-700 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer"
                >
                  Crear Caso y Ver Comentarios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
