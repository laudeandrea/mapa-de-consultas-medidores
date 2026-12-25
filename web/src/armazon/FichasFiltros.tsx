import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import type { TextOp } from '@visualizador/shared/contrato';
import { rangoEnTexto } from '@visualizador/shared/reglas/fechas';
import { cuentaActivos, ponerFiltro, ponerOrden, quitarFiltros, useEstado } from '../estado/estado';
import { useMovil } from '../lib/movil';
import { Etiqueta, Ficha } from '../componentes/controles';

/*
 * Los filtros puestos arriba (la busqueda, cada columna de la Lista, el orden),
 * como fichas: cada una se quita con su cruz, y todos juntos con "Quitar
 * todos" (el unico lugar: el boton Limpiar filtros de la barra se saco por
 * repetido, el usuario 2026-10-07). Se ven en el Mapa. Solo aparece si hay alguno (en el celular, no con la busqueda
 * sola: el buscador ya la muestra).
 */

const OPERACION: Record<TextOp, string> = { contains: 'contiene', equals: 'es', starts: 'empieza con', ends: 'termina con', regex: 'coincide con' };

interface FichaFiltro {
  clave: string;
  etiqueta: string;
  texto: string;
  quitar: () => void;
}

export function FichasFiltros() {
  const movil = useMovil();
  const meta = useEstado((e) => e.meta);
  const search = useEstado((e) => e.search);
  const cols = useEstado((e) => e.cols);
  const sort = useEstado((e) => e.sort);
  const fichas: FichaFiltro[] = [];
  if (search.trim()) fichas.push({ clave: 'busqueda', etiqueta: 'Búsqueda', texto: search.trim(), quitar: () => useEstado.setState({ search: '' }) });
  for (const col of meta.columns) {
    const f = cols[col.name];
    if (!f || cuentaActivos(f) === 0) continue;
    if (f.values.length) {
      const texto = f.values.length <= 2 ? f.values.map((v) => v || '(vacío)').join(', ') : `${f.values.length} valores`;
      fichas.push({ clave: `${col.name}-v`, etiqueta: col.label, texto, quitar: () => ponerFiltro(col.name, { values: [] }) });
    }
    if (f.text.trim()) fichas.push({ clave: `${col.name}-t`, etiqueta: col.label, texto: `${f.negate ? 'no ' : ''}${OPERACION[f.op]} "${f.text.trim()}"`, quitar: () => ponerFiltro(col.name, { text: '' }) });
    if (f.min.trim() || f.max.trim()) fichas.push({ clave: `${col.name}-r`, etiqueta: col.label, texto: `${f.min || '…'} a ${f.max || '…'}`, quitar: () => ponerFiltro(col.name, { min: '', max: '' }) });
    if (f.empty) {
      const texto = col.name === meta.lat && f.empty === 'empty' ? 'sin ubicación' : f.empty === 'empty' ? 'vacíos' : 'con datos';
      fichas.push({ clave: `${col.name}-e`, etiqueta: col.label, texto, quitar: () => ponerFiltro(col.name, { empty: '' }) });
    }
    if (f.desde || f.hasta) fichas.push({ clave: `${col.name}-f`, etiqueta: col.label, texto: rangoEnTexto(f.desde, f.hasta), quitar: () => ponerFiltro(col.name, { desde: '', hasta: '' }) });
  }
  if (sort.length) {
    const texto = sort.map((s) => `${meta.columns.find((m) => m.name === s.col)?.label ?? s.col} ${s.dir === 'asc' ? '↑' : '↓'}`).join(', ');
    fichas.push({ clave: 'orden', etiqueta: 'Orden', texto, quitar: () => ponerOrden([]) });
  }
  // En el celular, con la busqueda sola no va: el buscador de arriba ya la muestra, con su cruz para borrarla (y la
  // franja le sacaba 50 px al mapa; 2026-11-05).
  if (!fichas.length || (movil && fichas.length === 1 && fichas[0]!.clave === 'busqueda')) return null;
  return (
    <Box id="filters-bar" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minHeight: movil ? 48 : 36, px: movil ? '12px' : 2, py: '4px', background: 'var(--s1)', borderBottom: '1px solid var(--bd)', flexShrink: 0 }}>
      {movil ? null : <Etiqueta>Filtros</Etiqueta>}
      <Box id="active-filters" sx={{ display: 'flex', gap: '6px', flex: 1, minWidth: 0, overflowX: 'auto', scrollbarWidth: 'none', ...(movil ? {} : { flexWrap: 'wrap' }) }}>
        {fichas.map((f) => (
          <Ficha key={f.clave} activa cerrar titulo="Quitar este filtro" onClick={f.quitar}>
            <span>
              {`${f.etiqueta}: `}
              <strong style={{ fontWeight: 600 }}>{f.texto}</strong>
            </span>
          </Ficha>
        ))}
      </Box>
      <ButtonBase
        id="btn-quitar-filtros"
        title="Quitar la búsqueda, los filtros y el orden"
        onClick={() => {
          quitarFiltros();
          ponerOrden([]);
        }}
        sx={{ color: 'var(--ac)', font: `500 ${movil ? 14 : 12.5}px var(--sans)`, whiteSpace: 'nowrap', flexShrink: 0, px: '4px', minHeight: movil ? 44 : 'auto' }}
      >
        Quitar todos
      </ButtonBase>
    </Box>
  );
}
