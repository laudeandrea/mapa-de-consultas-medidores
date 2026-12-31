import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Tooltip from '@mui/material/Tooltip';
import { useQuery } from '@tanstack/react-query';
import { conFechas, diaCorto, rangoEnTexto } from '@visualizador/shared/reglas/fechas';
import { pedir } from '../../api/api';
import { armarConsulta, conLista, useEstado } from '../../estado/estado';
import { colorDeCiclo } from '../../lib/ciclos';
import { fmt } from '../../lib/formato';
import { conElDedo, PANTALLA_BAJA, useMovil } from '../../lib/movil';
import { Boton, Codigo, Divisor, Estado, Mono, Segmentado } from '../../componentes/controles';
import { Resumen } from '../../componentes/Resumen';
import { Icono } from '../../tema/Icono';
import { FiltrosMapa, useFiltrosPuestos } from './FiltrosMapa';
import { aplicarSinLeer, diaLargo, elegirCiclo, useHoy } from './hoy';
import { antesDeLosDatos, colId, contar, quitarCodigo, useConsultaDelMapa, useVistas, vistasDisponibles, vistaVigente } from './vistas';

/*
 * La franja del Mapa: Mapa | Lista (verlos en el mapa o en una lista), las
 * vistas (Todo, Asignado hoy, Sin leer, Reincidentes), Cerca mio (celular) y
 * Filtros; debajo, lo que dice la vista elegida (los ciclos de hoy, cuantos
 * faltan leer...) y el ordenativo sumado desde la consulta, si hay. Un lector
 * (el usuario, 2026-11-05) no tiene Lista ni Reincidentes: con una sola vista
 * (Todo), las vistas no van, y en el celular quedan Cerca mio y Filtros, cada
 * uno de medio ancho.
 */

function Titulo({ children, ayuda }: { children: string; ayuda: string }) {
  return (
    <Box component="span" title={ayuda} sx={{ font: '600 13px var(--sans)', color: 'var(--tx)', whiteSpace: 'nowrap', '@media (max-width: 760px)': { whiteSpace: 'normal', flexBasis: '100%' } }}>
      {children}
    </Box>
  );
}

/** "Asignado hoy": el dia, rutas, medidores, estados de las rutas y los ciclos (cada uno se elige con un clic). */
function ResumenHoy() {
  const info = useHoy((h) => h.info);
  const sel = useEstado((e) => e.dayCycleSel);
  const movil = useMovil();
  if (!info) return null;
  const cuando = info.esHoy ? `Asignado hoy (${diaLargo(info.dia)})` : `Hoy todavía no hay lecturas: lo asignado el ${diaLargo(info.dia)}`;
  return (
    <>
      <Titulo ayuda="Rutas que empezaron ese día o que todavía no empezaron, con todos sus medidores">{cuando}</Titulo>
      <Resumen partes={[`${fmt(info.rutas)} rutas`, `${fmt(info.medidores)} medidores`]} />
      {/* Cuantas rutas hay de cada estado. */}
      {info.estadosDeRutas
        .filter(([v]) => v)
        .map(([valor, n]) => (
          <Box key={valor} component="span" title={`${fmt(n)} rutas ${valor.toLowerCase()}`} sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', font: '12.5px var(--sans)' }}>
            <Estado valor={valor} />
            <Mono peso={600}>{fmt(n)}</Mono>
          </Box>
        ))}
      <Box role="group" aria-label="Ciclos de lo asignado" sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        {info.ciclos.map((c) => {
          const on = sel.includes(c);
          return (
            <Tooltip key={c} title={on && sel.length === 1 ? 'Volver a todo lo de hoy' : `Ver solo el ciclo ${c} (Ctrl+clic para sumar o sacar)`}>
              <ButtonBase
                aria-pressed={on}
                // Ctrl+clic suma o saca ciclos; en el celular o con el dedo (sin Ctrl) cada toque suma o saca.
                onClick={(ev) => elegirCiclo(c, ev.ctrlKey || ev.metaKey || ev.shiftKey || movil || conElDedo(ev))}
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  height: 'var(--chip)',
                  pl: '5px',
                  pr: '7px',
                  border: `1px solid ${on ? 'var(--acln)' : 'var(--bd2)'}`,
                  borderRadius: '2px',
                  background: on ? 'var(--acbg)' : 'var(--s2)',
                  font: `600 ${movil ? 13 : 11.5}px var(--mono)`,
                  color: 'var(--tx)',
                  opacity: sel.length && !on ? 0.55 : 1,
                }}
              >
                <span aria-hidden="true" style={{ width: 8, height: 8, background: colorDeCiclo(c), borderRadius: 1 }} />
                {c}
              </ButtonBase>
            </Tooltip>
          );
        })}
      </Box>
      {sel.length ? (
        <Boton titulo="Volver a todo lo de hoy" onClick={() => useEstado.setState({ dayCycleSel: [] })}>
          {`Ver los ${info.ciclos.length}`}
        </Boton>
      ) : null}
    </>
  );
}

