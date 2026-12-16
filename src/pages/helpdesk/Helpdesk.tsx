import { useState, useEffect, useMemo, useRef, useCallback, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PortalCabecera } from '../../components/PortalCabecera';
import { esEquipoDev, gestionaMetricasDev } from '../../lib/roles';
import {
  listarTicketsHelpdesk,
  listarMensajesHelpdesk,
  crearTicketHelpdesk,
  borrarTicketHelpdesk,
  enviarMensajeHelpdesk,
  actualizarTicketHelpdesk,
  listarCandidatosHelpdesk,
  type TicketHelpdesk,
  type MensajeHelpdesk,
  type TecnicoHelpdesk,
  type EstadoHelpdesk,
  type PrioridadHelpdesk,
  type CatalogoHelpdesk,
  listarEstadosHelpdesk,
  listarCategoriasHelpdesk,
  crearCategoriaHelpdesk,
  actualizarCategoriaHelpdesk,
  borrarCategoriaHelpdesk,
  actualizarEstadoHelpdesk,
  borrarEstadoHelpdesk,
  crearEstadoHelpdesk
} from '../../lib/data/helpdesk';
import { Modal, Confirmar } from '../../components/ui';
import { enRango } from '../../lib/helpdeskFechas';
import { COLORES_MODULOS, HEX_CUMPLE, HEX_NO_CUMPLE, HEX_RIESGO } from '../../lib/diseno';
import {
  crearProyecto,
  editarProyecto,
  listarProyectos,
  type DatosProyecto,
  type Proyecto,
} from '../../lib/data/devproyectos';
import {
  Plus,
  Search,
  Send,
  ChevronDown,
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
  Lock,
  Inbox,
  ArrowLeft,
  Flame,
  BarChart3,
  X,
  Trash2,
  Loader2,
  CalendarRange,
  Check,
  Pencil,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

// ============================================================================
// CATÁLOGOS DE LA PANTALLA (categorías y prioridades)
// ============================================================================



/**
 * Los CONCEPTOS y los estados YA NO SON CONSTANTES: salen de
 * `helpdesk_estado` y `helpdesk_categoria`, que los Devs crean y borran
 * desde la pantalla (modal «Estados y conceptos»). Mientras cargan, la
 * lista viene VACÍA — la pantalla espera el catálogo antes de ofrecerlas.
 *
 * Un caso tiene UN SOLO concepto: la subcategoría que existía antes
 * desapareció de la pantalla (los casos viejos conservan el dato).
 */
const PRIORITIES = ['Baja', 'Media', 'Alta', 'Crítica'];

/**
 * La vista que corresponde a la RUTA: las DOS vistas de Métricas Dev son
 * el submenú del lateral (Dashboard y Casos), así que manda la dirección
 * y no un botón interno. El DETALLE del caso es estado propio de la vista
 * de Casos (se abre con un clic y vuelve con «Atrás»).
 */
function vistaDeRutaAyuda(ruta: string): 'dashboard' | 'tickets' {
  if (ruta.endsWith('/casos')) return 'tickets';
  return 'dashboard';
}

// ============================================================================
// COLORES DE LOS GRÁFICOS DEL TABLERO (heredados del sistema)
// ============================================================================

/**
 * El ORDEN de la dona de prioridad: de la más urgente a la menos. Es el
 * mismo `PRIORITIES` del alta, leído al revés.
 */
const ORDEN_PRIORIDAD = [...PRIORITIES].reverse() as PrioridadHelpdesk[];

/**
 * El tono de cada prioridad en la dona: semántico (rojo Crítica, ámbar
 * Alta) y legible sobre los DOS fondos —los pares de umbral de `diseno.ts`
 * pasan 3:1 en claro y en oscuro—. «Media» y «Baja» van con tokens del
 * tema, que se recuelen solos con `.dark`.
 */
const COLOR_PRIORIDAD: Record<PrioridadHelpdesk, string> = {
  'Crítica': HEX_NO_CUMPLE,
  Alta: HEX_RIESGO,
  Media: 'var(--color-sky-600)',
  Baja: 'var(--color-slate-500)',
};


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

/**
 * El mensaje de un error de Supabase: NO es una instancia de `Error`, es un
 * objeto `{ message, code, hint }` — sin esto el aviso diría «[object
 * Object]» justo cuando más se necesita (un nombre duplicado, un caso en
 * uso).
 */
function mensajeError(e: unknown, porDefecto: string): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string') {
    return (e as { message: string }).message;
  }
  return porDefecto;
}

/**
 * El estado por defecto al ABRIR un caso: «Abierto» si sigue en el
 * catálogo, y si no el primero — nunca un valor que el selector no pueda
 * elegir. Va FUERA del componente (es pura) para que `aplicarCatalogos`
 * siga referenciando sólo setters estables.
 */
function estadoPorDefecto(est: CatalogoHelpdesk[]): string {
  return est.some((e) => e.nombre === 'Abierto') ? 'Abierto' : est[0]?.nombre || '';
}

/* --- Los gráficos del tablero ---------------------------------------------- */

/**
 * La GUÍA de los gráficos: un renglón por serie con su punto de color y su
 * cifra. Va entera en tokens (`bg-white`, `text-slate-*`) para que el
 * recuadro se lea igual en claro y en oscuro —el fondo lo recolorea `.dark`.
 */
function GuiaGrafico({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: readonly { name?: string; value?: number | string; color?: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      {label ? <p className="mb-1 font-bold text-slate-800">{label}</p> : null}
      {payload.map((dato, i) => (
        <p key={dato.name ?? i} className="flex items-center gap-2 tabular-nums">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: dato.color }} />
          <span className="text-slate-600">{dato.name}</span>
          <span className="ml-auto pl-3 font-black text-slate-900">{dato.value}</span>
        </p>
      ))}
    </div>
  );
}

