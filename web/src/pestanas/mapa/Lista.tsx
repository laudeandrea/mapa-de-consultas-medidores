import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Popover from '@mui/material/Popover';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useQuery } from '@tanstack/react-query';
import type { ColumnMeta } from '@visualizador/shared/contrato';
import { esFecha, fechaVisible, rangoEnTexto } from '@visualizador/shared/reglas/fechas';
import { pedir } from '../../api/api';
import { alternarOrden, cuentaActivos, palabrasBuscadas, ponerAncho, ponerOrden, ponerVisibles, useEstado, visiblesDeEntrada } from '../../estado/estado';
import type { ColFilter } from '../../estado/estado';
import { mostrarDetalle } from '../../estado/detalle';
import { colorDeCiclo, esColumnaCiclo } from '../../lib/ciclos';
import { esColumnaEstado } from '../../lib/estados';
import { fmt, fold, nombrePropio } from '../../lib/formato';
import { PANTALLA_BAJA, useMovil } from '../../lib/movil';
import { Hoja, ItemHoja } from '../../armazon/Hoja';
import { Boton, Ciclo, Estado, Ficha } from '../../componentes/controles';
import { Resaltado } from '../../componentes/Resaltado';
import { Icono } from '../../tema/Icono';
import { useFilas } from './filas';
import type { Filas } from './filas';
import { FiltroColumna, ordenEnTexto } from './FiltroColumna';
import { useConsultaDelMapa, vistasDisponibles, vistaVigente, useVistas } from './vistas';
import { useHoy } from './hoy';
import './lista.css';

/*
 * La Lista del Mapa (la tabla de antes, src/client/table.ts): todos los
 * medidores que deja la vista con la busqueda y los filtros, de a paginas.
 * En la PC, una tabla compacta: un clic en el titulo de una columna abre su
 * lista desplegable (ordenar, buscar, tildar valores), Ctrl+clic ordena por
 * varias columnas y el borde del titulo cambia el ancho. En el celular,
 * tarjetas, con una fila de fichas arriba que hace lo mismo que los titulos
 * (el orden, cada columna y Columnas). Tocar una fila abre la ficha.
 */

const ALTO_PC = 26;
/** La tarjeta (96 px) y el espacio hasta la siguiente. */
const ALTO_TARJETA = 104;
const ANCHO_LUPA = 36;

/** Columnas visibles, en el orden del archivo (la misma lista mientras no cambien: las filas no se redibujan por eso). */
function useColumnasVisibles(): ColumnMeta[] {
  const meta = useEstado((e) => e.meta);
  const visible = useEstado((e) => e.visible);
  return useMemo(() => meta.columns.filter((c) => visible.includes(c.name)), [meta, visible]);
}

/** La plantilla de la grilla: cada columna se estira en proporcion a su ancho si sobra lugar. */
function plantilla(cols: ColumnMeta[], anchos: Record<string, number>): { columnas: string; ancho: string } {
  const ws = cols.map((c) => anchos[c.name] ?? 140);
  return {
    columnas: `${ws.map((w) => `minmax(${w}px, ${w}fr)`).join(' ')} ${ANCHO_LUPA}px`,
    ancho: `max(100%, ${ws.reduce((a, b) => a + b, 0) + ANCHO_LUPA}px)`,
  };
}

/** Las columnas con direcciones o calles (se muestran con nombrePropio). */
const COLUMNAS_DIRECCION = new Set(['direccion', 'entre_calles', 'calle']);

