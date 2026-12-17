import type { ContraDatoConciliacion } from './scoring'

export type Rol = 'SIN_ROL' | 'LIDER' | 'EVALUADOR' | 'GERENTE_S' | 'GERENTE_C' | 'GERENTE_TH' | 'JUEZ' | 'DEVELOPER' | 'COOR_ACU' | 'AUD_EX' | 'ANALITICS_COST'

export type TipoItem =
  | 'CHECKLIST'
  | 'CUMPLE_NO_CUMPLE'
  | 'CONCILIACION'
  | 'LISTA_COLABORADORES'
  | 'UNIDAD_CHECKLIST'
  | 'PLANO_XY'
  | 'CONTENEDOR'

export type FiltroColaboradores = 'ACTIVOS' | 'INACTIVOS' | 'TODOS'

export interface Sucursal {
  id: string
  nombre: string
  shop_id: string | null
  branch_id: string | null
  direccion: string | null
  gerente_id: string | null
  activa: boolean
  created_at: string
  /** Gerente (perfil) embebido por el join en el catálogo/evaluación. Opcional: solo está cuando se hace el join. */
  gerente?: { id?: string; nombre: string } | null
  /**
   * Parámetros operativos: cuántos equipos de cada tipo tiene la tienda. Son
   * columnas porque son cinco contadores fijos, siempre presentes; los
   * computadores (con nombre) y los permisos (con vigencia) son listas y viven
   * en `sucursal_computadores` y `sucursal_permisos`.
   *
   * Opcionales en el tipo: el catálogo cacheado offline (IndexedDB) puede tener
   * filas guardadas antes de la migración; al leerlos usar `?? 0`.
   */
  equipos_pos?: number | null
  verificadores_precio?: number | null
  pantallas_publicitarias?: number | null
  cabezales?: number | null
  pda?: number | null
}

/** Computador de la sucursal: el puesto importa (RRHH, Recibidor…), por eso lleva nombre. */
export type TipoComputador = 'ADMINISTRATIVO' | 'OPERATIVO'

export interface SucursalComputador {
  id: string
  sucursal_id: string
  nombre: string
  tipo: TipoComputador
  /** Equipos en ese mismo puesto (2 cajas con el mismo nombre no duplican la fila). */
  cantidad: number
  created_at: string
}

/**
 * Permiso operativo que la tienda debe tener al día: sanitario, de bomberos,
 * municipal… `vigente` es la marca rápida de «aplica hoy» y `vence` la fecha
 * con la que se avisa lo que está por vencer o vencido.
 */
export interface SucursalPermiso {
  id: string
  sucursal_id: string
  nombre: string
  numero: string | null
  vigente: boolean
  emision: string | null
  vence: string | null
  observacion: string | null
  created_at: string
}

/**
 * Departamento/área de la organización (Mercadeo, Taller, Talento Humano,
 * Administración...). Es la unidad que se evalúa en la oficina: NO es una
 * sucursal, por eso vive en su tabla y no en `sucursales`.
 */
export interface Departamento {
  id: string
  nombre: string
  activa: boolean
  created_at: string
}

export interface Profile {
  id: string
  email: string
  usuario: string
  nombre: string
  rol: Rol
  sucursal_id: string | null
  activo: boolean
  intentos_fallidos?: number
  bloqueado?: boolean
  /** El trabajador de la nómina con el que está «casado»: de ahí salen
   *  sus datos completos (cédula, cargo, sucursal). `null` = sin vincular. */
  trabajador_nacionalidad?: string
  trabajador_dni?: number | null
  /** Última vez que el usuario logró subir datos del dispositivo a la nube. */
  ultima_sync?: string | null
  created_at: string
  updated_at: string
}

export interface Invitacion {
  id: string
  email: string
  usuario: string
  rol: Exclude<Rol, 'SIN_ROL'>
  sucursal_id: string | null
  token: string
  usado: boolean
  created_by: string | null
  created_at: string
}

export interface Asignacion {
  id: string
  evaluador_id: string
  sucursal_id: string
  activa: boolean
  created_by: string | null
  created_at: string
}

export interface AsignacionModulo {
  id: string
  evaluador_id: string
  modulo_id: string
  activa: boolean
  created_by: string | null
  created_at: string
}

export interface SucursalModulo {
  id: string
  sucursal_id: string
  modulo_id: string
  activa: boolean
  created_at: string
}

export interface SucursalItem {
  id: string
  sucursal_id: string
  item_id: string
  activa: boolean
  created_at: string
}

export interface SucursalOpcion {
  id: string
  sucursal_id: string
  item_id: string
  opcion_id: string
  activa: boolean
  created_at: string
}

// Los tres gemelos de la configuración por sucursal, para la configuración de
// un DEPARTAMENTO centralizado. Misma semántica en los tres: sin filas activas
// aplica todo; con filas, solo lo marcado.
export interface DepartamentoModulo {
  id: string
  departamento_id: string
  modulo_id: string
  activa: boolean
  created_at: string
}

export interface DepartamentoItem {
  id: string
  departamento_id: string
  item_id: string
  activa: boolean
  created_at: string
}