function getCategoryIcon(category: string) {
  switch (category) {
    // Los conceptos del tablero Dev…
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

  // Vista activa: 'dashboard' | 'tickets' | 'detail'
  const [activeView, setActiveView] = useState<'dashboard' | 'tickets' | 'detail'>(() =>
    vistaDeRutaAyuda(window.location.pathname)
  );
  const [previousView, setPreviousView] = useState<'dashboard' | 'tickets'>('tickets');
  // LA RUTA manda las dos vistas (el submenú «Métricas Dev»): al cambiar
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
  /** Edición inline de QUIÉN SOLICITA el caso (desde el detalle). */
  const [editandoSolicitante, setEditandoSolicitante] = useState(false);
  const [solicitanteInput, setSolicitanteInput] = useState('');

  /** La LISTA DE ASIGNACIÓN: los usuarios con rol DEVELOPER (ver data layer). */
  const [candidatos, setCandidatos] = useState<TecnicoHelpdesk[]>([]);

  // Filtros de la vista de casos
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('Todos');
  const [priorityFilter, setPriorityFilter] = useState('Todas');
  const [techFilter, setTechFilter] = useState('Todos');
  /** El RANGO del Dashboard ('YYYY-MM-DD'); vacío = histórico completo. */
  const [filtroDesde, setFiltroDesde] = useState('');
  const [filtroHasta, setFiltroHasta] = useState('');

  // Modal de creación de nuevo caso
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newReporter, setNewReporter] = useState('');
  const [newCategory, setNewCategory] = useState('');
  /** El texto del atajo «…o crear un concepto nuevo» del alta. */
  const [conceptoNuevo, setConceptoNuevo] = useState('');
  // EL EDITOR DE CATÁLOGOS: se abre desde el sitio propio de cada uno —
  // el campo de Conceptos del alta y el selector de Estado del detalle.
  // El borrador guarda lo tecleado por renglón, para poder guardar sólo
  // el que cambió.
  const [catalogoEditando, setCatalogoEditando] = useState<'conceptos' | 'estados' | null>(null);
  const [borradorCatalogo, setBorradorCatalogo] = useState<Record<string, string>>({});
  const [borrandoFila, setBorrandoFila] = useState<CatalogoHelpdesk | null>(null);
  /** El «Otro…» del selector de estado: el campo para crear uno nuevo. */
  const [mostrarEstadoNuevo, setMostrarEstadoNuevo] = useState(false);
  const [estadoNuevo, setEstadoNuevo] = useState('');

  // LOS CATÁLOGOS DE ESTADOS Y CONCEPTOS: los crean los Devs desde sus
  // PROPIOS sitios —el «Otro…» del estado en la caja de comentarios y el
  // atajo de conceptos en el alta—; mientras cargan vienen vacíos.
  const [estadosCatalogo, setEstadosCatalogo] = useState<CatalogoHelpdesk[]>([]);
  const [conceptosCatalogo, setConceptosCatalogo] = useState<CatalogoHelpdesk[]>([]);
  const [newPriority, setNewPriority] = useState('Media');
  // El ESTADO con el que se ABRE el caso: «Abierto» por defecto. Lo
  // re-valida `aplicarCatalogos` contra el catálogo, que puede cambiar
  // (un estado se borra o se renombra) — ver `estadoPorDefecto`.
  const [newEstado, setNewEstado] = useState('Abierto');
  /** El EQUIPO del caso nuevo: puede ser UNO o VARIOS Devs. */
  const [newDevs, setNewDevs] = useState<string[]>([]);
  /** El último intento de alta se quedó SIN Devs: muestra el aviso del campo. */
  const [faltaDevs, setFaltaDevs] = useState(false);
  /** El menú de Devs ABIERTO en la tabla (el de UNA fila, o ninguno). */
  const [menuDev, setMenuDev] = useState<string | null>(null);
  /** El proyecto al que cuelga la solicitud (opcional, '' = sin proyecto). */
  const [newProyecto, setNewProyecto] = useState('');
  /** El texto del atajo «…o crear un proyecto nuevo» del alta. */
  const [proyectoNuevo, setProyectoNuevo] = useState('');
  /** Los PROYECTOS que cuelgan de los casos (select del alta y detalle). */
  const [proyectos, setProyectos] = useState<Proyecto[]>([]);
  /** El código del proyecto que se está renombrando desde el detalle. */
  const [renombrandoProyecto, setRenombrandoProyecto] = useState<string | null>(null);
  /** El nuevo nombre mientras se renombra. */
  const [nombreProyecto, setNombreProyecto] = useState('');

  // Estado del COMENTARIO en el detalle del caso
  const [comentarioInput, setComentarioInput] = useState('');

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
  // las otras siguen (un caso roto no deja la pantalla en blanco), y el
  // aviso dice CUÁL falló.
  /**
   * LOS CATÁLOGOS DE ESTADOS Y CONCEPTOS, juntos: los lee y los aplica
   * quien recargue —el efecto de carga de la página y el modal de
   * gestión, que cambia los catálogos desde la pantalla—.
   */
  const leerCatalogos = async () => {
    const [est, cat] = await Promise.all([
      listarEstadosHelpdesk(),
      listarCategoriasHelpdesk(),
    ]);
    return { est, cat };
  };

  const aplicarCatalogos = (est: CatalogoHelpdesk[], cat: CatalogoHelpdesk[]) => {
    setEstadosCatalogo(est);
    setConceptosCatalogo(cat);
    // El primer concepto queda elegido en el alta si todavía no hay uno —
    // y si el que estaba elegido se borró o renombró, vuelve a caer en uno
    // que EXISTE: un valor que no está en el selector no se puede elegir.
    setNewCategory((actual) =>
      actual && cat.some((c) => c.nombre === actual) ? actual : cat[0]?.nombre || ''
    );
    // El mismo criterio para el ESTADO del alta: si el elegido siguió
    // existiendo se conserva; si no, se recae en el por defecto.
    setNewEstado((actual) =>
      actual && est.some((e) => e.nombre === actual) ? actual : estadoPorDefecto(est)
    );
  };

  /** Lo que llama el modal de gestión después de crear o borrar algo. */
  const recargarCatalogos = async () => {
    try {
      const { est, cat } = await leerCatalogos();
      aplicarCatalogos(est, cat);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudieron cargar los catálogos.');
    }
  };

  /**
   * EL ATAJO DEL ALTA: crear un concepto nuevo sin salir del formulario.
   * Se crea en el catálogo, queda SELECCIONADO y el campo se limpia —
   * el mismo flujo que tenía la subcategoría de antes.
   */
  const crearConceptoRapido = async () => {
    const nombre = conceptoNuevo.trim();
    if (!nombre) return;
    try {
      await crearCategoriaHelpdesk(nombre);
      setConceptoNuevo('');
      await recargarCatalogos();
      setNewCategory(nombre);
      showToast(`Concepto «${nombre}» creado y elegido.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudo crear el concepto.');
    }
  };

  /**
   * EL EDITOR DE CATÁLOGOS — renombrar y borrar, desde el MISMO sitio
   * donde se crean (el campo del alta para los conceptos, el selector de
   * estado del detalle para los estados), sin volver al modal de gestión
   * que se quitó de la vista.
   *
   * Renombrar arrastra el nombre a los casos que lo traen (el caso guarda
   * el nombre y no el id), así que la lista local se pinta al vuelo en vez
   * de recargar los casos.
   */
  const filasCatalogo =
    catalogoEditando === 'conceptos'
      ? conceptosCatalogo
      : catalogoEditando === 'estados'
        ? estadosCatalogo
        : [];

  const abrirCatalogo = (catalogo: 'conceptos' | 'estados') => {
    setBorradorCatalogo({});
    setCatalogoEditando(catalogo);
  };

  const guardarFilaCatalogo = async (fila: CatalogoHelpdesk) => {
    if (!catalogoEditando) return;
    const esConcepto = catalogoEditando === 'conceptos';
    const nuevo = (borradorCatalogo[fila.id] ?? fila.nombre).trim();
    if (!nuevo || nuevo === fila.nombre) return;
    try {
      if (esConcepto) await actualizarCategoriaHelpdesk(fila.id, nuevo);
      else await actualizarEstadoHelpdesk(fila.id, nuevo);

      // Los casos guardan el NOMBRE: la fila local sigue el cambio al vuelo.
      if (esConcepto) {
        setTickets((ts) =>
          ts.map((t) => (t.category === fila.nombre ? { ...t, category: nuevo } : t))
        );
        // La selección del alta, si apuntaba al nombre viejo.
        setNewCategory((actual) => (actual === fila.nombre ? nuevo : actual));
      } else {
        setTickets((ts) => ts.map((t) => (t.status === fila.nombre ? { ...t, status: nuevo } : t)));
        // …y el filtro de la lista, si apuntaba al viejo.
        setStatusFilter((f) => (f === fila.nombre ? 'Todos' : f));
      }

      setBorradorCatalogo((b) => {
        const sinEsta = { ...b };
        delete sinEsta[fila.id];
        return sinEsta;
      });
      await recargarCatalogos();
      showToast(`${esConcepto ? 'Concepto' : 'Estado'} renombrado a «${nuevo}».`);
    } catch (e) {
      showToast(
        mensajeError(e, `No se pudo renombrar ${esConcepto ? 'el concepto' : 'el estado'}.`)
      );
    }
  };

  const borrarFilaCatalogo = async (fila: CatalogoHelpdesk) => {
    const esConcepto = catalogoEditando === 'conceptos';
    setBorrandoFila(null);
    try {
      if (esConcepto) await borrarCategoriaHelpdesk(fila.id);
      else await borrarEstadoHelpdesk(fila.id);
      // Si el filtro de la lista estaba parado en ese estado, se limpia:
      // un estado que ya no existe no se puede seguir eligiendo.
      if (!esConcepto) setStatusFilter((f) => (f === fila.nombre ? 'Todos' : f));
      await recargarCatalogos();
      showToast(`${esConcepto ? 'Concepto' : 'Estado'} «${fila.nombre}» borrado.`);
    } catch (e) {
      showToast(mensajeError(e, `No se pudo borrar ${esConcepto ? 'el concepto' : 'el estado'}.`));
    }
  };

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

    // 1) Quién reporta: el nombre del perfil, para el alta. (Los casos ya
    //    NO llevan sucursales — es un dato del perfil, no del caso.)
    setNewReporter((actual) => actual || profile?.nombre || '');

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

    // 5) Los PROYECTOS (para el select del alta y el detalle del caso).
    void (async () => {
      try {
        const proy = await listarProyectos();
        if (!vivo) return;
        setProyectos(proy);
      } catch (e) {
        aviso('No se pudieron cargar los proyectos', e);
      }
    })();

    // 6) LOS CATÁLOGOS DE ESTADOS Y CONCEPTOS: los crean los Devs desde la
    //    pantalla (modal «Estados y conceptos»). Mientras cargan, los
    //    selectores salen vacíos — el primer concepto queda elegido solo.
    void (async () => {
      try {
        const { est, cat } = await leerCatalogos();
        if (!vivo) return;
        aplicarCatalogos(est, cat);
      } catch (e) {
        aviso('No se pudieron cargar los estados y conceptos', e);
      }
    })();

    return () => {
      vivo = false;
    };
  }, [profile?.nombre]);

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
        const matchDesc = ticket.description.toLowerCase().includes(q);
        if (!matchId && !matchTitle && !matchDesc) return false;
      }
      return true;
    });
  }, [tickets, role, statusFilter, priorityFilter, techFilter, searchQuery]);

  /**
   * Los casos del DASHBOARD: TODO lo de abajo (KPIs, categorías, carga,
   * urgencias y las curvas de subcategorías) se calcula dentro del rango
   * «desde / hasta». Vacío de los dos lados = el histórico completo.
   */
  const ticketsDashboard = useMemo(
    () => tickets.filter((t) => enRango(t.creadoIso, filtroDesde, filtroHasta)),
    [tickets, filtroDesde, filtroHasta]
  );

  // Métricas ejecutivas del Dashboard: los casos del rango elegido.
  const stats = useMemo(() => {
    const total = ticketsDashboard.length;
    const open = ticketsDashboard.filter((t) => t.status === 'Abierto').length;
    const inProgress = ticketsDashboard.filter((t) => t.status === 'En Progreso').length;
    const resolved = ticketsDashboard.filter(
      (t) => t.status === 'Resuelto' || t.status === 'Cerrado'
    ).length;
    const critical = ticketsDashboard.filter(
      (t) =>
        (t.priority === 'Crítica' || t.priority === 'Alta') &&
        t.status !== 'Resuelto' &&
        t.status !== 'Cerrado'
    ).length;

    return { total, open, inProgress, resolved, critical };
  }, [ticketsDashboard]);

  // El RANGO ACTIVO en texto corto para el pie del rail del dashboard:
  // «Histórico completo» sin filtro, y las dos orillas en dd/mm/aaaa cuando
  // lo hay («…» del lado que falta).
  const rangoTexto =
    filtroDesde || filtroHasta
      ? `${filtroDesde ? filtroDesde.split('-').reverse().join('/') : '…'} – ${filtroHasta ? filtroHasta.split('-').reverse().join('/') : '…'}`
      : 'Histórico completo';

  /**
   * TICKETS POR DESARROLLADOR: en cuántos casos del rango está configurado
   * CADA Dev. Manda la LISTA del caso (`devsAsignados`), no el responsable:
   * un caso con DOS Devs suma en los DOS, con uno sólo suma en ese, y el
   * responsable siempre cierra dentro de la lista (lo exige la base), así
   * que no hace falta contarlo aparte.
   */
  const cargaPorDev = useMemo(() => {
    return atendedores.map((dev) => {
      const suyos = ticketsDashboard.filter((t) => (t.devsAsignados ?? []).includes(dev.id));
      const activeCount = suyos.filter(
        (t) => t.status === 'Abierto' || t.status === 'En Progreso'
      ).length;
      const resolvedCount = suyos.filter(
        (t) => t.status === 'Resuelto' || t.status === 'Cerrado'
      ).length;
      return {
        ...dev,
        activeCount,
        resolvedCount,
        totalAssigned: suyos.length,
      };
    });
  }, [ticketsDashboard, atendedores]);

  /** Los sectores de la DONA DE PRIORIDAD: sólo las que tienen al menos un caso. */
  const prioridadTorta = useMemo(() => {
    const cuenta = new Map<string, number>();
    for (const t of ticketsDashboard) {
      cuenta.set(t.priority, (cuenta.get(t.priority) ?? 0) + 1);
    }
    return ORDEN_PRIORIDAD.map((nombre) => ({ name: nombre, value: cuenta.get(nombre) ?? 0 })).filter(
      (d) => d.value > 0
    );
  }, [ticketsDashboard]);

  /** Las BARRAS por desarrollador: activos y resueltos apilados (suman el total). */
  const barrasDesarrollador = useMemo(
    () =>
      cargaPorDev.map((t) => ({
        name: t.name,
        activos: t.activeCount,
        resueltos: t.resolvedCount,
        total: t.totalAssigned,
      })),
    [cargaPorDev]
  );

  /**
   * EL PICO POR CONCEPTO — **esto NO es una serie de tiempo**. Cada
   * concepto es un PUNTO en el eje X y su altura es la cantidad de casos
   * de ese concepto dentro del rango elegido: es un gráfico de barras
   * dibujado con curva, no una línea de tiempo.
   *
   * - Van TODOS los conceptos con al menos un caso, de mayor a menor:
   *     la curva se lee como un ranking de conceptos.
   * - Los casos sin concepto no suman pico.
   */
  const curvasConceptos = useMemo(() => {
    const delRango = ticketsDashboard.filter((t) => t.category);
    if (!delRango.length) return null;

    const conteo = new Map<string, number>();
    for (const t of delRango) {
      conteo.set(t.category, (conteo.get(t.category) ?? 0) + 1);
    }

    const datos = [...conteo.entries()]
      // De mayor a menor (y, a igualdad, alfabético) para que el orden
      // no salte de una corrida a otra.
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
      .map(([concepto, tickets]) => ({ concepto, tickets }));

    return { datos };
  }, [ticketsDashboard]);

  // ==========================================================================
  // ACCIONES DE NAVEGACIÓN Y GESTIÓN DE CASOS
  // ==========================================================================

  /**
   * CORRIGE QUIÉN SOLICITA el caso —el dato se pone al crear, pero a
   * veces se equivocan—: guarda en la fila, deja la aclaración en la
   * bitácora y cierra el input.
   */
  const guardarSolicitante = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedTicket) return;
    const texto = solicitanteInput.trim();
    if (!texto || texto === selectedTicket.reporterName) {
      setEditandoSolicitante(false);
      return;
    }
    const sysText = `Quién solicita el caso: «${selectedTicket.reporterName || 'sin dato'}» → «${texto}».`;
    try {
      await actualizarTicketHelpdesk(selectedTicket.id, { reportadoNombre: texto }, sysText);
    } catch {
      showToast('No se pudo actualizar quién solicita.');
      return;
    }
    setTickets((prev) =>
      prev.map((t) =>
        t.id !== selectedTicket.id
          ? t
          : {
              ...t,
              reporterName: texto,
              updatedAt: 'recién',
              comentarios: t.comentarios + 1,
              messages: [
                ...t.messages,
                {
                  id: `m-sol-${Date.now()}`,
                  senderType: 'system' as const,
                  senderName: 'Sistema HelpDesk',
                  text: sysText,
                  timestamp: formatTimeNow(),
                },
              ],
            }
      )
    );
    setEditandoSolicitante(false);
    showToast('Solicitante actualizado');
  };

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

  /**
   * EL «OTRO…» DEL SELECTOR DE ESTADO: crea el estado nuevo en el
   * catálogo, recarga y se lo aplica al caso de una vez — así no hay que
   * ir al modal para agregar un estado y volver a buscarlo.
   */
  const crearEstadoYAplicar = async () => {
    const nombre = estadoNuevo.trim();
    if (!nombre || !selectedTicket) return;
    try {
      await crearEstadoHelpdesk(nombre);
      setEstadoNuevo('');
      setMostrarEstadoNuevo(false);
      await recargarCatalogos();
      await handleStatusChange(selectedTicket.id, nombre);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudo crear el estado.');
    }
  };

  /**
   * EL ATAJO DEL ALTA: crear un proyecto nuevo SIN salir del formulario
   * —el mismo flujo que el de los conceptos—. Se crea con lo mínimo
   * (nombre, planificado, prioridad media, sin fechas ni hitos), queda
   * SELECCIONADO y el campo se limpia. El nombre se edita después desde
   * el DETALLE del caso.
   */
  const crearProyectoRapido = async () => {
    const nombre = proyectoNuevo.trim();
    if (!nombre) return;
    try {
      const codigo = await onCrearProyecto({
        nombre,
        descripcion: '',
        estado: 'Planificado',
        prioridad: 'Media',
        fechaInicio: null,
        fechaFin: null,
        hitos: []
      });
      setProyectoNuevo('');
      setNewProyecto(codigo);
      showToast(`Proyecto ${codigo} «${nombre}» creado y elegido.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudo crear el proyecto.');
    }
  };

  const onEditarProyecto = async (codigo: string, datos: Omit<DatosProyecto, 'hitos'>) => {
    await editarProyecto(codigo, datos);
    await recargarProyectos();
  };

  /**
   * RENOMBRAR EL PROYECTO DESDE EL CASO: el apartado Proyectos se quitó,
   * así que el nombre se edita en el DETALLE del caso. Van TODOS los datos
   * actuales con el nombre nuevo —la función reemplaza la fila entera— y
   * el recargado refresca el select del alta y el propio detalle.
   */
  const renombrarProyecto = async () => {
    const codigo = renombrandoProyecto;
    const proyecto = proyectos.find((p) => p.codigo === codigo);
    const nombre = nombreProyecto.trim();
    if (!codigo || !proyecto) return;
    if (!nombre) {
      showToast('El proyecto necesita un nombre.');
      return;
    }
    try {
      await onEditarProyecto(codigo, {
        nombre,
        descripcion: proyecto.descripcion,
        estado: proyecto.estado,
        prioridad: proyecto.prioridad,
        fechaInicio: proyecto.fechaInicio,
        fechaFin: proyecto.fechaFin,
      });
      setRenombrandoProyecto(null);
      showToast(`Proyecto renombrado a «${nombre}».`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudo renombrar el proyecto.');
    }
  };

  // Abrir el caso: primero los comentarios (lo que más tarda), después
  // la vista — así nunca se ve un detalle sin su conversación.
  const handleOpenTicketDetail = async (ticketId: string) => {
    setPreviousView(activeView === 'detail' ? 'tickets' : activeView);
    setSelectedTicketId(ticketId);
    setConfirmarBorrar(null);
    setEditandoSolicitante(false);
    setActiveView('detail');
    try {
      const mensajes = await listarMensajesHelpdesk(ticketId);
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticketId ? { ...t, messages: mensajes, comentarios: mensajes.length } : t
        )
      );
    } catch {
      showToast('No se pudo cargar la conversación del caso.');
    }
  };


  const handleBackFromDetail = useCallback(() => {
    setActiveView(previousView || 'tickets');
  }, [previousView]);

  /**
   * ESC CIERRA EL DETALLE: el modal se cierra con la tecla, igual que con
   * el botón «Cerrar». Sólo se monta mientras la vista ES el detalle, así
   * Esc no cierra nada en las demás pantallas (ni los otros modales).
   */
  useEffect(() => {
    if (activeView !== 'detail') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleBackFromDetail();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, handleBackFromDetail]);


  // Crear un nuevo caso: el caso con su primer comentario (la descripción,
  // SI vino — es OPCIONAL en el alta) y, si al crear ya se eligió equipo,
  // con la asignación inicial — el mismo flujo de la maqueta, ahora persistido.
  const handleCreateTicket = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    // EL EQUIPO ES OBLIGATORIO en el alta: sin al menos un Dev no se crea
    // el caso. Sólo se salta la regla si la lista de Devs está vacía (no
    // hay a quién elegir) o si el rol no administra técnicos (ni ve el
    // campo). El aviso va DENTRO del modal, junto al campo.
    if (puedeAdministrarTecnicos && candidatos.length > 0 && newDevs.length === 0) {
      setFaltaDevs(true);
      return;
    }

    // Los casos ya NO tienen sucursales: el que reporta es el del perfil.
    const reporter = newReporter.trim() || 'Encargado Equipo Dev';
    // EL EQUIPO DEL CASO: puede ser UNO o VARIOS Devs. No hay un
    // RESPONSABLE aparte — los seleccionados son los responsables (la
    // base conserva el primero como referencia).
    // El ESTADO lo dice el selector del alta: por defecto «Abierto» y con
    // equipo se adelanta a «En Progreso» (sólo si sigue en el default),
    // así que acá NO se decide nada: manda lo que se eligió.
    const equipo = puedeAdministrarTecnicos ? newDevs : [];
    const responsable = atendedores.find((t) => t.id === equipo[0]) ?? null;

    try {
      const creado = await crearTicketHelpdesk({
        titulo: newTitle.trim(),
        descripcion: newDescription.trim(),
        reporterName: reporter,
        categoria: newCategory,
        prioridad: newPriority as PrioridadHelpdesk,
        estado: newEstado,
        proyectoId: newProyecto || null,
      });
      setTickets((prev) => [creado, ...prev]);
      setSelectedTicketId(creado.id);

      if (equipo.length > 0) {
        const nombres = equipo
          .map((id) => atendedores.find((t) => t.id === id)?.name ?? id)
          .join(', ');
        const sysText = responsable
          ? `Caso asignado a ${responsable.name} — equipo: ${nombres} (al momento de su creación).`
          : `Equipo asignado al crear el caso: ${nombres}.`;
        await actualizarTicketHelpdesk(
          creado.id,
          {
            // SIN `estado`: el caso ya nació con el que eligió el selector
            // del alta — pisarlo con «En Progreso» acá sería abrirlo con
            // otro estado del que se mostró.
            devsAsignados: equipo,
            tecnicoDni: responsable?.usuarioId ? null : responsable?.dni ?? null,
            tecnicoUsuario: responsable?.usuarioId ?? null,
            tecnicoNombre: responsable?.name ?? null
          },
          sysText
        );
        setTickets((prev) =>
          prev.map((t) =>
            t.id === creado.id
              ? {
                  ...t,
                  status: creado.status,
                  assignedTo: responsable?.id ?? null,
                  devsAsignados: equipo,
                  comentarios: t.comentarios + 1,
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
      setNewReporter('');
      setNewDevs([]);
      setFaltaDevs(false);
      setNewProyecto('');
      // El siguiente caso vuelve a abrirse en el estado por defecto.
      setNewEstado(estadoPorDefecto(estadosCatalogo));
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
              comentarios: t.comentarios + 1,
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
              comentarios: t.comentarios + 1,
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
  // —el auto-move de la maqueta—). Los comentarios son SIEMPRE públicos:
  // los botones de adjunto y de nota interna se quitaron de la caja.
  const handlePublicarComentario = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedTicket) return;
    const finalText = comentarioInput.trim();
    if (!finalText) return;

    const senderName =
      role === 'it'
        ? `${profile?.nombre ?? 'TI'} (TI)`
        : `${selectedTicket.reporterName}`;
    const autoMove = role === 'it' && selectedTicket.status === 'Abierto';

    try {
      await enviarMensajeHelpdesk(selectedTicket.id, {
        senderType: role === 'it' ? 'it' : 'branch',
        senderName,
        text: finalText,
        isInternal: false,
        adjunto: null,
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
              // El CONTEO de la columna de la lista: sube con cada uno.
              comentarios: t.comentarios + 1 + extra.length,
            }
      )
    );

    setComentarioInput('');
  };


  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('Todos');
    setPriorityFilter('Todas');
    setTechFilter('Todos');
  };

  const assignedTechOfSelected = selectedTicket
    ? atendedores.find((t) => t.id === selectedTicket.assignedTo)
    : null;

  /** El proyecto que cuelga del caso abierto: se muestra en el detalle
   *  y su nombre se edita desde ahí (ya no hay apartado de Proyectos). */
  const proyectoDelCaso = selectedTicket?.proyectoId
    ? proyectos.find((p) => p.codigo === selectedTicket.proyectoId)
    : undefined;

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
          (PortalCabecera): la navegación entre las DOS vistas es el
          SUBMENÚ «Métricas Dev» del lateral (Dashboard y Casos) —una
          ruta para cada vista—, y acá quedan el RANGO DE FECHAS del
          dashboard y el alta. */}
      <PortalCabecera>
        {/* El rango mide TODO el tablero (KPIs, categorías, carga,
            urgencias y curvas), así que vive en la barra — pero sólo
            se muestra en esa vista: las demás no lo usan. */}
        {activeView === 'dashboard' ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <CalendarRange className="w-4 h-4 text-primary-700" />
              Fechas
            </span>
            <label className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Desde
              </span>
              <input
                type="date"
                aria-label="Desde"
                value={filtroDesde}
                max={filtroHasta || undefined}
                onChange={(e) => setFiltroDesde(e.target.value)}
                className="h-9 bg-slate-50 border border-slate-200 rounded-xl px-2.5 text-xs font-semibold text-slate-700 focus:outline-none focus:border-primary cursor-pointer"
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Hasta
              </span>
              <input
                type="date"
                aria-label="Hasta"
                value={filtroHasta}
                min={filtroDesde || undefined}
                onChange={(e) => setFiltroHasta(e.target.value)}
                className="h-9 bg-slate-50 border border-slate-200 rounded-xl px-2.5 text-xs font-semibold text-slate-700 focus:outline-none focus:border-primary cursor-pointer"
              />
            </label>
            {filtroDesde || filtroHasta ? (
              <button
                type="button"
                onClick={() => {
                  setFiltroDesde('');
                  setFiltroHasta('');
                }}
                className="text-xs font-bold text-rose-600 hover:bg-rose-50 px-2.5 py-2 rounded-xl transition-colors cursor-pointer"
              >
                Ver todo
              </button>
            ) : (
              <span className="text-[11px] text-slate-500 font-semibold hidden xl:inline">
                Histórico completo
              </span>
            )}
          </div>
        ) : null}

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
        {activeView === 'dashboard' && (
          <main>
            {/* EL TABLERO ENTERO EN PANTALLA, SIN SCROLL: en `lg` el alto del
                contenedor es el viewport menos la barra de la consola (64px,
                `min-h-16`) y el padding del `<main>` (py-6 = 48px) —7rem—, y
                el `overflow-hidden` cierra la cuenta: nada se desborda. Las
                CIFRAS bajan de la fila de arriba a un RAIL VERTICAL a la
                izquierda; a la derecha sólo quedan los gráficos, que se
                reparten el alto sobrante con `flex-1` + `min-h-0` (y
                `height="100%"` en los ResponsiveContainer). Por debajo de `lg`
                (teléfono/tablet) sigue siendo la pila de siempre, con su
                scroll natural. */}
            <div className="max-w-[1500px] w-full mx-auto flex flex-col gap-3 lg:h-[calc(100vh-7rem)] lg:min-h-0 lg:flex-row lg:overflow-hidden">
              {/* RAIL DE CIFRAS: las cinco fichas de la fila de arriba,
                  una bajo otra. La cifra viaja a la DERECHA de cada ficha,
                  junto a su icono, para que el rail quede angosto (w-56) y
                  entren en el alto sin scroll; a la izquierda quedan la
                  etiqueta en versalitas, su bajada y el punto de color. La
                  tinta va con tokens del tema, así los números se leen igual
                  en claro y en oscuro. */}
              {/* LAS FICHAS LLENAN EL ALTO: cada una lleva `lg:flex-1`,
                  así el rail cubre la altura entera del tablero y no queda
                  un hueco muerto abajo. Si el viewport no da abasto, el
                  mínimo de contenido manda y aparece el scroll del propio
                  rail. */}
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:min-h-0 lg:w-56 lg:shrink-0 lg:flex-col lg:overflow-y-auto">
                {/* LA FICHA DE ARRIBA PARA ABAJO: la etiqueta con su bajada
                    pegadas arriba, la CIFRA centrada en el resto de la
                    ficha y el ICONO de cada una grande, al centro y en un
                    gris sólido que se confunde con el fondo —la marca de
                    agua por detrás del número—. Las cinco cifras van con
                    el MISMO cuerpo (text-5xl), sin pico para el Total. */}
                <div className="relative flex flex-col overflow-hidden border border-slate-200/90 bg-white px-4 py-3 shadow-sm lg:flex-1">
                  {/* LA MARCA DE AGUA: el icono de la ficha, grande y al
                      centro, por detrás de la cifra. Va en un GRIS SÓLIDO
                      del tono del borde (no con transparencia: en un
                      vector, los trazos que se pisan se oscurecen solos
                      y las juntas se ven). */}
                  <BarChart3
                    aria-hidden="true"
                    strokeWidth={1.25}
                    className="pointer-events-none absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 text-slate-300"
                  />
                  <div className="relative flex min-h-0 flex-1 flex-col">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Casos</span>
                    <p className="mt-0.5 text-[11px] leading-tight text-slate-500">Histórico en el rango</p>
                    {/* LA CIFRA, centrada en lo que queda de ficha. */}
                    <div className="flex flex-1 items-center justify-center py-2">
                      <p className="text-5xl font-black leading-none tracking-tight tabular-nums text-slate-900">
                        {stats.total}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="relative flex flex-col overflow-hidden border border-slate-200/90 bg-white px-4 py-3 shadow-sm lg:flex-1">
                  <Inbox
                    aria-hidden="true"
                    strokeWidth={1.25}
                    className="pointer-events-none absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 text-slate-300"
                  />
                  <div className="relative flex min-h-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--color-sky-600)' }} />
                      Abiertos
                    </span>
                    <p className="mt-0.5 text-[11px] leading-tight text-slate-500">Pendientes por tomar</p>
                    <div className="flex flex-1 items-center justify-center py-2">
                      <p className="text-5xl font-black leading-none tracking-tight tabular-nums text-slate-900">
                        {stats.open}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="relative flex flex-col overflow-hidden border border-slate-200/90 bg-white px-4 py-3 shadow-sm lg:flex-1">
                  <Clock
                    aria-hidden="true"
                    strokeWidth={1.25}
                    className="pointer-events-none absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 text-slate-300"
                  />
                  <div className="relative flex min-h-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: HEX_RIESGO }} />
                      En Progreso
                    </span>
                    <p className="mt-0.5 text-[11px] leading-tight text-slate-500">Siendo atendidos</p>
                    <div className="flex flex-1 items-center justify-center py-2">
                      <p className="text-5xl font-black leading-none tracking-tight tabular-nums text-slate-900">
                        {stats.inProgress}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="relative flex flex-col overflow-hidden border border-slate-200/90 bg-white px-4 py-3 shadow-sm lg:flex-1">
                  <Flame
                    aria-hidden="true"
                    strokeWidth={1.25}
                    className="pointer-events-none absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 text-slate-300"
                  />
                  <div className="relative flex min-h-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: HEX_NO_CUMPLE }} />
                      Críticos / Altos
                    </span>
                    <p className="mt-0.5 text-[11px] leading-tight text-slate-500">Atención urgente</p>
                    <div className="flex flex-1 items-center justify-center py-2">
                      <p className="text-5xl font-black leading-none tracking-tight tabular-nums text-slate-900">
                        {stats.critical}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="relative flex flex-col overflow-hidden border border-slate-200/90 bg-white px-4 py-3 shadow-sm lg:flex-1">
                  <CheckCircle2
                    aria-hidden="true"
                    strokeWidth={1.25}
                    className="pointer-events-none absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 text-slate-300"
                  />
                  <div className="relative flex min-h-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: HEX_CUMPLE }} />
                      Resueltos
                    </span>
                    <p className="mt-0.5 text-[11px] leading-tight text-slate-500">Solucionados con éxito</p>
                    <div className="flex flex-1 items-center justify-center py-2">
                      <p className="text-5xl font-black leading-none tracking-tight tabular-nums text-slate-900">
                        {stats.resolved}
                      </p>
                    </div>
                  </div>
                </div>

                {/* EL PIE DEL RAIL: el rango activo y su conteo. Las
                    fichas de arriba lo empujan al fondo con su propio
                    `flex-1`: no queda hueco debajo del rail. */}
                <div className="shrink-0 border-t border-slate-200/90 pt-2 text-[11px] leading-tight text-slate-500">
                  <p className="font-bold uppercase tracking-wider">{rangoTexto}</p>
                  <p className="mt-0.5">
                    {stats.total} {stats.total === 1 ? 'caso' : 'casos'} en el rango
                  </p>
                </div>
              </section>

              {/* Columna derecha: los gráficos apilados. En `lg` su alto es
                  el que sobra del viewport —el rail se lleva su ancho y la
                  fila de abajo su alto fijo—; cada tarjeta crece con
                  `flex-1 min-h-0` y su gráfico va con `height="100%"`, así
                  que el tablero entero cabe en pantalla sin scroll. */}
              <div className="flex min-h-0 flex-col gap-3 lg:min-w-0 lg:flex-1">
                {/* SIN «EQUIPO TI» POR DECLARAR: eran dos personas y SIEMPRE
                    están de guardia —con el rol DEVELOPER ya aparecen en la
                    lista de asignación—, así que no hace falta registrar a
                    nadie en `helpdesk_tecnico` desde la pantalla. */}

                {/* EL PICO POR CONCEPTO: el eje X son los CONCEPTOS y la
                    altura, cuántos casos de ese concepto hay en el rango —
                    NO hay eje de tiempo. Es un barras dibujado con curva:
                    una sola línea con su punto (su pico) por concepto. El
                    tono sale de `COLORES_MODULOS` (la serie `--serie-1` que
                    `.dark` recolorea solo), así el gráfico se lee igual en
                    ambos modos. */}
                <section className="flex flex-col border border-slate-200/90 bg-white p-5 shadow-sm sm:p-6 lg:min-h-0 lg:flex-1">
                  <div className="flex min-h-0 flex-1 flex-col">
                    <h3 className="mb-1 shrink-0 text-base font-bold text-slate-900">
                      Tickets por Concepto
                    </h3>
                    <p className="mb-5 shrink-0 text-xs text-slate-500">
                      Un pico por concepto — la altura es la cantidad de casos en el rango elegido
                    </p>

                    {curvasConceptos ? (
                      <>
                        {/* El gráfico llena el alto que le sobra a la tarjeta
                            (`height="100%"` contra el `flex-1` del envoltorio)
                            y en móvil se queda con sus 288px de siempre. */}
                        <div className="h-[288px] lg:min-h-0 lg:flex-1">
                          <ResponsiveContainer width="100%" height="100%">
                            {/* DOS CANDADOS para que el nombre no se corte:
                                el `width` del tick parte el texto en dos
                                renglones (avance horizontal acotado) y
                                `left: 130` deja margen para el peor caso,
                                porque las etiquetas van rotadas con
                                `textAnchor="end"` — crecen HACIA LA
                                IZQUIERDA desde su punto y con el margen
                                chico el primer concepto se comía el borde
                                («Credenciales y permisos» salía «…SOS»). */}
                            <AreaChart
                              data={curvasConceptos.datos}
                              margin={{ top: 24, right: 24, left: 130, bottom: 4 }}
                            >
                              {/* El degradado de la curva: el tono lo pinta el
                                  CSS (`.g-ser-1`, en `index.css`). */}
                              <defs>
                                <linearGradient id="ayuda-ser-1" className="g-ser-1" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopOpacity={0.34} />
                                  <stop offset="100%" stopOpacity={0.03} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-slate-200)" vertical={false} />
                              {/* LOS CONCEPTOS EN EL EJE: `interval={0}` pinta
                                  todos. `tick.width` hace que el `Text` de
                                  recharts PARTA el nombre en dos renglones
                                  en vez de dejarlo crecer sin tope — con eso
                                  el avance horizontal queda acotado y el
                                  primer concepto no se come el borde. El
                                  `height` es el de la BANDA: 96 agota las
                                  dos líneas rotadas sin pisar la nota. */}
                              <XAxis
                                dataKey="concepto"
                                angle={-32}
                                textAnchor="end"
                                height={96}
                                interval={0}
                                tick={{
                                  width: 130,
                                  style: { fontSize: 10, fontWeight: 600 },
                                  fill: 'var(--color-slate-500)',
                                }}
                                axisLine={false}
                                tickLine={false}
                              />
                              <YAxis
                                allowDecimals={false}
                                tick={{ fontSize: 10, fill: 'var(--color-slate-500)' }}
                                axisLine={false}
                                tickLine={false}
                                width={34}
                              />
                              <Tooltip content={<GuiaGrafico />} cursor={{ stroke: 'var(--color-slate-400)', strokeWidth: 1.5 }} />
                              {/* LA CURVA: un punto por concepto, con su cifra
                                  encima — es lo que la hace leer como barras. */}
                              <Area
                                type="monotone"
                                dataKey="tickets"
                                name="Casos"
                                stroke={COLORES_MODULOS[0]}
                                strokeWidth={2.5}
                                fill="url(#ayuda-ser-1)"
                                dot={{ r: 4, strokeWidth: 2, fill: 'var(--color-slate-900)' }}
                                activeDot={{ r: 6 }}
                                label={{
                                  position: 'top',
                                  offset: 8,
                                  style: {
                                    fill: 'var(--color-slate-600)',
                                    fontSize: 11,
                                    fontWeight: 700,
                                  },
                                }}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                        <p className="mt-2 shrink-0 text-[11px] text-slate-500">
                          Cada punto es un concepto: se grafican todos los que tienen casos en el rango elegido.
                        </p>
                      </>
                    ) : (
                      <div className="flex h-[288px] flex-col items-center justify-center gap-2 border border-dashed border-slate-300 bg-slate-50/60 text-center lg:min-h-0 lg:flex-1">
                        <Inbox className="w-7 h-7 text-slate-300" />
                        <p className="text-xs font-semibold text-slate-500">
                          Sin casos en el rango elegido
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Ampliá el «desde / hasta» de arriba o creá casos.
                        </p>
                      </div>
                    )}
                  </div>
                </section>

              {/* FILA DE ANÁLISIS: la DONA DE PRIORIDAD con la cifra al
                  centro y las BARRAS por desarrollador (en cuántos tickets
                  del rango está cada Dev). Todo lee el mismo rango de
                  fechas.
                  En `lg` la fila tiene alto fijo (300px) y las tarjetas se
                  estiran hasta llenarlo: es el alto que le sobra al tablero
                  después del rail y de la curva de conceptos. */}
              <section className="grid grid-cols-1 gap-3 lg:h-[300px] lg:min-h-0 lg:grid-cols-12 lg:shrink-0">
                <div className="flex flex-col border border-slate-200/90 bg-white p-5 shadow-sm sm:p-6 lg:col-span-5 lg:min-h-0">
                  <div className="mb-4 shrink-0">
                    <h3 className="text-base font-bold text-slate-900">Prioridad</h3>
                    <p className="text-xs text-slate-500">Reparto de los casos del rango</p>
                  </div>
                  {prioridadTorta.length ? (
                    <div className="relative h-[290px] lg:min-h-0 lg:flex-1">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          {/* recharts pinta `stroke: '#fff'` en cada
                              rebanada por DEFECTO: ése es el borde blanco
                              que se veía. Sin stroke, la separación entre
                              porciones la sigue haciendo `paddingAngle`. */}
                          <Pie
                            data={prioridadTorta}
                            dataKey="value"
                            nameKey="name"
                            innerRadius="64%"
                            outerRadius="90%"
                            paddingAngle={2}
                            stroke="none"
                          >
                            {prioridadTorta.map((d) => (
                              <Cell key={d.name} fill={COLOR_PRIORIDAD[d.name]} />
                            ))}
                          </Pie>
                          <Tooltip content={<GuiaGrafico />} />
                          <Legend
                            formatter={(nombre, entrada) => (
                              <span className="font-semibold text-slate-600">
                                {nombre} · {(entrada.payload as { value?: number } | undefined)?.value ?? 0}
                              </span>
                            )}
                            wrapperStyle={{ fontSize: 12 }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      {/* LA CIFRA AL CENTRO: el total de los casos del rango.
                          El `pb-6` compensa la leyenda, que resta alto
                          debajo de la dona dentro del mismo SVG. */}
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pb-6">
                        <span className="text-5xl font-black leading-none tracking-tight tabular-nums text-slate-900">
                          {stats.total}
                        </span>
                        <span className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          casos
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-[290px] flex-col items-center justify-center gap-2 border border-dashed border-slate-300 bg-slate-50/60 text-center lg:min-h-0 lg:flex-1">
                      <Inbox className="w-7 h-7 text-slate-300" />
                      <p className="text-xs font-semibold text-slate-500">Sin casos en el rango elegido</p>
                      <p className="text-[11px] text-slate-500">Ampliá el «desde / hasta» de arriba o creá casos.</p>
                    </div>
                  )}
                </div>

                {/* LAS BARRAS: quién carga con qué. Abajo se apila lo resuelto
                    y arriba lo activo —la barra entera es SU total. */}
                <div className="flex flex-col border border-slate-200/90 bg-white p-5 shadow-sm sm:p-6 lg:col-span-7 lg:min-h-0">
                  <div className="mb-4 shrink-0">
                    <h3 className="text-base font-bold text-slate-900">Tickets por desarrollador</h3>
                    <p className="text-xs text-slate-500">
                      En cuántos tickets del rango está cada Dev — un caso con 2 Devs cuenta en ambos
                    </p>
                  </div>
                  {barrasDesarrollador.length ? (
                    <div className="h-[290px] lg:min-h-0 lg:flex-1">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={barrasDesarrollador} margin={{ top: 20, right: 8, left: -18, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-slate-200)" vertical={false} />
                          <XAxis
                            dataKey="name"
                            tick={{ fontSize: 11, fill: 'var(--color-slate-500)' }}
                            axisLine={false}
                            tickLine={false}
                            interval={0}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 10, fill: 'var(--color-slate-500)' }}
                            axisLine={false}
                            tickLine={false}
                            width={34}
                          />
                          <Tooltip content={<GuiaGrafico />} cursor={{ fill: 'var(--color-slate-100)' }} />
                          <Legend
                            formatter={(nombre) => <span className="font-semibold text-slate-600">{nombre}</span>}
                            wrapperStyle={{ fontSize: 12 }}
                          />
                          {/* BARRAS ANCHAS: SIN `barSize` fijo recharts las
                              hace del ancho de la banda (con sus gaps) y
                              `maxBarSize` las acota — así con 2 Devs salen
                              gordas y con 8 siguen sin pisarse. Antes
                              estaban clavadas en 46px y se veían como
                              alfileres. */}
                          <Bar dataKey="resueltos" name="Resueltos" stackId="carga" fill={HEX_CUMPLE} maxBarSize={160} />
                          <Bar
                            dataKey="activos"
                            name="Activos"
                            stackId="carga"
                            fill="var(--serie-primaria)"
                            maxBarSize={160}
                            radius={[6, 6, 0, 0]}
                          >
                            <LabelList
                              dataKey="total"
                              position="top"
                              style={{ fill: 'var(--color-slate-600)', fontSize: 11, fontWeight: 700 }}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="flex h-[290px] flex-col items-center justify-center gap-2 border border-dashed border-slate-300 bg-slate-50/60 text-center lg:min-h-0 lg:flex-1">
                      <Inbox className="w-7 h-7 text-slate-300" />
                      <p className="text-xs font-semibold text-slate-500">Sin Devs cargados todavía</p>
                      <p className="text-[11px] text-slate-500">La lista de asignación sale de los usuarios DEVELOPER.</p>
                    </div>
                  )}
                </div>
              </section>
              </div>
            </div>
          </main>
        )}

        {/* ===================================================================== */}
        {/* VISTA 2: CASOS / TICKETS (LISTADO DEDICADO A ANCHO COMPLETO)          */}
        {/* ===================================================================== */}
        {activeView === 'tickets' && (
          <main className="space-y-6">
            {/* SIN tope de ancho: son OCHO columnas (~1640px con su
                contenido), y el `max-w-[1500px]` que traía —junto al
                `max-w-7xl` de la consola— cortaba la tabla y forzaba un
                scroll horizontal mientras sobraba media pantalla a los
                lados. El ancho lo pone el `<main>` de la consola (que
                `anchoTotal` abre para /helpdesk). */}
            <div className="space-y-5">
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
                    {estadosCatalogo.map(({ nombre: st }) => (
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

                  {/* GESTIÓN DE LOS CATÁLOGOS: se quitó el botón de la
                      vista — ahora cada catálogo se agrega desde su
                      propio sitio (el «Otro…» del estado en la caja de
                      comentarios y el atajo de conceptos en el alta). */}

                  {(searchQuery ||
                    statusFilter !== 'Todos' ||
                    priorityFilter !== 'Todas' ||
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
                  // LA TABLA ACOTA SU ALTO en escritorio (como el registro
                  // de GastoTrack): el cuerpo scrollea DENTRO de la tarjeta
                  // y la cabecera queda pegada arriba.
                  <div className="overflow-auto lg:max-h-[calc(100vh-18rem)]">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_theme(colors.slate.200)]">
                        <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="py-3.5 px-4">ID</th>
                          <th className="py-3.5 px-4">Asunto del Caso</th>
                          <th className="py-3.5 px-4">Concepto</th>
                          <th className="py-3.5 px-4">Prioridad</th>
                          <th className="py-3.5 px-4">Estado</th>
                          <th className="py-3.5 px-4">Equipo</th>
                          <th className="py-3.5 px-4 text-center">Comentarios</th>
                          <th className="py-3.5 px-4 text-right">Atender</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                        {filteredTickets.map((ticket) => {
                          // EL EQUIPO de la fila: con UN Dev se muestra su
                          // NOMBRE; con varios, cuántos son; sin ninguno,
                          // «Sin asignar». Ya no hay un responsable único:
                          // los seleccionados son los responsables.
                          const equipo = ticket.devsAsignados ?? [];
                          const etiquetaEquipo =
                            equipo.length === 0
                              ? 'Sin asignar'
                              : equipo.length === 1
                                ? (atendedores.find((t) => t.id === equipo[0])?.name ?? '1 Dev')
                                : `${equipo.length} Devs`;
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

                              {/* ESTADO EN LA FILA: el equipo lo cambia
                                  sin abrir el caso (el select corta la
                                  propagación, igual que el de responsable). */}
                              <td
                                className="py-3.5 px-4 whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {role === 'it' ? (
                                  <select
                                    value={ticket.status}
                                    onChange={(e) =>
                                      handleStatusChange(
                                        ticket.id,
                                        e.target.value as EstadoHelpdesk
                                      )
                                    }
                                    aria-label={`Estado de ${ticket.id}`}
                                    className={`text-xs font-semibold px-2 py-1 rounded-lg border cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20 ${getStatusStyle(
                                      ticket.status
                                    )}`}
                                  >
                                    {/* El estado actual, por si ya no está en el catálogo. */}
                                    {estadosCatalogo.some(({ nombre }) => nombre === ticket.status)
                                      ? null
                                      : <option value={ticket.status}>{ticket.status}</option>}
                                    {estadosCatalogo.map(({ nombre: st }) => (
                                      <option key={st} value={st}>
                                        {st}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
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
                                )}
                              </td>

                              {/* EL EQUIPO: UNO o VARIOS Devs, con un menú
                                  de casillas en la propia fila (antes era
                                  un select de un solo responsable). El que
                                  responde se elige adentro, cuando hay
                                  dos o más. */}
                              <td
                                className="py-3.5 px-4 whitespace-nowrap relative"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {puedeAdministrarTecnicos ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setMenuDev(menuDev === ticket.id ? null : ticket.id)
                                      }
                                      aria-label={`Devs de ${ticket.id}`}
                                      aria-expanded={menuDev === ticket.id}
                                      className={`inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg px-2.5 py-1.5 border cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20 ${
                                        (ticket.devsAsignados ?? []).length > 0
                                          ? 'bg-primary-50/70 border-primary-200 text-primary-900'
                                          : 'bg-amber-50/80 border-amber-200 text-amber-800'
                                      }`}
                                    >
                                      {etiquetaEquipo}
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    </button>

                                    {menuDev === ticket.id ? (
                                      <div className="absolute z-30 left-0 mt-1 w-60 bg-white border border-slate-200 rounded-xl shadow-xl p-2">
                                        {candidatos.map((dev) => {
                                          const activo = (ticket.devsAsignados ?? []).includes(
                                            dev.id
                                          );
                                          return (
                                            <label
                                              key={dev.id}
                                              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-slate-50 cursor-pointer"
                                            >
                                              <input
                                                type="checkbox"
                                                checked={activo}
                                                onChange={(e) => {
                                                  const ya = ticket.devsAsignados ?? [];
                                                  const devs = e.target.checked
                                                    ? [...new Set([...ya, dev.id])]
                                                    : ya.filter((x) => x !== dev.id);
                                                  // El RESPONSABLE ya no se
                                                  // elige: siguen mandando
                                                  // los seleccionados (si el
                                                  // viejo salió de la lista,
                                                  // cae al primero).
                                                  handleEquipoDelCaso(
                                                    ticket.id,
                                                    devs,
                                                    ticket.assignedTo
                                                  );
                                                }}
                                                className="h-4 w-4 rounded accent-primary"
                                              />
                                              <span className="flex-1 min-w-0 truncate font-semibold">
                                                {dev.name}
                                              </span>
                                              {ticket.assignedTo === dev.id ? (
                                                <span className="shrink-0 text-[9px] font-black uppercase tracking-wide text-primary-700 bg-primary-100 px-1.5 py-0.5 rounded">
                                                  Resp.
                                                </span>
                                              ) : null}
                                            </label>
                                          );
                                        })}
                                        {candidatos.length === 0 ? (
                                          <p className="text-xs text-slate-500 px-2 py-1">
                                            Sin Devs cargados todavía.
                                          </p>
                                        ) : null}
                                      </div>
                                    ) : null}
                                  </>
                                ) : (
                                  <span className="text-xs font-medium text-slate-700">
                                    {etiquetaEquipo}
                                  </span>
                                )}
                              </td>

                              <td className="py-3.5 px-4 text-center whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full">
                                  <MessageSquare className="w-3.5 h-3.5 text-primary-700" />
                                  {ticket.comentarios}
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
          /* EL DETALLE DEL CASO, EN MODAL: se abre con un clic en la fila
             de la tabla y se cierra con «Cerrar» (o el mismo botón de
             «Volver» de antes). El panel tiene altura fija para que el
             chat scrollee adentro, como scrolleaba la página. */
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[1400px] h-[92vh] overflow-hidden flex flex-col">
              <div className="max-w-[1500px] w-full h-full mx-auto flex flex-col gap-4 p-4 sm:p-5">
              {/* BARRA DE NAVEGACIÓN SUPERIOR DEL CASO FIJA */}
              <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={handleBackFromDetail}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 text-primary-700" />
                  <span>Cerrar</span>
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

                    {/* EL PROYECTO DEL CASO: se ve SIEMPRE (ya no existe el
                        apartado de Proyectos) y su NOMBRE se edita acá, en
                        línea, para quien gestiona el tablero. */}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold uppercase tracking-wider text-slate-400">
                        Proyecto
                      </span>
                      {renombrandoProyecto &&
                      proyectoDelCaso &&
                      renombrandoProyecto === proyectoDelCaso.codigo ? (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <input
                            value={nombreProyecto}
                            onChange={(e) => setNombreProyecto(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void renombrarProyecto();
                              if (e.key === 'Escape') setRenombrandoProyecto(null);
                            }}
                            aria-label="Nombre del proyecto"
                            autoFocus
                            className="w-60 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                          />
                          <button
                            type="button"
                            onClick={() => void renombrarProyecto()}
                            className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-white hover:bg-primary-700"
                          >
                            Guardar
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenombrandoProyecto(null)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-500 hover:bg-slate-50"
                          >
                            Cancelar
                          </button>
                        </span>
                      ) : proyectoDelCaso ? (
                        <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                          <span className="font-mono text-[11px] text-slate-400">
                            {proyectoDelCaso.codigo}
                          </span>
                          <span className="line-clamp-1">{proyectoDelCaso.nombre}</span>
                          {puedeAdministrarTecnicos ? (
                            <button
                              type="button"
                              aria-label={`Editar el nombre de ${proyectoDelCaso.nombre}`}
                              onClick={() => {
                                setRenombrandoProyecto(proyectoDelCaso.codigo);
                                setNombreProyecto(proyectoDelCaso.nombre);
                              }}
                              className="rounded p-0.5 text-slate-400 hover:bg-white hover:text-primary-700"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          ) : null}
                        </span>
                      ) : (
                        <span className="text-slate-400">Sin proyecto</span>
                      )}
                    </div>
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
                    {/* EL REGISTRO del caso: una entrada por línea —hora,
                        quién y lo que dijo—, del más viejo al más reciente.
                        No son burbujas de chat: es la bitácora, igual para
                        el Dev, la sucursal y el sistema. */}
                    {/* Sin renglones: el caso se abrió sin descripción y
                        todavía nadie comentó (la descripción es opcional). */}
                    {selectedTicket.messages.length === 0 ? (
                      <p className="py-8 text-center text-xs text-slate-500">
                        Sin comentarios todavía — el caso se abrió sin descripción. Escribí el primero abajo.
                      </p>
                    ) : null}
                    {selectedTicket.messages.map((msg) => {
                      if (msg.isInternal && role === 'branch') {
                        return null;
                      }

                      const isSistema = msg.senderType === 'system';
                      const isIT = msg.senderType === 'it';

                      return (
                        <div
                          key={msg.id}
                          className="flex gap-3 py-2.5 border-b border-slate-100 last:border-b-0"
                        >
                          {/* LA HORA, en su columna: así se lee como una
                              línea de bitácora y no como una respuesta. */}
                          <div className="w-[62px] shrink-0 text-right pt-0.5">
                            <span className="block text-[11px] font-bold text-slate-400 tabular-nums">
                              {msg.timestamp}
                            </span>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-[11px] font-bold ${
                                  isSistema
                                    ? 'text-slate-400'
                                    : isIT
                                      ? 'text-primary-700'
                                      : 'text-slate-700'
                                }`}
                              >
                                {msg.senderName}
                              </span>
                              {msg.isInternal && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded border border-amber-200">
                                  <Lock className="w-2.5 h-2.5" />
                                  Nota Interna TI
                                </span>
                              )}
                            </div>
                            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line mt-0.5">
                              {msg.text}
                            </p>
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
                      {/* SE QUITARON LOS BOTONES DE «Adjuntar evidencia»
                          y «Marcar como Nota Interna»: la caja queda sólo
                          para escribir el comentario. */}
                      <span className="text-[11px] text-slate-500">
                        Comentando como{' '}
                        <strong className="text-slate-600">{profile?.nombre ?? 'Equipo Dev'}</strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      {/* ESTADO, AL LADO DE PUBLICAR: se cambia acá mismo
                          sin abrir la gestión. La última opción «Otro»
                          abre un campo para CREAR un estado nuevo en el
                          catálogo y aplicarlo de una vez. */}
                      {role === 'it' ? (
                        <select
                          value={mostrarEstadoNuevo ? '__otro__' : selectedTicket.status}
                          onChange={(e) => {
                            const valor = e.target.value;
                            if (valor === '__otro__') {
                              setMostrarEstadoNuevo(true);
                              return;
                            }
                            setMostrarEstadoNuevo(false);
                            void handleStatusChange(selectedTicket.id, valor as EstadoHelpdesk);
                          }}
                          aria-label="Estado del caso"
                          className="shrink-0 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary cursor-pointer"
                        >
                          {estadosCatalogo.map(({ nombre: st }) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                          {selectedTicket.status &&
                          estadosCatalogo.some(({ nombre }) => nombre === selectedTicket.status) ? null : (
                            <option value={selectedTicket.status}>{selectedTicket.status}</option>
                          )}
                          <option value="__otro__">Otro…</option>
                        </select>
                      ) : (
                        <span
                          className={`shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl border ${getStatusStyle(
                            selectedTicket.status
                          )}`}
                        >
                          {selectedTicket.status}
                        </span>
                      )}

                      {/* EDITAR ESTADOS: el catálogo se maneja desde el
                          propio selector, igual que se crea con «Otro…»
                          (mismo criterio que el «Editar» de Conceptos en
                          el alta). Sólo el equipo Dev. */}
                      {role === 'it' ? (
                        <button
                          type="button"
                          onClick={() => abrirCatalogo('estados')}
                          title="Editar los estados del tablero"
                          className="shrink-0 rounded-xl border border-slate-200 bg-slate-100 px-2.5 py-2.5 text-[11px] font-bold text-slate-600 transition-colors hover:bg-slate-200 cursor-pointer"
                        >
                          Editar
                        </button>
                      ) : null}

                      {mostrarEstadoNuevo ? (
                        <input
                          autoFocus
                          type="text"
                          value={estadoNuevo}
                          onChange={(e) => setEstadoNuevo(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void crearEstadoYAplicar();
                            }
                            if (e.key === 'Escape') {
                              setMostrarEstadoNuevo(false);
                              setEstadoNuevo('');
                            }
                          }}
                          placeholder="Nombre del estado nuevo…"
                          aria-label="Nombre del estado nuevo"
                          className="w-40 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                        />
                      ) : null}

                      <input
                        type="text"
                        value={comentarioInput}
                        onChange={(e) => setComentarioInput(e.target.value)}
                        placeholder={
                          role === 'it'
                            ? 'Escribí un comentario con tu diagnóstico o avance…'
                            : 'Escribí un comentario…'
                        }
                        className="flex-1 px-4 py-2.5 rounded-xl border text-xs sm:text-sm bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                      />
                      <button
                        type="submit"
                        disabled={!comentarioInput.trim()}
                        className={`inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-white transition-all shadow-sm ${
                          !comentarioInput.trim()
                            ? 'bg-slate-300 cursor-not-allowed'
                            : 'bg-primary hover:bg-primary-700 cursor-pointer'
                        }`}
                      >
                        <Send className="w-4 h-4" />
                        <span className="hidden sm:inline">Publicar</span>
                      </button>
                    </div>
                  </form>
                </div>

                {/* PANEL LATERAL DERECHO: DATOS DEL TICKET (la gestión
                    —estado, prioridad, equipo— se mudó: el estado vive en
                    la caja de comentarios y el equipo en la tabla). */}
                <aside className="lg:col-span-4 space-y-4 lg:overflow-y-auto lg:pr-1">
                  {/* Tarjeta de datos del caso */}
                  <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm space-y-3">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-emerald-600" />
                      Información del Caso
                    </h4>

                    <div className="space-y-2.5 text-xs sm:text-sm">
                      {/* QUIÉN SOLICITA: se corrige acá mismo (dos toques:
                          lápiz → escribir → ✓), con la aclaración en la
                          bitácora. */}
                      <form
                        onSubmit={guardarSolicitante}
                        className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-100"
                      >
                        <span className="text-slate-500 shrink-0">Solicitado por</span>
                        {editandoSolicitante ? (
                          <span className="flex items-center gap-1.5 min-w-0">
                            <input
                              autoFocus
                              value={solicitanteInput}
                              onChange={(e) => setSolicitanteInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setEditandoSolicitante(false);
                              }}
                              className="w-44 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:border-primary"
                            />
                            <button
                              type="submit"
                              aria-label="Guardar quién solicita"
                              className="p-1 rounded-lg text-white bg-primary hover:bg-primary-700 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditandoSolicitante(false)}
                              aria-label="Cancelar"
                              className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-slate-800 truncate">
                              {selectedTicket.reporterName || '—'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setSolicitanteInput(selectedTicket.reporterName);
                                setEditandoSolicitante(true);
                              }}
                              aria-label="Editar quién solicita"
                              title="Editar quién solicita"
                              className="p-1 rounded-lg text-slate-400 hover:text-primary-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        )}
                      </form>
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-500">Concepto</span>
                        {/* EL CONCEPTO SE EDITA ACÁ MISMO: el mismo patrón
                            del lápiz de «Solicitado por», pero abre el
                            editor del CATÁLOGO (renombrar / borrar), no el
                            valor del caso — cambiar el concepto de este
                            caso es otra cosa. */}
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="inline-flex items-center gap-1.5 truncate font-semibold text-slate-800">
                            {getCategoryIcon(selectedTicket.category)}
                            {selectedTicket.category}
                          </span>
                          {role === 'it' ? (
                            <button
                              type="button"
                              onClick={() => abrirCatalogo('conceptos')}
                              aria-label="Editar los conceptos"
                              title="Editar los conceptos del tablero (renombrar o borrar)"
                              className="p-1 rounded-lg text-slate-400 hover:text-primary-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          ) : null}
                        </span>
                      </div>
                      {/* ESTOS DOS ERAN DE LA TARJETA DE GESTIÓN, QUE SE
                          QUITÓ: el estado vive ahora en la caja de
                          comentarios y la prioridad y el responsable se
                          mudan acá, para no perder la función. */}
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-500">Prioridad</span>
                        {role === 'it' ? (
                          <select
                            value={selectedTicket.priority}
                            onChange={(e) =>
                              handlePriorityChange(
                                selectedTicket.id,
                                e.target.value as PrioridadHelpdesk
                              )
                            }
                            aria-label="Prioridad del caso"
                            className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:border-primary cursor-pointer"
                          >
                            {PRIORITIES.map((pr) => (
                              <option key={pr} value={pr}>
                                {pr}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-semibold text-slate-800">
                            {selectedTicket.priority}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-500">Responsable</span>
                        <span className="font-semibold text-slate-800 truncate">
                          {assignedTechOfSelected
                            ? `${assignedTechOfSelected.name} (${assignedTechOfSelected.role})`
                            : 'Sin asignar'}
                        </span>
                      </div>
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
            </div>
          </div>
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
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ¿Quién solicita el caso?
                </label>
                <input
                  type="text"
                  value={newReporter}
                  onChange={(e) => setNewReporter(e.target.value)}
                  placeholder="Ej. Carlos Suárez (Cajero)"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm focus:bg-white focus:outline-none focus:border-primary"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Viene tu nombre; escribí a quien lo pide — se corrige también desde el detalle
                  del caso.
                </p>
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
                {/* EL ATAJO: crear un proyecto nuevo sin salir del alta
                    (mismo flujo que el de los conceptos). Se crea con lo
                    mínimo, queda elegido y el campo se limpia. */}
                <div className="flex gap-2 mt-1.5">
                  <input
                    type="text"
                    value={proyectoNuevo}
                    onChange={(e) => setProyectoNuevo(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void crearProyectoRapido();
                      }
                    }}
                    placeholder="…o crear uno nuevo"
                    aria-label="Nombre del proyecto nuevo"
                    className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:bg-white focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={() => void crearProyectoRapido()}
                    className="rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                  >
                    Crear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* CONCEPTO A TODO EL ANCHO: así Prioridad y Estado caben
                    los dos en la fila de abajo — el modal mide `max-w-lg`,
                    con tres columnas cada selector quedaría en ~155px. */}
                <div className="sm:col-span-2">
                  {/* EL TÍTULO Y SU ACCIÓN: el catálogo se edita desde el
                      propio campo, igual que se crea. Va en un `div` y no
                      dentro del `<label>` para que el clic no abra el
                      selector de arriba. */}
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700">Concepto *</label>
                    <button
                      type="button"
                      onClick={() => abrirCatalogo('conceptos')}
                      className="rounded-lg border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 transition-colors hover:bg-slate-200 cursor-pointer"
                    >
                      Editar
                    </button>
                  </div>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-primary"
                  >
                    {conceptosCatalogo.map(({ nombre: c }) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  {/* EL ATAJO: crear un concepto nuevo sin salir del alta
                      (el mismo flujo que tenía la subcategoría). Se crea,
                      queda elegido y el campo se limpia. */}
                  <div className="flex gap-2 mt-1.5">
                    <input
                      type="text"
                      value={conceptoNuevo}
                      onChange={(e) => setConceptoNuevo(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void crearConceptoRapido();
                        }
                      }}
                      placeholder="…o crear uno nuevo"
                      aria-label="Nombre del concepto nuevo"
                      className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:bg-white focus:outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => void crearConceptoRapido()}
                      className="rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                    >
                      Crear
                    </button>
                  </div>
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

                {/* ESTADO DE APERTURA: por defecto «Abierto» —lo fija
                    `estadoPorDefecto`— y es lo que MANDA: el caso nace con
                    el que se muestre acá. Con equipo elegido el alta lo
                    adelanta a «En Progreso» (la regla de siempre), pero se
                    puede volver a cambiar. */}
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">
                    Estado al abrir
                  </label>
                  <select
                    value={newEstado}
                    onChange={(e) => setNewEstado(e.target.value)}
                    aria-label="Estado con el que se abre el caso"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-primary"
                  >
                    {/* El estado elegido, si todavía no está en el catálogo
                        (o si el catálogo todavía no cargó): un valor fuera
                        del selector no se puede mostrar. */}
                    {estadosCatalogo.some(({ nombre }) => nombre === newEstado) ? null : (
                      <option value={newEstado}>{newEstado}</option>
                    )}
                    {estadosCatalogo.map(({ nombre: s }) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {puedeAdministrarTecnicos && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Devs en el caso *
                  </label>
                  {/* Puede ser UNO o VARIOS: una casilla por Dev, y en el
                      alta ES OBLIGATORIO — sin al menos uno no se crea. */}
                  <div className="flex flex-wrap gap-2">
                    {candidatos.map((dev) => {
                      const activo = newDevs.includes(dev.id);
                      return (
                        <label
                          key={dev.id}
                          className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs sm:text-sm cursor-pointer transition-colors ${
                            activo
                              ? 'bg-primary-50/70 border-primary-200 text-primary-900'
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={activo}
                            onChange={(e) => {
                              const marcado = e.target.checked;
                              setNewDevs((prev) =>
                                marcado ? [...prev, dev.id] : prev.filter((x) => x !== dev.id)
                              );
                              // CON EQUIPO el caso se adelanta a «En
                              // Progreso» (la regla de siempre), pero SÓLO
                              // si sigue en el default: lo que dice el
                              // selector es lo que manda.
                              if (marcado) {
                                setNewEstado((actual) =>
                                  actual === 'Abierto' &&
                                  estadosCatalogo.some(({ nombre }) => nombre === 'En Progreso')
                                    ? 'En Progreso'
                                    : actual
                                );
                              }
                            }}
                            className="h-4 w-4 rounded accent-primary"
                          />
                          <span className="font-semibold">{dev.name}</span>
                        </label>
                      );
                    })}
                    {candidatos.length === 0 ? (
                      <p className="text-xs text-slate-500 p-3 rounded-xl bg-slate-50 border border-slate-200">
                        Sin Devs cargados todavía.
                      </p>
                    ) : null}
                  </div>
                  {/* El aviso del alta: el último intento se quedó sin Devs.
                      Se esconde solo en cuanto se marca alguno. */}
                  {faltaDevs && newDevs.length === 0 ? (
                    <p className="mt-1.5 text-xs font-semibold text-red-700">
                      Elegí al menos un Dev para crear el caso.
                    </p>
                  ) : null}
                </div>
              )}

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
                  Descripción detallada (opcional)
                </label>
                <textarea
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

      {/* ===================================================================== */}
      {/* MODAL: EDITOR DE CATÁLOGOS (conceptos o estados) — renombrar y       */}
      {/* borrar, desde el propio sitio de cada uno: el campo del alta para     */}
      {/* los conceptos y el selector del detalle para los estados. Renombrar   */}
      {/* arrastra el nombre a los casos que lo traen: el caso guarda el nombre */}
      {/* y no el id.                                                          */}
      {/* ===================================================================== */}
      <Modal
        open={catalogoEditando !== null}
        onClose={() => setCatalogoEditando(null)}
        title={catalogoEditando === 'estados' ? 'Estados' : 'Conceptos'}
      >
        <p className="mb-3 text-xs leading-relaxed text-slate-500">
          Cambiá el nombre y guardá: los casos que ya lo traen se actualizan solos. Borrar sólo se
          puede si ningún caso lo está usando.
        </p>
        {filasCatalogo.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs font-semibold text-slate-500">
            {catalogoEditando === 'estados'
              ? 'Todavía no hay estados: creá el primero con «Otro…» en el selector de un caso.'
              : 'Todavía no hay conceptos: creá el primero en el campo del alta.'}
          </p>
        ) : (
          <ul className="space-y-2">
            {filasCatalogo.map((c) => {
              const valor = borradorCatalogo[c.id] ?? c.nombre;
              const cambiado = valor.trim() !== c.nombre;
              return (
                <li key={c.id} className="flex items-center gap-2">
                  <input
                    value={valor}
                    onChange={(e) =>
                      setBorradorCatalogo((b) => ({ ...b, [c.id]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void guardarFilaCatalogo(c);
                      }
                    }}
                    aria-label={`Nombre ${catalogoEditando === 'estados' ? 'del estado' : 'del concepto'} ${c.nombre}`}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-primary focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!cambiado}
                    onClick={() => void guardarFilaCatalogo(c)}
                    className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    Guardar
                  </button>
                  <button
                    type="button"
                    onClick={() => setBorrandoFila(c)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-50 cursor-pointer"
                  >
                    Borrar
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Modal>

      <Confirmar
        open={Boolean(borrandoFila)}
        texto={`¿Borrar ${catalogoEditando === 'estados' ? 'el estado' : 'el concepto'} «${borrandoFila?.nombre ?? ''}»? Sólo se puede si ningún caso lo está usando.`}
        textoConfirmar="Sí, borrar"
        onCancel={() => setBorrandoFila(null)}
        onConfirm={() => {
          if (borrandoFila) void borrarFilaCatalogo(borrandoFila);
        }}
      />
    </div>
  );
}