/** Lo que va en una celda: estados con su luz, ciclos con su color, fechas para leer, lo buscado resaltado (la monoespaciada, solo para los numeros). */
export function Celda({ col, valor, buscado }: { col: ColumnMeta; valor: string; buscado: string[] }) {
  if (valor === '') return <span style={{ color: 'var(--bd2)' }}>—</span>;
  if (esColumnaEstado(col.name)) return <Estado valor={valor} />;
  if (esColumnaCiclo(col.name)) return <Ciclo valor={valor} color={colorDeCiclo(valor)} />;
  if (esFecha(valor))
    return (
      <span title={valor} style={{ fontVariantNumeric: 'tabular-nums' }}>
        {fechaVisible(valor)}
      </span>
    );
  const numero = col.kind === 'number' || col.kind === 'geo';
  // Las direcciones, como se leen ("San Martin 102"), no en mayusculas: solo al mostrarlas.
  const texto = COLUMNAS_DIRECCION.has(col.name) || col.name === 'localidad' ? nombrePropio(valor) : valor;
  return (
    <span title={valor.length > 14 ? texto : undefined} style={{ overflow: 'hidden', textOverflow: 'ellipsis', ...(numero ? { fontFamily: 'var(--mono)', fontVariantNumeric: 'tabular-nums' } : {}) }}>
      <Resaltado texto={texto} buscado={buscado} />
    </span>
  );
}

const centrada = (col: ColumnMeta, valor: string): boolean => col.kind === 'number' || col.kind === 'geo' || esColumnaEstado(col.name) || esColumnaCiclo(col.name) || esFecha(valor) || valor === '';

// ------------------------------------------------------------ encabezado (PC)

function Encabezado({ cols, grilla, onFiltro }: { cols: ColumnMeta[]; grilla: { columnas: string; ancho: string }; onFiltro: (col: ColumnMeta, ancla: HTMLElement) => void }) {
  const sort = useEstado((e) => e.sort);
  const filtros = useEstado((e) => e.cols);
  const anchos = useEstado((e) => e.widths);
  return (
    <Box
      role="row"
      sx={{ display: 'grid', gridTemplateColumns: grilla.columnas, width: grilla.ancho, minHeight: 34, position: 'sticky', top: 0, zIndex: 2, background: 'var(--s2)', borderBottom: '1px solid var(--bd2)' }}
    >
      {cols.map((col) => {
        const at = sort.findIndex((s) => s.col === col.name);
        const orden = at >= 0 ? sort[at]! : null;
        const filtrada = cuentaActivos(filtros[col.name]) > 0;
        return (
          <Box
            key={col.name}
            role="columnheader"
            aria-sort={orden ? (orden.dir === 'asc' ? 'ascending' : 'descending') : undefined}
            title={`${col.label}: clic para filtrar por sus valores u ordenar${filtrada ? ' (filtrada)' : ''}\n${fmt(col.distinct)} valores distintos, ${fmt(col.empty)} vacíos\nCtrl+clic: ordenar por varias columnas`}
            onClick={(ev) => {
              if ((ev.target as HTMLElement).closest('.manija')) return;
              if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
                alternarOrden(col.name, true);
                return;
              }
              onFiltro(col, ev.currentTarget);
            }}
            sx={{ ...estiloTitulo(filtrada, 'center'), cursor: 'pointer', position: 'relative', '&:hover': { background: 'var(--s3)', color: 'var(--tx)' } }}
          >
            <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {col.label}
            </Box>
            {orden ? (
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', color: 'var(--ac)', flexShrink: 0 }}>
                <Icono nombre={orden.dir === 'asc' ? 'arriba' : 'abajo'} t={12} />
                {sort.length > 1 ? <span style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>{at + 1}</span> : null}
              </Box>
            ) : null}
            <Icono nombre={filtrada ? 'embudo' : 'abajo'} t={11} style={{ flexShrink: 0, color: filtrada ? 'var(--ac)' : 'var(--ap)', opacity: filtrada ? 1 : 0.8 }} />
            <Manija col={col.name} ancho={anchos[col.name] ?? 140} />
          </Box>
        );
      })}
      <Box role="columnheader" aria-label="Ver todos los datos" title="Lupa: ver todos los datos del medidor" sx={{ ...estiloTitulo(false, 'center'), position: 'sticky', right: 0, background: 'var(--s2)' }} />
    </Box>
  );
}

