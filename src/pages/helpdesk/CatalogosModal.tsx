/**
 * ESTADOS Y CONCEPTOS — el modal donde los Devs crean y borran los dos
 * catálogos del tablero.
 *
 * Antes eran DOS `CHECK` en la base (cuatro estados y nueve categorías
 * FIJOS): agregar uno exigía tocar el SQL y volver a aplicarlo. Ahora son
 * tablas —éste es su formulario— y el caso guarda el NOMBRE, así que
 * renombrar no toca el histórico; borrar sólo se deja si NINGÚN caso lo
 * está usando (lo dice el error que sube de la capa de datos).
 *
 * Presentación pura: recibe los catálogos ya cargados, avisa por callback
 * cada acción y pide al padre que recargue — el mismo contrato que
 * `Proyectos`.
 */
import { useState } from 'react';
import { Plus, Tags, Trash2, X } from 'lucide-react';
import { Confirmar, cn } from '../../components/ui';
import {
  borrarCategoriaHelpdesk,
  borrarEstadoHelpdesk,
  crearCategoriaHelpdesk,
  crearEstadoHelpdesk,
  type CatalogoHelpdesk,
} from '../../lib/data/helpdesk';

interface Props {
  estados: CatalogoHelpdesk[];
  conceptos: CatalogoHelpdesk[];
  onCerrar: () => void;
  /** El padre recarga los DOS catálogos (y los selectores que usan). */
  onRecargar: () => void;
  avisar: (mensaje: string) => void;
}

/** Qué se está borrando: el catálogo y la fila concreta. */
type PorBorrar = { tipo: 'estado' | 'concepto'; item: CatalogoHelpdesk } | null;

export function CatalogosModal({ estados, conceptos, onCerrar, onRecargar, avisar }: Props) {
  const [estadoNuevo, setEstadoNuevo] = useState('');
  const [conceptoNuevo, setConceptoNuevo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [porBorrar, setPorBorrar] = useState<PorBorrar>(null);

  const agregar = async (tipo: 'estado' | 'concepto', nombre: string) => {
    const limpio = nombre.trim();
    if (!limpio) {
      avisar('Escribí un nombre antes de agregarlo.');
      return;
    }
    setOcupado(true);
    try {
      if (tipo === 'estado') await crearEstadoHelpdesk(limpio);
      else await crearCategoriaHelpdesk(limpio);
      avisar(`«${limpio}» agregado a ${tipo === 'estado' ? 'estados' : 'conceptos'}.`);
      if (tipo === 'estado') setEstadoNuevo('');
      else setConceptoNuevo('');
      onRecargar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo agregar.');
    } finally {
      setOcupado(false);
    }
  };

  const confirmarBorrado = async () => {
    if (!porBorrar) return;
    const { tipo, item } = porBorrar;
    setOcupado(true);
    try {
      if (tipo === 'estado') await borrarEstadoHelpdesk(item.id);
      else await borrarCategoriaHelpdesk(item.id);
      avisar(`«${item.nombre}» borrado.`);
      setPorBorrar(null);
      onRecargar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo borrar.');
      setPorBorrar(null);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* CABECERA */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary flex items-center justify-center">
              <Tags className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-primary-900">
                Estados y conceptos del tablero
              </h3>
              <p className="text-[11px] text-slate-500">
                Los creás y borrás vos — los casos conservan el nombre que tenían
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="text-slate-500 hover:text-slate-700 p-1 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* LAS DOS COLUMNAS */}
        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <Catalogo
            titulo="Estados de un caso"
            ayuda="El orden es el de la lista; el estado inicial sigue siendo «Abierto»."
            items={estados}
            valor={estadoNuevo}
            onValor={setEstadoNuevo}
            onAgregar={() => void agregar('estado', estadoNuevo)}
            onBorrar={(item) => setPorBorrar({ tipo: 'estado', item })}
            ocupado={ocupado}
          />
          <Catalogo
            titulo="Conceptos del tablero"
            ayuda="Agrupan los casos en el dashboard, en el alta y en la tabla."
            items={conceptos}
            valor={conceptoNuevo}
            onValor={setConceptoNuevo}
            onAgregar={() => void agregar('concepto', conceptoNuevo)}
            onBorrar={(item) => setPorBorrar({ tipo: 'concepto', item })}
            ocupado={ocupado}
          />
        </div>

        <Confirmar
          open={!!porBorrar}
          texto={`¿Borrar «${porBorrar?.item.nombre ?? ''}»? Sólo se puede si ningún caso lo está usando — si lo tiene, cambiá esos casos primero.`}
          textoConfirmar="Borrar"
          onConfirm={() => void confirmarBorrado()}
          onCancel={() => setPorBorrar(null)}
        />
      </div>
    </div>
  );
}

/** Una columna del modal: la lista del catálogo + el campo para agregar. */
function Catalogo({
  titulo,
  ayuda,
  items,
  valor,
  onValor,
  onAgregar,
  onBorrar,
  ocupado,
}: {
  titulo: string;
  ayuda: string;
  items: CatalogoHelpdesk[];
  valor: string;
  onValor: (v: string) => void;
  onAgregar: () => void;
  onBorrar: (item: CatalogoHelpdesk) => void;
  ocupado: boolean;
}) {
  return (
    <section>
      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">{titulo}</h4>
      <p className="text-[11px] text-slate-400 mb-2.5">{ayuda}</p>

      <ul className="space-y-1.5 mb-3 max-h-56 overflow-y-auto pr-1">
        {items.length === 0 ? (
          <li className="text-xs text-slate-400 py-2">Todavía no hay ninguno cargado.</li>
        ) : (
          items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            >
              <span className="text-xs sm:text-sm font-semibold text-slate-700 truncate">
                {item.nombre}
              </span>
              <button
                type="button"
                onClick={() => onBorrar(item)}
                disabled={ocupado}
                aria-label={`Borrar ${item.nombre}`}
                title="Borrar (sólo si ningún caso lo usa)"
                className="text-slate-400 hover:text-rose-600 hover:bg-rose-50 p-1 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))
        )}
      </ul>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onAgregar();
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={valor}
          onChange={(e) => onValor(e.target.value)}
          placeholder="Nombre nuevo"
          className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm focus:bg-white focus:outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={ocupado}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white',
            'transition-colors hover:bg-primary-700 cursor-pointer disabled:opacity-50'
          )}
        >
          <Plus className="w-3.5 h-3.5 stroke-[3]" />
          Agregar
        </button>
      </form>
    </section>
  );
}