/** "Sin leer": cuantos, de cuantas rutas y los que no tienen ubicacion. */
function ResumenSinLeer() {
  const info = useHoy((h) => h.info);
  const cols = useEstado((e) => e.cols);
  const search = useEstado((e) => e.search);
  const porCodigo = useVistas((v) => v.porCodigo);
  // La consulta de la app con el ordenativo (si hay), lo asignado hoy y sin completar.
  const base = armarConsulta({ cols, search, sort: [] });
  const spec = aplicarSinLeer(porCodigo ? { ...base, filters: [...(base.filters ?? []), { col: colId(), kind: 'lista', lista: porCodigo.lista }] } : base, info);
  const r = useQuery({
    queryKey: ['resumen-sinleer', spec],
    queryFn: async ({ signal }) => {
      const [res, mapa] = await Promise.all([pedir('facets', { ...spec, col: 'ruta', limit: 1, includeEmpty: false }, signal), pedir('map', { ...spec, grid: 8, bbox: null }, signal)]);
      return { medidores: res.selected, rutas: res.distinct, sinUbicacion: mapa.missing };
    },
  });
  const titulo = info ? (info.esHoy ? `Sin leer de lo asignado hoy (${diaLargo(info.dia)})` : `Sin leer de lo asignado el ${diaLargo(info.dia)}`) : 'Sin leer';
  return (
    <>
      <Titulo ayuda="Medidores sin completar de las rutas asignadas ese día">{titulo}</Titulo>
      {r.data ? (
        <Resumen partes={[`${fmt(r.data.medidores)} ${r.data.medidores === 1 ? 'medidor' : 'medidores'}`, `${fmt(r.data.rutas)} ${r.data.rutas === 1 ? 'ruta' : 'rutas'}`]} />
      ) : r.error ? (
        <Box component="span" sx={{ color: 'var(--ap)' }}>
          {(r.error as Error).message}
        </Box>
      ) : null}
      {r.data && r.data.sinUbicacion > 0 ? (
        <Box component="span" title="Un medidor sin leer no tiene coordenada; se usa la de su última lectura guardada, si hay" sx={{ font: '12px var(--sans)', color: 'var(--ap)' }}>
          {`${fmt(r.data.sinUbicacion)} sin ubicación en el mapa: se ven en la lista de su ruta`}
        </Box>
      ) : null}
    </>
  );
}

/** "Reincidentes": cuantos con los filtros puestos y cuantos no estan en las rutas de ahora. */
function ResumenReincidentes() {
  const spec = useConsultaDelMapa({ sinOrden: true });
  const v = useVistas();
  const r = useQuery({ queryKey: ['resumen-marcas', spec], queryFn: ({ signal }) => contar(spec, signal) });
  const afuera = v.porCodigo ? 0 : v.reincidentes.size - v.reincidentesEnRutas;
  if (r.data === undefined) return <Box component="span" sx={{ color: 'var(--ap)' }}>…</Box>;
  return (
    <>
      <Resumen partes={[`${fmt(r.data)} ${r.data === 1 ? 'medidor' : 'medidores'} con más de una visita sin lectura en los últimos 6 meses`]} />
      {afuera > 0 ? <Box component="span" sx={{ font: '12px var(--sans)', color: 'var(--ap)' }}>{`Otros ${fmt(afuera)} no están en las rutas de ahora.`}</Box> : null}
    </>
  );
}