function estiloTitulo(activa: boolean, alinear: 'center' | 'flex-start') {
  return {
    display: 'flex',
    alignItems: 'center',
    justifyContent: alinear,
    gap: '4px',
    px: 1,
    minWidth: 0,
    font: '600 10.5px/1.15 var(--sans)',
    letterSpacing: '0.06em',
    textTransform: 'uppercase',
    textAlign: 'center',
    color: activa ? 'var(--ac)' : 'var(--ap)',
    boxShadow: activa ? 'inset 0 -2px 0 var(--ac)' : 'none',
    userSelect: 'none',
  } as const;
}

/** El borde derecho del titulo: arrastrandolo cambia el ancho de la columna. */
function Manija({ col, ancho }: { col: string; ancho: number }) {
  return (
    <Box
      className="manija"
      aria-hidden="true"
      onMouseDown={(ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const x0 = ev.clientX;
        const mover = (e: MouseEvent): void => ponerAncho(col, Math.max(46, ancho + e.clientX - x0));
        const soltar = (): void => {
          document.removeEventListener('mousemove', mover);
          document.removeEventListener('mouseup', soltar);
        };
        document.addEventListener('mousemove', mover);
        document.addEventListener('mouseup', soltar);
      }}
      sx={{ position: 'absolute', right: -3, top: 0, bottom: 0, width: 7, cursor: 'col-resize', zIndex: 1, '&:hover': { background: 'var(--acln)' } }}
    />
  );
}

// --------------------------------------------------------------- filas (PC)

const FilaPc = memo(function FilaPc({ i, cols, grilla, valores, id, sel, buscado, top, abrir, iPartido }: { i: number; cols: ColumnMeta[]; grilla: { columnas: string; ancho: string }; valores: string[] | null; id: number; sel: boolean; buscado: string[]; top: number; abrir: AbrirFila; iPartido: number | undefined }) {
  // Con las clases de lista.css (las reglas del sx de antes): la alternada, la elegida y la que se puede tocar.
  const clase = `lista-fila${sel ? ' is-elegida' : i % 2 ? ' is-alt' : ''}${valores ? ' con-datos' : ''}`;
  return (
    <div role="row" aria-selected={sel || undefined} onClick={valores ? () => abrir(id, valores) : undefined} className={clase} style={{ top, gridTemplateColumns: grilla.columnas, width: grilla.ancho }}>
      {cols.map((c) => {
        let v = valores?.[c.index] ?? '';
        // La localidad lleva el partido solo si es otro (el usuario, 2026-10-15: "Ombú · Ombú" repetido); el partido
        // solo, como columna, se agrega desde Columnas.
        if (c.name === 'localidad' && valores && iPartido !== undefined) {
          const partido = valores[iPartido] ?? '';
          if (partido && fold(partido) !== fold(v)) v = v ? `${v} (${partido})` : partido;
        }
        return (
          <div key={c.name} role="cell" className={valores && centrada(c, v) ? 'lista-celda is-centro' : 'lista-celda'}>
            {valores ? <Celda col={c} valor={v} buscado={buscado} /> : null}
          </div>
        );
      })}
      <div role="cell" className="lista-celda is-lupa">
        {valores ? (
          <button type="button" className="c-boton lupa lista-lupa" aria-label="Ver todos los datos" title="Ver todos los datos">
            <Icono nombre="lupa" t={15} />
          </button>
        ) : null}
      </div>
    </div>
  );
});

/** Tocar una fila: se marca y se abre su ficha. */
type AbrirFila = (id: number, valores: string[]) => void;

// ------------------------------------------------------------ tarjetas (celular)

/**
 * Celular: la fila como tarjeta, con lo que sirve para reconocer el medidor:
 * el numero y su estado, la direccion, y el ciclo, la ruta y el lector. Si la
 * vista no tiene esas columnas (un CSV cualquiera), las tres primeras visibles.
 */
