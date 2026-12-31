import { useEffect, useRef, useState } from 'react';
import type { Ref } from 'react';
import Box from '@mui/material/Box';
import { esDia, mismoRango, PERIODOS } from '@visualizador/shared/reglas/fechas';
import type { Rango } from '@visualizador/shared/reglas/fechas';
import { useMovil } from '../lib/movil';
import { Campo, Desplegable, Etiqueta } from './controles';

/*
 * El filtro por fecha, igual en todas las pestanas que lo tienen (el Mapa,
 * Ordenativos...): un desplegable con los
 * periodos rapidos (Todo, Hoy, Ayer, Ultimos 7 dias, Este mes, Mes pasado) y
 * el desde / hasta, para elegir cualquier otro (el calendario del navegador;
 * en Android, el del celular). Los dias son los de Argentina y van como en la
 * base: AAAA-MM-DD. Vacio es "sin limite": sin ninguna de las dos fechas,
 * todas. Si las fechas no son un periodo rapido, el desplegable dice "Otras
 * fechas"; elegir esa opcion muestra desde / hasta y abre el calendario de
 * "desde". Con "Todo", desde / hasta no se ven (el usuario, 2026-10-07: sin
 * dos casillas vacias); con un periodo, se ven con sus fechas. Si "desde"
 * queda despues de "hasta", se dan vuelta.
 */

const OTRAS = 'otras';

export interface SelectorFechasProps {
  rango: Rango;
  onCambiar: (r: Rango) => void;
  /** En columna (la lista desplegable de una columna, las hojas del celular). */
  apilado?: boolean;
}

/** Un campo de fecha con el icono del calendario; tocarlo en cualquier lado abre el calendario. */
function CampoFecha({ valor, titulo, onCambiar, refCampo, ancho }: { valor: string; titulo: string; onCambiar: (v: string) => void; refCampo?: Ref<HTMLInputElement>; ancho?: number | string }) {
  return (
    <Campo
      ref={refCampo}
      type="date"
      aria-label={titulo}
      title={titulo}
      icono="calendario"
      value={valor}
      ancho={ancho ?? 136}
      onChange={(ev) => onCambiar(ev.currentTarget.value)}
      sx={{
        position: 'relative',
        '& input::-webkit-calendar-picker-indicator': { position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' },
        '& input': { fontVariantNumeric: 'tabular-nums', fontSize: 'inherit' },
      }}
    />
  );
}

export function SelectorFechas({ rango, onCambiar, apilado }: SelectorFechasProps) {
  const movil = useMovil();
  // El periodo elegido ahora: cambia al elegir, sin esperar a que el que lo usa vuelva a dibujar.
  const [actual, setActual] = useState(rango);
  useEffect(() => setActual(rango), [rango]);
  const desde = useRef<HTMLInputElement>(null);
  /** Se eligio "Otras fechas" con todo vacio: se muestran desde / hasta para elegirlas. */
  const [otras, setOtras] = useState(false);
  const vacio = !actual.desde && !actual.hasta;
  const conCampos = !vacio || otras;
  const k = otras && vacio ? -1 : PERIODOS.findIndex((p) => mismoRango(p.rango(), actual));
  // Al elegir "Otras fechas", el calendario de "desde" (cuando el campo ya esta a la vista).
  const abrirDesde = useRef(false);
  useEffect(() => {
    if (!abrirDesde.current || !conCampos) return;
    abrirDesde.current = false;
    desde.current?.focus();
    try {
      desde.current?.showPicker();
    } catch {
      // Sin calendario emergente: queda el campo para escribir la fecha.
    }
  }, [conCampos, otras]);

  const cambiar = (n: Rango): void => {
    setActual(n);
    onCambiar(n);
    if (n.desde || n.hasta) setOtras(false);
  };
  const campo = (v: string, poner: (v: string) => Rango): void => {
    if (v && !esDia(v)) return;
    const n = poner(v);
    cambiar(n.desde && n.hasta && n.desde > n.hasta ? { desde: n.hasta, hasta: n.desde } : n);
  };

  const enColumna = apilado || movil;
  return (
    <Box className="fechas" sx={{ display: 'flex', flexDirection: enColumna ? 'column' : 'row', alignItems: enColumna ? 'stretch' : 'center', gap: enColumna ? 1 : '6px', minWidth: 0 }}>
      <Desplegable
        aria-label="Período"
        title="Un período o, al lado, desde y hasta"
        value={k >= 0 ? String(k) : OTRAS}
        ancho={enColumna ? '100%' : 124}
        onChange={(ev) => {
          const p = PERIODOS[Number(ev.currentTarget.value)];
          if (!p) {
            // "Otras fechas": se eligen con desde / hasta.
            abrirDesde.current = true;
            setOtras(true);
            return;
          }
          setOtras(false);
          const pr = p.rango();
          if (!mismoRango(pr, actual)) cambiar(pr);
        }}
      >
        {PERIODOS.map((p, i) => (
          <option key={p.nombre} value={String(i)}>
            {p.nombre}
          </option>
        ))}
        <option value={OTRAS}>Otras fechas</option>
      </Desplegable>
      <Box sx={enColumna ? { display: conCampos ? 'grid' : 'none', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 1 } : { display: conCampos ? 'inline-flex' : 'none', alignItems: 'center', gap: '6px' }}>
        {enColumna ? (
          <>
            <Box component="label" sx={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
              <Etiqueta>Desde</Etiqueta>
              <CampoFecha refCampo={desde} titulo="Desde" valor={actual.desde} ancho="100%" onCambiar={(v) => campo(v, (x) => ({ desde: x, hasta: actual.hasta }))} />
            </Box>
            <Box component="label" sx={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
              <Etiqueta>Hasta</Etiqueta>
              <CampoFecha titulo="Hasta" valor={actual.hasta} ancho="100%" onCambiar={(v) => campo(v, (x) => ({ desde: actual.desde, hasta: x }))} />
            </Box>
          </>
        ) : (
          <>
            <CampoFecha refCampo={desde} titulo="Desde" valor={actual.desde} onCambiar={(v) => campo(v, (x) => ({ desde: x, hasta: actual.hasta }))} />
            <Box component="span" sx={{ color: 'var(--ap)' }}>
              a
            </Box>
            <CampoFecha titulo="Hasta" valor={actual.hasta} onCambiar={(v) => campo(v, (x) => ({ desde: actual.desde, hasta: x }))} />
          </>
        )}
      </Box>
    </Box>
  );
}