/** La ficha del ordenativo sumado desde la consulta: que es, cuantos medidores y como quitarlo. */
function FichaCodigo() {
  const p = useVistas((v) => v.porCodigo);
  const spec = useConsultaDelMapa({ sinOrden: true });
  const r = useQuery({ queryKey: ['cuenta-codigo', spec], queryFn: ({ signal }) => contar(spec, signal), enabled: !!p });
  if (!p) return null;
  return (
    <Box
      title={p.nombre}
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, minHeight: 'var(--chip)', pl: '4px', pr: '2px', border: '1px solid var(--acln)', background: 'var(--acbg)', borderRadius: '2px', maxWidth: '100%', font: '12.5px var(--sans)' }}
    >
      <Codigo valor={p.codigo} />
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
        {conFechas(p.rango) ? `${p.nombre} · ${rangoEnTexto(p.rango.desde, p.rango.hasta)}` : p.nombre}
      </Box>
      <Box component="span" sx={{ whiteSpace: 'nowrap', color: 'var(--tx2)' }}>
        <strong style={{ fontFamily: 'var(--mono)', color: 'var(--tx)' }}>{r.data === undefined ? '…' : r.error ? '?' : fmt(r.data)}</strong> medidores
      </Box>
      {antesDeLosDatos(p) ? (
        <Box
          component="span"
          id="codigo-desde-datos"
          title="En la página, los ordenativos para ver en el mapa son de los últimos meses. Lo anterior está en la PC."
          sx={{ whiteSpace: 'nowrap', color: 'var(--tx2)' }}
        >
          {`desde el ${diaCorto(p.desdeDatos)}`}
        </Box>
      ) : null}
      <ButtonBase aria-label="Quitar el ordenativo" title="Quitar el ordenativo" onClick={quitarCodigo} sx={{ width: 22, height: 22, borderRadius: '2px', color: 'var(--ap)', '&:hover': { background: 'var(--s3)', color: 'var(--tx)' } }}>
        <Icono nombre="cerrar" t={13} />
      </ButtonBase>
    </Box>
  );
}

/** El renglon de abajo de la franja: el ordenativo y lo que dice la vista. */
function Contexto() {
  const vista = useEstado((e) => e.vista);
  const hoy = useHoy((h) => h.info);
  const v = useVistas();
  const movil = useMovil();
  const vigente = vistaVigente(vista, hoy, v);
  if (!v.porCodigo && vigente === 'todo') return null;
  return (
    <Box className="vista-contexto" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 14px', px: movil ? '12px' : 2, py: 1, background: 'var(--s1)', borderBottom: '1px solid var(--bd)', flexShrink: 0 }}>
      <FichaCodigo />
      {vigente === 'hoy' ? <ResumenHoy /> : vigente === 'sinleer' ? <ResumenSinLeer /> : vigente === 'reincidentes' ? <ResumenReincidentes /> : null}
    </Box>
  );
}