const Tarjeta = memo(function Tarjeta({ valores, id, cols, ix, sel, buscado, top, abrir }: { valores: string[] | null; id: number; cols: ColumnMeta[]; ix: Map<string, number>; sel: boolean; buscado: string[]; top: number; abrir: AbrirFila }) {
  // Las clases de lista.css: la caja de 96 px (ALTO_TARJETA menos el espacio hasta la siguiente).
  const caja = sel ? 'lista-tarjeta is-elegida' : 'lista-tarjeta';
  if (!valores) return <div className={caja} style={{ top }} />;
  const v = (nombre: string): string => {
    const i = ix.get(nombre);
    return i === undefined ? '' : (valores[i] ?? '');
  };
  const medidor = v('medidor') || v('placa');
  let contenido: ReactNode;
  if (!medidor && !v('direccion')) {
    const [a, b, c] = cols.map((col) => valores[col.index] ?? '');
    contenido = (
      <>
        <div className="lista-linea lista-uno">
          <Resaltado texto={a ?? ''} buscado={buscado} />
        </div>
        <div className="lista-linea lista-dos">
          <Resaltado texto={b ?? ''} buscado={buscado} />
        </div>
        <div className="lista-linea lista-detalle">
          <Resaltado texto={c ?? ''} buscado={buscado} />
        </div>
      </>
    );
  } else {
    const estado = v('estado') || v('estado_ruta');
    const tipo = v('tipo_medidor');
    // Con entre calles (la vista de consulta), van al lado de la direccion para ubicar el medidor; la localidad pasa abajo.
    const entre = nombrePropio(v('entre_calles'));
    const donde = nombrePropio(v('localidad') || v('partido'));
    const lugar = entre ? [nombrePropio(v('direccion')), `e/ ${entre}`].filter(Boolean).join(' · ') : [nombrePropio(v('direccion')), donde].filter(Boolean).join(', ');
    const ciclo = v('ciclo');
    const leido = v('fecha_lectura');
    const detalle = [v('ruta') ? `Ruta ${v('ruta')}` : '', entre ? donde : '', v('lector'), leido ? `leído ${fechaVisible(leido).slice(0, 5)}` : ''].filter(Boolean).join(' · ');
    contenido = (
      <>
        <div className="lista-linea">
          <b className="lista-medidor">
            <Resaltado texto={medidor} buscado={buscado} />
          </b>
          {tipo ? <span className="lista-tipo">{`tipo ${tipo}`}</span> : null}
          <div className="lista-relleno" />
          {estado ? <Estado valor={estado} fs="13.5px" /> : null}
        </div>
        <div className={lugar ? 'lista-linea lista-lugar' : 'lista-linea lista-lugar is-vacio'}>
          <span className="c-recorte">{lugar ? <Resaltado texto={lugar} buscado={buscado} /> : 'Sin dirección'}</span>
        </div>
        <div className="lista-linea lista-detalle">
          {ciclo ? <Ciclo valor={ciclo} color={colorDeCiclo(ciclo)} /> : null}
          {detalle ? (
            <span className="c-recorte">
              <Resaltado texto={detalle} buscado={buscado} />
            </span>
          ) : null}
        </div>
      </>
    );
  }
  // Tocable como un boton (lo que hacia el ButtonBase de MUI): Enter, o la barra espaciadora al soltarla.
  const abrirla = (): void => abrir(id, valores);
  return (
    <article
      role="button"
      tabIndex={0}
      className={`${caja} is-tocable`}
      style={{ top }}
      onClick={abrirla}
      onKeyDown={(ev) => {
        if (ev.target !== ev.currentTarget) return;
        if (ev.key === ' ') ev.preventDefault();
        if (ev.key === 'Enter') {
          ev.preventDefault();
          abrirla();
        }
      }}
      onKeyUp={(ev) => {
        if (ev.target === ev.currentTarget && ev.key === ' ') abrirla();
      }}
    >
      {contenido}
    </article>
  );
});

// ------------------------------------------------------ fichas de columnas (celular)

/** "Localidad: Ombú", "Ruta (3)", "Fecha de lectura: últimos 7 días". */
function queFiltra(f: ColFilter | undefined): string {
  if (!f || cuentaActivos(f) === 0) return '';
  if ((f.desde || f.hasta) && !f.values.length) return `: ${rangoEnTexto(f.desde, f.hasta)}`;
  if (f.values.length === 1 && !f.text.trim()) return `: ${f.values[0] || '(vacío)'}`;
  return ` (${f.values.length || 1})`;
}