export interface DepartamentoOpcion {
  id: string
  departamento_id: string
  item_id: string
  opcion_id: string
  activa: boolean
  created_at: string
}

export interface Modulo {
  id: string
  nombre: string
  descripcion: string
  /** Nombre de un icono Lucide usado para identificar visualmente el módulo. */
  icono?: string
  orden: number
  activo: boolean
  /** Compartido: varios evaluadores pueden llenarlo a la vez (colaboración en vivo). No compartido = un solo evaluador. */
  compartido?: boolean
  /**
   * Marca de módulo-herramienta externa (ej. 'REVISION_PRE_ENTREGA'). NULL o
   * ausente = módulo normal de evaluación. Las herramientas no entran en la
   * puntuación ni en la lista de /evaluar; sí se configuran en Ítems de evaluación.
   */
  herramienta?: string | null
  created_at: string
}

/** Estado de un permiso de sucursal derivado de su fecha de vencimiento contra «hoy». */
export type EstadoPermiso = 'SIN_FECHA' | 'VIGENTE' | 'POR_VENCER' | 'VENCIDO'

export interface Opcion {
  id: string
  etiqueta: string
  /** Responsable único (formato anterior). Se migra a `responsables` al editar el ítem. */
  responsable?: string
  /** Responsables del check: admite varios. Si viene vacío se usa `responsable`. */
  responsables?: string[]
  /**
   * Puntos propios de la opción (CHECKLIST y LISTA_COLABORADORES; hasta 3
   * decimales, mínimo 0.001). Si TODAS las opciones del ítem tienen puntos, la
   * puntuación se reparte entre ellas: en el CHECKLIST sobre la fracción del
   * ítem, y en el LISTA_COLABORADORES dentro de cada trabajador (promedio de
   * puntos obtenidos sobre los aplicables por persona).
   */
  puntos?: number
  /** Tipo de respuesta (solo CHECKLIST): 'CHECK' (casilla) o 'RANGO' (valor numérico con mínimo aceptable). */
  tipo_respuesta?: 'CHECK' | 'RANGO'
  /** Valor mínimo aceptable para considerar cumplida una opción de tipo RANGO. */
  minimo?: number
  /** Tope derecho de la barra de rango (0 → máximo). Si se omite, se usa el máximo por defecto (2× mínimo, mínimo 100). */
  maximo?: number
  /** Unidad opcional del valor del rango (ej: cm, litros). */
  unidad?: string
  /**
   * Opción generada desde los permisos de la sucursal (`item.permisos_sucursal`):
   * fecha de vencimiento del permiso, como texto `YYYY-MM-DD` para comparar sin
   * desplazamientos por zona horaria.
   */
  vence?: string | null
  /** Estado del permiso contra la fecha de hoy. Un permiso VENCIDO nunca cuenta como cumplido, aunque el evaluador lo marque. */
  estado_permiso?: EstadoPermiso
  /**
   * Foto referencial del punto (sólo CHECKLIST): URL pública en el bucket
   * `modulos-fotos`, opcional. La adjunta el Líder en Config → Ítems y la
   * evaluación la pinta junto al punto —un listado de cortes de carne con
   * su corte fotografiado— para que el evaluador no confunda. Informativa:
   * no afecta el puntaje.
   */
  foto?: string | null
}

export interface Item {
  id: string
  modulo_id: string
  tipo: TipoItem
  texto: string
  /**
   * Descripción opcional aparte del enunciado: texto auxiliar (contexto,
   * criterio o ayuda) que se muestra debajo de `texto` en la evaluación y en
   * el detalle. Vacío = no se muestra nada. Informativa: no afecta el puntaje.
   */
  descripcion?: string | null
  opciones: Opcion[] | null
  colaboradores_filtro?: FiltroColaboradores | null
  responsables?: string[]
  orden: number
  requerido: boolean
  activo: boolean
  /** Peso del ítem en el módulo (hasta 3 decimales). En secciones (CONTENEDOR) es el peso del grupo en el módulo: sus hijos suman el 100% del grupo y el % logrado se aplica sobre este peso. */
  puntaje?: number
  /** Id del ítem CONTENEDOR (sección) que agrupa este ítem. Un solo nivel de anidación. */
  padre_id?: string | null
  /** API configurada en una sección (CONTENEDOR): al agregar un registro se consulta (vehiculos | productos | trabajadores). */
  api_id?: string | null
  /** Valores (campos) que se traen de la API y se guardan con cada registro. */
  api_campos?: string[] | null
  /** Permite repetir el mismo valor identificador en los registros de una sección API. */
  permitir_duplicados?: boolean | null
  /** UNIDAD_CHECKLIST: repetible (default) permite cargar el checklist varias veces (una unidad por carga); false lo carga una sola vez. */
  repetible?: boolean | null
  /** CONCILIACION: dato del sistema que se usa como teórica de referencia al escanear (soh → stock o finalBase → precio de venta, que es la base más el impuesto). Se configura al crear el ítem en Config. */
  contra_dato?: ContraDatoConciliacion | null
  /**
   * CHECKLIST: origen de la lista de opciones. `null` = lista manual escrita en
   * `opciones`. `TODOS` = se genera desde los permisos ACTIVOS de la sucursal
   * (la marca `vigente`); `VENCIDOS` = sólo los que ya pasaron su fecha. La
   * lista es viva: se arma en cada render contra los permisos actuales y la
   * fecha de hoy, por eso un permiso INACTIVO nunca aparece en la evaluación.
   */
  permisos_sucursal?: 'TODOS' | 'VENCIDOS' | null
  /**
   * CHECKLIST / UNIDAD_CHECKLIST: doble check. Cada punto se marca dos veces:
   * «Existe» (está en la tienda) y «Correcto» (vigente / en funcionamiento). Sin
   * las dos marcas el punto no puntúa. Se configura por ítem en Config → Ítems.
   */
  doble_check?: boolean | null
  /**
   * Precarga desde la última visita: `true` (default) copia el dato de la
   * visita anterior al abrir una evaluación nueva (sección → sus registros;
   * hijo → su respuesta dentro del registro; suelto → su respuesta directa).
   * Se configura por ítem en Config → Ítems. El LISTA_COLABORADORES queda
   * fuera siempre (la rotación de personal hace inútil la lista vieja).
   */
  precarga?: boolean | null
  created_at: string
}

