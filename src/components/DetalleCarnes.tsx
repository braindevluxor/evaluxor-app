import { cn } from './ui'
import { TOLERANCIA_CARNES, type ResultadoCarnes } from '../lib/cierresCarnes'

/**
 * EL DETALLE DE DISTRIBUCIÓN DE CARNES
 * -------------------------------------
 * Una fila por tienda con SU % en cada segmento y el color de si cayó
 * dentro de la banda (verde) o no (rojo), más los puntos que se ganó y su
 * %. Es la MISMA cuenta que da el % del punto, desarmada: si acá no
 * cuadra, el número de la fila tampoco.
 *
 * Las columnas salen de la hoja `porcentaje` (segmento · PTOS · sugerido)
 * y las filas de la `distribucion`, en el orden del archivo — el cruce de
 * nombres con el catálogo lo hace la tabla «Por sucursal» del PDF.
 */
export function DetalleCarnes({ r, creado }: { r: ResultadoCarnes; creado: string }) {
  return (
    <div>
      <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
        {`Desglose por sucursal · ${creado}`}
      </p>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[720px] text-xs">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="py-1 pr-4">Sucursal</th>
              {r.segmentos.map((s) => (
                <th
                  key={s.nombre}
                  className="py-1 pr-4 text-right"
                  title={`${s.nombre}: sugiere ${s.sugerido}% y admite de ${s.bandaMin}% a ${s.bandaMax}% · paga ${s.ptos} ptos`}
                >
                  {s.nombre}
                  <span className="block font-normal normal-case text-slate-300">
                    {s.ptos} ptos · {s.sugerido}%
                  </span>
                </th>
              ))}
              <th className="py-1 pr-4 text-right">Puntos</th>
              <th className="py-1 text-right">%</th>
            </tr>
          </thead>
          <tbody>
            {/* EL TOTAL DEL PERÍODO: el MISMO número que declara el punto
                —el promedio simple de las tiendas de abajo. */}
            <tr className="border-b-2 border-slate-300">
              <td className="py-1.5 pr-4 font-black text-slate-900">Total del período</td>
              <td colSpan={r.segmentos.length + 1} className="py-1.5 pr-4 text-right font-black text-slate-900">
                {`${r.sucursales.length} sucursales · ${r.totalPtos} puntos en juego`}
              </td>
              <td className="py-1.5 text-right font-black tabular-nums text-slate-900">
                {r.porcentaje ?? '—'}%
              </td>
            </tr>
            {r.sucursales.map((s) => (
              <tr key={s.sucursal} className="border-t border-slate-100">
                <td className="py-1.5 pr-4 font-semibold text-slate-700">{s.sucursal}</td>
                {r.segmentos.map((seg) => {
                  const celda = s.celdas.find((c) => c.segmento === seg.nombre)
                  // Sin número en la celda no se evaluó: no es rojo, es
                  // «no hay dato» — no se le restan puntos a la tienda.
                  if (!celda) {
                    return (
                      <td key={seg.nombre} className="py-1.5 pr-4 text-right text-slate-400">
                        —
                      </td>
                    )
                  }
                  return (
                    <td
                      key={seg.nombre}
                      className={cn(
                        'py-1.5 pr-4 text-right font-bold tabular-nums',
                        celda.ok ? 'text-emerald-600' : 'text-red-600'
                      )}
                      title={
                        celda.ok
                          ? `${celda.real}% está dentro de ${seg.bandaMin}–${seg.bandaMax}%: gana ${seg.ptos} ptos`
                          : `${celda.real}% está fuera de ${seg.bandaMin}–${seg.bandaMax}%: no gana nada`
                      }
                    >
                      {celda.real}%
                    </td>
                  )
                })}
                <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-700">
                  {s.ptos}/{r.totalPtos}
                </td>
                <td
                  className={cn(
                    'py-1.5 text-right font-bold tabular-nums',
                    s.porcentaje >= 100 ? 'text-emerald-600' : 'text-red-600'
                  )}
                >
                  {s.porcentaje}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        Cada celda es el <b>% de esa tienda en ese segmento</b>, contra la banda del sugerido con{' '}
        <b>{TOLERANCIA_CARNES} puntos</b> de tolerancia para arriba y para abajo. En <b>verde</b> cayó
        dentro y la tienda gana los <b>PTOS</b> de esa columna; en rojo, no. Sus puntos sobre los{' '}
        {r.totalPtos} en juego dan el % de la tienda, y el del punto es el <b>promedio simple</b> de las
        sucursales del archivo —cada una pesa lo mismo—. Las celdas sin número no se evalúan y no le
        restan puntos a nadie.
      </p>
    </div>
  )
}