function FichasColumnas({ cols, onFiltro, onOrden, onColumnas }: { cols: ColumnMeta[]; onFiltro: (col: ColumnMeta) => void; onOrden: () => void; onColumnas: () => void }) {
  const meta = useEstado((e) => e.meta);
  const sort = useEstado((e) => e.sort);
  const filtros = useEstado((e) => e.cols);
  const etiqueta = (n: string): string => meta.columns.find((c) => c.name === n)?.label ?? n;
  const orden = ordenEnTexto(sort, etiqueta);
  return (
    <Box id="lista-columnas" role="group" aria-label="Ordenar y filtrar por columna" sx={{ display: 'flex', gap: '6px', px: '12px', py: 1, overflowX: 'auto', background: 'var(--s1)', borderBottom: '1px solid var(--bd)', flexShrink: 0, scrollbarWidth: 'none', [PANTALLA_BAJA]: { py: '2px' } }}>
      <Ficha activa={!!orden} onClick={onOrden}>
        <Icono nombre="ordenar" t={16} />
        {orden ? `Orden: ${orden}` : 'Ordenar'}
      </Ficha>
      {cols.map((c) => {
        const f = filtros[c.name];
        const filtrada = cuentaActivos(f) > 0;
        return (
          <Ficha key={c.name} activa={filtrada} onClick={() => onFiltro(c)} titulo={`Filtrar por ${c.label}`}>
            {c.label + queFiltra(f)}
            <Icono nombre={filtrada ? 'embudo' : 'abajo'} t={14} />
          </Ficha>
        );
      })}
      <Ficha onClick={onColumnas}>
        <Icono nombre="columnas" t={16} />
        Columnas
      </Ficha>
    </Box>
  );
}

/** Celular: elegir por que columna se ordena la lista (y si de menor a mayor o al reves). */
function OrdenMovil({ abierta, onCerrar, cols }: { abierta: boolean; onCerrar: () => void; cols: ColumnMeta[] }) {
  const sort = useEstado((e) => e.sort);
  const elegir = (s: typeof sort): void => {
    ponerOrden(s);
    onCerrar();
  };
  return (
    <Hoja titulo="Ordenar la lista" abierta={abierta} onCerrar={onCerrar}>
      <ItemHoja titulo="Como viene" ayuda="Sin un orden elegido" activo={sort.length === 0} onClick={() => elegir([])} />
      {cols.map((c) => {
        const actual = sort.length === 1 && sort[0]!.col === c.name ? sort[0]!.dir : null;
        const numero = c.kind === 'number';
        const boton = (dir: 'asc' | 'desc') => (
          <Boton aria-pressed={actual === dir} onClick={() => elegir([{ col: c.name, dir }])} sx={actual === dir ? { borderColor: 'var(--acln)', background: 'var(--acbg)', fontWeight: 600 } : {}}>
            {dir === 'asc' ? (numero ? '1 → 9' : 'A → Z') : numero ? '9 → 1' : 'Z → A'}
          </Boton>
        );
        return (
          <Box key={c.name} sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1, borderBottom: '1px solid var(--bd)', background: actual ? 'var(--acbg)' : 'transparent' }}>
            <Box component="span" sx={{ flex: 1, font: '15px var(--sans)' }}>
              {c.label}
            </Box>
            {boton('asc')}
            {boton('desc')}
          </Box>
        );
      })}
    </Hoja>
  );
}

// ------------------------------------------------------------------ Columnas

