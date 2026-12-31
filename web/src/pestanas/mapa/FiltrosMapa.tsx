import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { pedir } from '../../api/api';
import { cuentaActivos, filtroVacio, ponerFiltro, tieneColumna, useEstado } from '../../estado/estado';
import { fmt } from '../../lib/formato';
import { useMovil } from '../../lib/movil';
import { Hoja } from '../../armazon/Hoja';
import { Boton, Etiqueta, Ficha } from '../../componentes/controles';
import { SelectorFechas } from '../../componentes/SelectorFechas';
import { COL_FECHA } from './hoy';
import { useConsultaDelMapa } from './vistas';

/*
 * Filtros del Mapa: la fecha de lectura (periodos rapidos o desde y hasta) y,
 * por cada columna, sus valores mas comunes (con cuantos medidores tiene cada
 * uno en la vista); un toque elige o saca. En el celular, una hoja que sube
 * desde abajo; en la PC, centrada.
 */

/** Columnas que se pueden filtrar desde el boton Filtros (las que tenga la vista). */
const FILTROS: Array<[string, string]> = [
  ['zona', 'Zona'],
  ['partido', 'Partido'],
  ['localidad', 'Localidad'],
  ['ciclo', 'Ciclo'],
  ['estado_ruta', 'Estado de la ruta'],
  ['estado', 'Estado del medidor'],
  ['lector', 'Lector'],
];

/** Cuantos de esos filtros estan puestos (con la fecha de lectura). */
export function useFiltrosPuestos(): number {
  const cols = useEstado((e) => e.cols);
  return [COL_FECHA, ...FILTROS.map(([c]) => c)].filter((c) => tieneColumna(c) && cuentaActivos(cols[c]) > 0).length;
}

function GrupoDeFiltro({ col, titulo }: { col: string; titulo: string }) {
  const movil = useMovil();
  // Los valores sin el propio filtro, para poder elegir otros.
  const spec = useConsultaDelMapa({ sinColumna: col, sinOrden: true });
  const elegidos = useEstado((e) => e.cols[col]?.values) ?? [];
  const r = useQuery({ queryKey: ['filtros-mapa', col, spec], queryFn: ({ signal }) => pedir('facets', { ...spec, col, limit: 60, includeEmpty: false }, signal) });
  if (!r.data?.values.length) return null;
  return (
    <Box className="facet" sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 2, pt: 1.5, pb: '4px' }}>
      <Etiqueta>{titulo}</Etiqueta>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: movil ? 1 : '6px' }}>
        {r.data.values.map((v) => {
          const on = elegidos.includes(v.value);
          return (
            <Ficha
              key={v.value}
              activa={on}
              cuenta={fmt(v.count)}
              onClick={() => {
                const actual = useEstado.getState().cols[col]?.values ?? [];
                ponerFiltro(col, { values: on ? actual.filter((x) => x !== v.value) : [...actual, v.value] });
              }}
            >
              {v.value}
            </Ficha>
          );
        })}
      </Box>
    </Box>
  );
}

export function FiltrosMapa({ abierta, onCerrar }: { abierta: boolean; onCerrar: () => void }) {
  const f = useEstado((e) => e.cols[COL_FECHA]) ?? filtroVacio();
  const hayFecha = tieneColumna(COL_FECHA);
  const grupos = FILTROS.filter(([c]) => tieneColumna(c));
  return (
    <Hoja titulo="Filtros" abierta={abierta} onCerrar={onCerrar} ancho={560} pie={<Boton primario onClick={onCerrar}>Listo</Boton>}>
      <Box sx={{ pb: 2 }}>
        {hayFecha ? (
          <Box className="facet" sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 2, pt: 1.5 }}>
            <Etiqueta>
              <span title="Los medidores leídos en esas fechas">Fecha de lectura</span>
            </Etiqueta>
            <SelectorFechas apilado rango={{ desde: f.desde, hasta: f.hasta }} onCambiar={(r) => ponerFiltro(COL_FECHA, { desde: r.desde, hasta: r.hasta })} />
          </Box>
        ) : null}
        {grupos.map(([c, t]) => (
          <GrupoDeFiltro key={c} col={c} titulo={t} />
        ))}
        {!hayFecha && !grupos.length ? <Box sx={{ p: 2, color: 'var(--ap)' }}>No hay filtros para estos datos.</Box> : null}
      </Box>
    </Hoja>
  );
}
