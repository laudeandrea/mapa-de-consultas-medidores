import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ColumnMeta, FacetValue, SortSpec } from '@visualizador/shared/contrato';
import { esFecha, fechaVisible } from '@visualizador/shared/reglas/fechas';
import { pedir } from '../../api/api';
import { filtroVacio, ponerFiltro, ponerOrden, useEstado } from '../../estado/estado';
import { fmt, fold } from '../../lib/formato';
import { useMovil } from '../../lib/movil';
import { Boton, Campo, Etiqueta } from '../../componentes/controles';
import { SelectorFechas } from '../../componentes/SelectorFechas';
import { useConsultaDelMapa } from './vistas';

/*
 * La lista desplegable de una columna de la Lista, como en una planilla (la
 * misma de la version anterior, src/client/filtro-columna.ts): ordenar,
 * buscar entre sus valores y tildar cuales se ven (con cuantos medidores tiene
 * cada uno en la vista, sin contar el propio filtro para poder sumar otros).
 * Cada casilla se aplica en el momento. Con un texto buscado se pueden elegir
 * de una vez todos los valores que lo contienen (sirve para direcciones o
 * lectores). Una columna de fechas (fecha de lectura, fin del ciclo) tiene
 * ademas, arriba, el periodo. En la PC se abre al hacer clic en el titulo de
 * la columna; en el celular, desde las fichas de columnas que van arriba de
 * las tarjetas, en una hoja.
 */

/** Cuantos valores lista la ventana; con mas, se busca escribiendo. */
const VALORES_MAX = 300;

/** Los textos de los dos ordenes de una columna. */
export function textosDeOrden(col: ColumnMeta, deFechas: boolean): [string, string] {
  if (deFechas) return ['Más viejo primero', 'Más nuevo primero'];
  return col.kind === 'number' ? ['Menor a mayor', 'Mayor a menor'] : ['A → Z', 'Z → A'];
}

/** "Medidor ↑": el orden de la lista en pocas palabras (o "" sin orden). */
export function ordenEnTexto(sort: SortSpec[], etiqueta: (col: string) => string): string {
  return sort.map((s) => `${etiqueta(s.col)} ${s.dir === 'asc' ? '↑' : '↓'}`).join(', ');
}