/** Elegir las columnas visibles de la Lista (y del PDF y el Excel). */
export function ElegirColumnas() {
  const meta = useEstado((e) => e.meta);
  const visible = useEstado((e) => e.visible);
  const movil = useMovil();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, p: movil ? 2 : '10px', width: movil ? 'auto' : 280 }}>
      <Box sx={{ display: 'flex', gap: '6px' }}>
        <Boton onClick={() => ponerVisibles(visiblesDeEntrada(meta))} sx={{ flex: 1 }}>
          Solo las principales
        </Boton>
        <Boton onClick={() => ponerVisibles(meta.columns.map((c) => c.name))} sx={{ flex: 1 }}>
          Todas
        </Boton>
      </Box>
      {movil ? <Box sx={{ font: '13px var(--sans)', color: 'var(--tx2)' }}>Las que se ven como fichas arriba de la lista y salen en el PDF y el Excel.</Box> : null}
      <Box sx={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--bd)', borderRadius: '2px', maxHeight: movil ? 'none' : 360, overflowY: 'auto' }}>
        {meta.columns.map((c, i) => (
          <Box key={c.name} component="label" sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: movil ? 44 : 28, px: 1, borderTop: i ? '1px solid var(--bd)' : 0, font: `${movil ? 15 : 12.5}px var(--sans)`, cursor: 'pointer', '&:hover': { background: 'var(--hov)' } }}>
            <input
              type="checkbox"
              checked={visible.includes(c.name)}
              onChange={(ev) => {
                const actual = useEstado.getState().visible;
                const nuevo = ev.currentTarget.checked ? [...actual, c.name] : actual.filter((x) => x !== c.name);
                // Siempre queda al menos una.
                if (nuevo.length) ponerVisibles(nuevo);
              }}
              style={{ accentColor: 'var(--ac)', margin: 0, width: movil ? 18 : 14, height: movil ? 18 : 14 }}
            />
            {c.label}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

// ------------------------------------------------------------------ vacia

/** Direcciones parecidas a la busqueda que no encontro nada ("rivadavia 1200"). */
function Parecidas({ busqueda, onCercanas }: { busqueda: string; onCercanas: (valores: string[], resto: string) => void }) {
  const r = useQuery({ queryKey: ['parecidas', busqueda], queryFn: ({ signal }) => pedir('direcciones', { text: busqueda, limit: 8 }, signal) });
  const d = r.data;
  if (!d?.items.length) return null;
  const resto = busqueda.slice(0, d.desde).trim();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, mt: 1.5 }}>
      <Box sx={{ color: 'var(--tx2)' }}>{d.altura !== null ? 'Direcciones cercanas:' : 'Direcciones parecidas:'}</Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '6px', maxWidth: 640 }}>
        {d.items.map((x) => (
          <Ficha key={x.direccion} titulo={x.localidad} cuenta={x.diferencia ? `a ${x.diferencia}` : fmt(x.medidores)} onClick={() => onCercanas([x.direccion], resto)}>
            {nombrePropio(x.direccion)}
          </Ficha>
        ))}
      </Box>
      <Boton primario onClick={() => onCercanas(d.valores, resto)}>{`Ver todas las cercanas (${fmt(d.total)} medidores)`}</Boton>
    </Box>
  );
}

function Vacia({ onCercanas }: { onCercanas: (valores: string[], resto: string) => void }) {
  const vista = useEstado((e) => e.vista);
  const busqueda = useEstado((e) => e.search).trim();
  const hoy = useHoy((h) => h.info);
  const v = useVistas();
  const vigente = vistaVigente(vista, hoy, v);
  const caja = { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1, p: 3, textAlign: 'center', color: 'var(--tx2)', font: '14px var(--sans)' } as const;
  if (vigente === 'todo') {
    return (
      <Box className="lista-vacia" sx={caja}>
        Ningún medidor coincide con la búsqueda y los filtros.
        {busqueda ? <Parecidas busqueda={busqueda} onCercanas={onCercanas} /> : null}
      </Box>
    );
  }
  // Vacia por la vista elegida (hoy, sin leer...): lo buscado puede estar en otra.
  const nombre = vistasDisponibles(hoy, v.hay.reincidentes).find((x) => x.id === vigente)?.nombre ?? '';
  return (
    <Box className="lista-vacia" sx={caja}>
      <div>{`Ningún medidor coincide en "${nombre}".`}</div>
      <Boton onClick={() => useEstado.setState({ vista: 'todo' })}>Buscar en todos los medidores</Boton>
    </Box>
  );
}

// ------------------------------------------------------------------- pie