function Vistas() {
  const vista = useEstado((e) => e.vista);
  const hoy = useHoy((h) => h.info);
  const hay = useVistas((v) => v.hay);
  const movil = useMovil();
  // El rol cambia que vistas hay (un lector no tiene Reincidentes).
  useEstado((e) => e.rol);
  const vigente = vistaVigente(vista, hoy, { hay });
  const disponibles = vistasDisponibles(hoy, hay.reincidentes);
  const caja = useRef<HTMLDivElement>(null);
  // En el celular las vistas se deslizan: la elegida tiene que quedar a la vista.
  useEffect(() => {
    const on = caja.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    on?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [vigente]);
  // Con una sola (Todo), no hay nada que elegir.
  if (disponibles.length < 2) return null;
  return (
    <Box ref={caja} role="group" aria-label="Qué medidores" sx={{ display: 'flex', gap: movil ? '6px' : '4px', overflowX: 'auto', scrollbarWidth: 'none', minWidth: 0 }}>
      {disponibles.map((x) => {
        const on = vigente === x.id;
        return (
          <Tooltip key={x.id} title={x.ayuda}>
            <ButtonBase
              aria-pressed={on}
              onClick={() => {
                if (!on) useEstado.setState({ vista: x.id });
              }}
              sx={{
                height: movil ? 36 : 'var(--ctl)',
                px: movil ? '12px' : '11px',
                flexShrink: 0,
                borderRadius: '3px',
                border: `1px solid ${on ? 'var(--acln)' : movil ? 'var(--bd2)' : 'transparent'}`,
                background: on ? 'var(--acbg)' : 'transparent',
                color: on ? 'var(--tx)' : 'var(--tx2)',
                font: `${on ? 600 : 500} ${movil ? 14 : 12.5}px var(--sans)`,
                whiteSpace: 'nowrap',
                '&:hover': on ? {} : { background: 'var(--s3)' },
              }}
            >
              {x.nombre}
            </ButtonBase>
          </Tooltip>
        );
      })}
    </Box>
  );
}

export function FranjaVista({ onCerca }: { onCerca?: (() => void) | undefined }) {
  const movil = useMovil();
  const modo = useEstado((e) => e.modo);
  const lista = useEstado((e) => conLista(e));
  const n = useFiltrosPuestos();
  const [filtros, setFiltros] = useState(false);
  const modoCtl = (
    <Segmentado
      nombre="Ver como"
      valor={modo}
      onChange={(m) => useEstado.setState({ modo: m })}
      opciones={[
        { valor: 'mapa', texto: 'Mapa', ...(movil ? {} : { icono: 'mapa' as const }) },
        { valor: 'lista', texto: 'Lista', ...(movil ? {} : { icono: 'lista' as const }) },
      ]}
      sx={movil ? { height: 44 } : {}}
    />
  );
  // Sin Mapa | Lista (un lector), en el celular Cerca mio y Filtros van de medio ancho cada uno: mas faciles de tocar.
  const parejos = movil && !lista;
  const botonFiltros = (
    <Boton icono="filtros" titulo="Fecha de lectura, zona, partido, ciclo, estado y lector" onClick={() => setFiltros(true)} lleno={parejos} sx={n ? { borderColor: 'var(--acln)', background: 'var(--acbg)' } : {}}>
      {n ? `Filtros (${n})` : 'Filtros'}
    </Boton>
  );
  // Cerca mio: en el celular, con ubicacion (la pagina tiene que ser segura: https o la PC).
  const cerca = onCerca && movil && 'geolocation' in navigator && window.isSecureContext;
  return (
    <>
      <Box id="vista-bar" sx={movil ? { display: 'flex', flexDirection: 'column', gap: 1, px: '12px', py: 1, background: 'var(--s1)', borderBottom: '1px solid var(--bd)', flexShrink: 0, [PANTALLA_BAJA]: { py: '2px' } } : { display: 'flex', alignItems: 'center', gap: 1.5, height: 44, px: 2, background: 'var(--s1)', borderBottom: '1px solid var(--bd)', flexShrink: 0 }}>
        {movil ? (
          <>
            {/* En 320 px o menos (Android con letra grande) Filtros no entra al lado: pasa abajo en lugar de salirse de la pantalla. */}
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
              {lista ? modoCtl : null}
              {cerca ? (
                <Boton icono="cerca" titulo="Los medidores de alrededor, del más cercano al más lejano" onClick={onCerca} lleno={parejos}>
                  Cerca mío
                </Boton>
              ) : null}
              {lista || !cerca ? <Box sx={{ flex: 1 }} /> : null}
              {botonFiltros}
            </Box>
            <Vistas />
          </>
        ) : (
          <>
            {lista ? (
              <>
                {modoCtl}
                <Divisor />
              </>
            ) : null}
            <Vistas />
            <Box sx={{ flex: 1 }} />
            {botonFiltros}
          </>
        )}
      </Box>
      <Contexto />
      <FiltrosMapa abierta={filtros} onCerrar={() => setFiltros(false)} />
    </>
  );
}