export function FiltroColumna({ col, alOrdenar, enfocar }: { col: ColumnMeta; alOrdenar: () => void; enfocar?: boolean }) {
  const movil = useMovil();
  const sort = useEstado((e) => e.sort);
  const f = useEstado((e) => e.cols[col.name]) ?? filtroVacio();
  const [texto, setTexto] = useState('');
  const [q, setQ] = useState('');
  const buscar = useRef<HTMLInputElement>(null);
  // Si la columna es de fechas se sabe con los primeros valores (y no cambia).
  const [deFechas, setDeFechas] = useState<boolean | null>(null);
  const spec = useConsultaDelMapa({ sinColumna: col.name, sinOrden: true });

  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), 200);
    return () => clearTimeout(t);
  }, [texto]);
  useEffect(() => {
    if (enfocar) buscar.current?.focus();
  }, [enfocar]);

  const valores = useQuery({
    queryKey: ['facets-columna', col.name, q, spec],
    queryFn: ({ signal }) => pedir('facets', { ...spec, col: col.name, q, limit: VALORES_MAX, order: 'value', includeEmpty: q === '' }, signal),
    placeholderData: keepPreviousData,
  });
  const res = valores.data;

  useEffect(() => {
    if (deFechas !== null || !res || q) return;
    const conValor = res.values.filter((v) => v.value).slice(0, 30);
    setDeFechas(conValor.length > 0 && conValor.every((v) => esFecha(v.value)));
  }, [res, q, deFechas]);

  const [asc, desc] = textosDeOrden(col, deFechas === true);
  const ordenar = (dir: 'asc' | 'desc', t: string) => {
    const on = sort.length === 1 && sort[0]!.col === col.name && sort[0]!.dir === dir;
    return (
      <Boton
        aria-pressed={on}
        onClick={() => {
          ponerOrden([{ col: col.name, dir }]);
          alOrdenar();
        }}
        sx={{ flex: 1, ...(on ? { borderColor: 'var(--acln)', background: 'var(--acbg)', fontWeight: 600 } : {}) }}
      >
        {t}
      </Boton>
    );
  };

  // Lo tildado va primero, aunque no este entre los listados (para poder sacarlo).
  const elegidos = new Set(f.values);
  const cuenta = new Map((res?.values ?? []).map((v) => [v.value, v.count]));
  const lista: FacetValue[] = [
    ...f.values.filter((v) => !q || fold(v).includes(fold(q))).map((v) => ({ value: v, count: cuenta.get(v) ?? 0 })),
    ...(res?.values ?? []).filter((v) => !elegidos.has(v.value)),
  ];
  const hayFiltro = f.values.length > 0 || f.text.trim() !== '' || !!f.desde || !!f.hasta;
  const fs = movil ? '15px' : '12.5px';

  return (
    <Box className="filtro-col" sx={{ display: 'flex', flexDirection: 'column', gap: 1, minHeight: 0, p: movil ? 2 : 0 }}>
      <Box sx={{ display: 'flex', gap: '6px' }}>
        {ordenar('asc', asc)}
        {ordenar('desc', desc)}
      </Box>
      {deFechas ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <Etiqueta>Período</Etiqueta>
          <SelectorFechas apilado rango={{ desde: f.desde, hasta: f.hasta }} onCambiar={(r) => ponerFiltro(col.name, { desde: r.desde, hasta: r.hasta })} />
          <Etiqueta sx={{ mt: '4px' }}>O elegí valores</Etiqueta>
        </Box>
      ) : null}
      <Campo
        ref={buscar}
        type="search"
        icono="buscar"
        placeholder="Buscar un valor…"
        aria-label={`Buscar entre los valores de ${col.label}`}
        value={texto}
        onChange={(ev) => setTexto(ev.currentTarget.value)}
        ancho="100%"
      />
      {f.text.trim() || q || hayFiltro ? (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
          {f.text.trim() ? (
            <>
              <Box component="span" sx={{ font: `${fs} var(--sans)`, color: 'var(--tx2)' }}>{`${f.negate ? 'No contiene' : 'Contiene'} «${f.text.trim()}»`}</Box>
              <Boton onClick={() => ponerFiltro(col.name, { text: '' })}>Quitar</Boton>
            </>
          ) : null}
          {q ? (
            <Boton
              primario
              titulo="Deja todos los valores que contienen lo escrito, aunque sean muchos"
              onClick={() => {
                ponerFiltro(col.name, { values: [], text: q, op: 'contains', negate: false });
                setTexto('');
                setQ('');
              }}
            >{`Todos los que dicen «${q}»`}</Boton>
          ) : null}
          {hayFiltro ? <Boton onClick={() => ponerFiltro(col.name, { values: [], text: '', desde: '', hasta: '' })}>Ver todos (sin filtro)</Boton> : null}
        </Box>
      ) : null}
      <Box role="group" aria-label={`Valores de ${col.label}`} sx={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--bd)', borderRadius: '2px', overflowY: 'auto', maxHeight: movil ? 'none' : 300, minHeight: 0 }}>
        {!res ? (
          <Box sx={{ p: 1, color: 'var(--ap)', font: `${fs} var(--sans)` }}>{valores.error ? (valores.error as Error).message : 'Cargando…'}</Box>
        ) : lista.length === 0 ? (
          <Box sx={{ p: 1, color: 'var(--ap)', font: `${fs} var(--sans)` }}>{q ? `Ningún valor dice «${q}».` : 'No hay valores.'}</Box>
        ) : (
          lista.map((v, i) => (
            <Box
              key={v.value}
              component="label"
              sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: movil ? 44 : 28, px: 1, borderTop: i ? '1px solid var(--bd)' : 0, font: `${fs} var(--sans)`, color: 'var(--tx)', cursor: 'pointer', '&:hover': { background: 'var(--hov)' } }}
            >
              <input
                type="checkbox"
                checked={elegidos.has(v.value)}
                onChange={(ev) => {
                  const actual = useEstado.getState().cols[col.name]?.values ?? [];
                  ponerFiltro(col.name, { values: ev.currentTarget.checked ? [...actual, v.value] : actual.filter((x) => x !== v.value) });
                }}
                style={{ accentColor: 'var(--ac)', margin: 0, width: movil ? 18 : 14, height: movil ? 18 : 14, flexShrink: 0 }}
              />
              <Box component="span" title={v.value} sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: v.value === '' ? 'var(--ap)' : 'inherit' }}>
                {v.value === '' ? '(vacío)' : esFecha(v.value) ? fechaVisible(v.value) : v.value}
              </Box>
              <Box component="span" sx={{ font: `${movil ? 13 : 11.5}px var(--mono)`, color: 'var(--ap)' }}>
                {fmt(v.count)}
              </Box>
            </Box>
          ))
        )}
      </Box>
      {res ? (
        <Box sx={{ font: `${movil ? 13 : 11.5}px var(--sans)`, color: 'var(--ap)' }}>
          {res.distinct > res.values.length
            ? `Se ven ${fmt(res.values.length)} de ${fmt(res.distinct)} valores: escribí para encontrar otros.`
            : `${fmt(res.distinct)} ${res.distinct === 1 ? 'valor' : 'valores'}. Tildá los que querés ver.`}
        </Box>
      ) : null}
    </Box>
  );
}