/**
 * El pie: cuantos medidores muestra (de cuantos) y, en la PC, Columnas. Sin
 * los datos del sistema (el usuario, 2026-10-07): ni lo que tardo la consulta,
 * ni que filas se ven, ni "Ir a la fila".
 */
function Pie({ filas, onColumnas }: { filas: Filas; onColumnas: (ancla: HTMLElement) => void }) {
  const movil = useMovil();
  const todos = useEstado((e) => e.meta.rows);
  const total = filas.total;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minHeight: movil ? 48 : 34, flexShrink: 0, px: movil ? '12px' : 2, background: 'var(--s1)', borderTop: '1px solid var(--bd)', font: `${movil ? 13 : 12}px var(--sans)`, color: 'var(--tx2)' }}>
      <Box component="span" id="counts" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {total === null ? (
          'Cargando…'
        ) : total === 0 ? (
          'Ningún medidor coincide con los filtros.'
        ) : (
          <>
            <Box component="strong" sx={{ font: `600 ${movil ? 13 : 12}px var(--mono)`, color: 'var(--tx)' }}>
              {fmt(total)}
            </Box>
            {total === todos ? ` ${total === 1 ? 'medidor' : 'medidores'}` : ` de ${fmt(todos)} medidores`}
          </>
        )}
      </Box>
      <Box sx={{ flex: 1 }} />
      {movil ? null : (
        <Boton id="btn-columns" icono="columnas" titulo="Elegir qué columnas se ven (y salen en el PDF)" onClick={(ev) => onColumnas(ev.currentTarget)} sx={{ minHeight: 26 }}>
          Columnas
        </Boton>
      )}
    </Box>
  );
}

// ------------------------------------------------------------------ Lista