export type EstadoEvaluacion = 'PROGRAMADA' | 'ACTIVA' | 'CERRADA'

export interface Evaluacion {
  id: string
  offline_uuid: string
  /** Unidad de la evaluación: una sucursal O un departamento centralizado. */
  sucursal_id: string | null
  /** Idem, cuando la evaluación es de departamento (exactamente una de las dos). */
  departamento_id: string | null
  aperturada_por: string
  fecha: string
  estado: EstadoEvaluacion
  puntuacion: number | null
  comentario_general: string | null
  abierta_en: string | null
  cerrada_en: string | null
  created_at: string
}

export interface Respuesta {
  id: string
  evaluacion_id: string
  item_id: string
  /** Instancia (registro) del ítem CONTENEDOR al que pertenece esta respuesta. null = ítem respondido directamente. */
  instancia_id?: string | null
  /**
   * El TIPO del ítem con el que se contestó. Si alguien cambia el tipo del
   * ítem después, la pantalla lee esta respuesta con el suyo y no con el
   * actual — sin esto, las evaluaciones viejas parecían vaciarse.
   * `null` en filas anteriores a este campo: manda el tipo actual.
   */
  tipo?: string | null
  valor: unknown
  respondido_por: string | null
  created_at: string
}

/** Registro repetible de una sección (CONTENEDOR): ej. un vehículo, un producto… identificado por `etiqueta` (texto libre). */
export interface InstanciaGrupo {
  id: string
  evaluacion_id: string
  item_id: string
  etiqueta: string
  orden: number
  /** API que trajo los datos del registro (si la sección la tiene configurada). */
  api_id?: string | null
  /** Valores guardados desde la API (según items.api_campos de la sección). Informativos, no afectan el puntaje. */
  datos?: Record<string, unknown> | null
  created_at: string
}

export interface Foto {
  id: string
  evaluacion_id: string
  item_id: string
  /** Registro (instancia) de la sección repetible al que pertenece la foto, si aplica. */
  instancia_id?: string | null
  path: string
  created_at: string
}

export type VistaEvaluacion = Evaluacion & {
  sucursal?: Pick<Sucursal, 'id' | 'nombre' | 'shop_id' | 'branch_id' | 'direccion'> | null
  departamento?: Pick<Departamento, 'id' | 'nombre'> | null
  aperturador?: Pick<Profile, 'id' | 'nombre'> | null
}

/**
 * Revisión Pre-Entrega (herramienta): check list de entrega de vehículo, fuera
 * del flujo de `evaluaciones`. Vive en su propia tabla `revision_pre_entrega`.
 *
 * En el dispositivo se guarda como `PreEntregaRecord` (`offline/db.ts`), que es
 * esta misma fila pero con `created_at`/`updated_at` en milisegundos, más
 * `photoIds` (fotos aún sin subir) y `sync` (pendiente de subir).
 */
export interface RevisionPreEntrega {
  id: string
  evaluador_id: string
  /**
   * La pre-entrega siempre es de una sucursal; la inspección no tiene (se hace
   * en el taller, en la calle, donde esté el vehículo), así que va en null.
   */
  sucursal_id: string | null
  modulo_id: string | null
  placa: string
  /** Datos del vehículo traídos de la API de flota (o capturados a mano). */
  vehiculo: Record<string, unknown>
  /** Datos del chofer: los de la API de trabajadores o los capturados a mano. */
  chofer: Record<string, unknown>
  /** Firma del chofer como data URL (la imprime el PDF). */
  chofer_firma: string | null
  observaciones: string | null
  /** Respuestas del check list: `{ [item_id]: <valor de ItemRenderer> }`. */
  respuestas: Record<string, unknown>
  estado: 'BORRADOR' | 'FINALIZADA'
  /** Fecha calendario (YYYY-MM-DD) de la entrega. */
  fecha: string
  created_at: string
  updated_at: string
}