export function Lista({ onCercanas }: { onCercanas: (valores: string[], resto: string) => void }) {
  const movil = useMovil();
  const spec = useConsultaDelMapa();
  const filas = useFilas(spec);
  const cols = useColumnasVisibles();
  const anchos = useEstado((e) => e.widths);
  const meta = useEstado((e) => e.meta);
  const search = useEstado((e) => e.search);
  const buscado = useMemo(() => palabrasBuscadas({ meta, search }), [meta, search]);
  // Donde esta cada columna en una fila (para las tarjetas, sin buscarla por nombre en cada una).
  const ix = useMemo(() => new Map(meta.columns.map((c) => [c.name, c.index])), [meta]);
  // El partido va en la celda de la localidad, salvo que se haya agregado como columna.
  const iPartido = cols.some((c) => c.name === 'partido') ? undefined : meta.columns.find((c) => c.name === 'partido')?.index;
  const grilla = useMemo(() => plantilla(cols, anchos), [cols, anchos]);
  const scroll = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState(-1);
  const abrir = useCallback<AbrirFila>((id, valores) => {
    setSel(id);
    mostrarDetalle({ tipo: 'medidor', rowId: id, values: valores });
  }, []);
  const [filtro, setFiltro] = useState<{ col: ColumnMeta; ancla: HTMLElement | null } | null>(null);
  const [columnas, setColumnas] = useState<HTMLElement | 'hoja' | null>(null);
  const [orden, setOrden] = useState(false);

  const alto = movil ? ALTO_TARJETA : ALTO_PC;
  const total = filas.total ?? 0;
  // En la PC los titulos (34 px, fijos arriba) van antes de las filas, dentro de lo que se desplaza.
  const altoEncabezado = movil ? 0 : 34;
  const virt = useVirtualizer({
    count: total,
    getScrollElement: () => scroll.current,
    estimateSize: () => alto,
    overscan: 10,
    scrollMargin: altoEncabezado,
    paddingStart: movil ? 10 : 0,
    paddingEnd: movil ? 10 : 0,
  });
  useEffect(() => virt.measure(), [alto, virt]);
  const items = virt.getVirtualItems();
  const desde = items[0]?.index ?? 0;
  const hasta = (items[items.length - 1]?.index ?? -1) + 1;
  useEffect(() => {
    if (hasta > desde) filas.asegurar(desde, hasta);
  }, [filas, desde, hasta]);
  // Una consulta nueva empieza arriba y sin fila elegida.
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
    setSel(-1);
  }, [filas]);

  return (
    <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {movil ? <FichasColumnas cols={cols} onFiltro={(col) => setFiltro({ col, ancla: null })} onOrden={() => setOrden(true)} onColumnas={() => setColumnas('hoja')} /> : null}
      <Box ref={scroll} id="table-scroll" role="table" aria-rowcount={total} sx={{ flex: 1, minHeight: 0, overflow: 'auto', position: 'relative', background: 'var(--bg)', overscrollBehavior: 'contain' }}>
        {movil ? null : <Encabezado cols={cols} grilla={grilla} onFiltro={(col, ancla) => setFiltro(filtro?.col.name === col.name ? null : { col, ancla })} />}
        <Box sx={{ position: 'relative', height: virt.getTotalSize(), width: movil ? '100%' : grilla.ancho }}>
          {items.map((it) => {
            const f = filas.fila(it.index);
            const top = it.start - altoEncabezado;
            return movil ? (
              <Tarjeta key={it.key} valores={f?.valores ?? null} id={f?.id ?? -1} cols={cols} ix={ix} sel={!!f && f.id === sel} buscado={buscado} top={top} abrir={abrir} />
            ) : (
              <FilaPc key={it.key} i={it.index} cols={cols} grilla={grilla} valores={f?.valores ?? null} id={f?.id ?? -1} sel={!!f && f.id === sel} buscado={buscado} top={top} abrir={abrir} iPartido={iPartido} />
            );
          })}
        </Box>
        {filas.total === 0 ? <Vacia onCercanas={onCercanas} /> : null}
      </Box>
      <Pie filas={filas} onColumnas={(ancla) => setColumnas(columnas ? null : ancla)} />
      {/* PC: la lista desplegable de una columna, debajo de su titulo. */}
      <Popover
        open={!!filtro && !!filtro.ancla && !movil}
        anchorEl={filtro?.ancla ?? null}
        onClose={() => setFiltro(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: -4, horizontal: 'left' }}
        slotProps={{ paper: { sx: { width: 280, p: '10px', display: 'flex', flexDirection: 'column', gap: 1, maxHeight: 'calc(100vh - 120px)' } } }}
      >
        {filtro ? (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Box component="span" sx={{ font: '600 11px var(--sans)', letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--tx)' }}>
                {filtro.col.label}
              </Box>
              <ButtonBase aria-label="Cerrar" title="Cerrar" onClick={() => setFiltro(null)} sx={{ width: 22, height: 22, borderRadius: '3px', color: 'var(--ap)', '&:hover': { background: 'var(--s3)' } }}>
                <Icono nombre="cerrar" t={14} />
              </ButtonBase>
            </Box>
            <FiltroColumna col={filtro.col} enfocar alOrdenar={() => setFiltro(null)} />
          </>
        ) : null}
      </Popover>
      {/* Celular: la misma lista, en una hoja. */}
      <Hoja titulo={filtro?.col.label ?? ''} abierta={!!filtro && movil} onCerrar={() => setFiltro(null)} pie={<Boton primario onClick={() => setFiltro(null)}>Listo</Boton>}>
        {filtro && movil ? <FiltroColumna col={filtro.col} alOrdenar={() => setFiltro(null)} /> : null}
      </Hoja>
      <Popover
        open={!!columnas && columnas !== 'hoja' && !movil}
        anchorEl={columnas && columnas !== 'hoja' ? columnas : null}
        onClose={() => setColumnas(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <ElegirColumnas />
      </Popover>
      <Hoja titulo="Columnas" abierta={columnas === 'hoja' && movil} onCerrar={() => setColumnas(null)} pie={<Boton primario onClick={() => setColumnas(null)}>Listo</Boton>}>
        <ElegirColumnas />
      </Hoja>
      <OrdenMovil abierta={orden && movil} onCerrar={() => setOrden(false)} cols={cols} />
    </Box>
  );
}

