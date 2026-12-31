import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useQuery } from '@tanstack/react-query';
import { diaCorto, fechaVisible } from '@visualizador/shared/reglas/fechas';
import { pedir } from '../api/api';
import { avisar } from '../estado/avisos';
import { cerrarDetalle, minimizarDetalle, mostrarDetalle } from '../estado/detalle';
import { conReincidentes, ponerFiltro, useEstado } from '../estado/estado';
import { colorDeCiclo } from '../lib/ciclos';
import { tonoDe } from '../lib/estados';
import { diaSemana, fmt, fold, mismoLugar, nombrePropio } from '../lib/formato';
import { useMovil } from '../lib/movil';
import { Boton, Campo, Ciclo, Estado, Etiqueta, Fecha, Ficha, Marca, Mono } from '../componentes/controles';
import { diaAsignado, useHoy } from '../pestanas/mapa/hoy';
import { abrirRutaEnMapa, centrarEnMedidor, mostrarRecorridoEnMapa, ubicarmeEnElMapa } from '../pestanas/mapa/MapaPrincipal';
import { esReincidente, mesesReincidentes } from '../pestanas/mapa/vistas';
import { Icono } from '../tema/Icono';
import { CabezaFicha } from './CabezaFicha';
import { ponerNavRuta } from './navRuta';
import type { NavRuta } from './navRuta';
import { consultaRuta, secuenciaDe, secuenciaPedida } from './ruta';
import { Plegable } from './secciones';
import './fichas.css';

/*
 * Ficha de una ruta (clic en una zona del mapa, "ver ruta" en la ficha de un
 * medidor), como src/client/ficha-ruta.ts. Primero lo
 * importante (pedido 28/09):
 *
 *   lector        quien la tiene asignada ese dia (el de "Asignado hoy") y
 *                 cuanto se leyo hoy; si hoy no esta asignada, la ultima
 *                 asignacion.
 *   Medidores     (se abre tocando el titulo) el avance, los botones para verla
 *                 en el mapa o en la lista y sus medidores, con fichas para ver
 *                 solo los sin leer, los reincidentes o los prioritarios.
 *   Mostrar mas   al final, cerrado: las fechas, las localidades, quien la leyo
 *                 y cuanto, y los dias que se trabajo (tabla dia_rutas, solo
 *                 supervisores).
 *
 * Es parte del Mapa. Solo cuenta: no cambia nada.
 *
 * Con la vista del Mapa de consulta (el padron, sin el estado de cada pedido
 * del portal: el usuario, 2026-10-02, "lo de la asignacion en el dia no") no
 * hay lector del dia, avance ni sin leer, y la ficha va lo mas simple posible
 * (el usuario, 2026-10-10: "a prueba de tontos"): un buscador, "Solo
 * reincidentes" y la lista directo, en el orden de lectura, con las entre
 * calles; la ultima lectura va en "Mas datos". Sin "Ver en la lista" (se
 * saco), y "Ver en el mapa" solo si no se esta mirando el mapa.
 *
 * Cada medidor de la lista va como en las tarjetas de la Lista del Mapa (el
 * usuario, 2026-10-07: el mismo diseno, sin "Numero de medidor:" cortado en
 * dos renglones): la secuencia a la izquierda, el numero y su tipo, la
 * direccion con las entre calles y, abajo, la lectura y el lector.
 *
 * Con el mapa (el usuario, 2026-10-10): buscando una ruta, el mapa muestra
 * solo su zona; abrir esta ficha (o tocar la zona) es entrar en la ruta y
 * recien ahi aparecen sus medidores. Tocar un medidor de la lista solo lo marca
 * en el mapa: lo centra en su lugar exacto, con el alfiler grande, y resalta la
 * fila (en el celular la ficha se baja para ver el mapa, y "Volver a la ruta" la
 * sube); "Mas datos", a la derecha de cada uno, abre su ficha con todo (el
 * usuario, 2026-10-10).
 */

const TIPOS_RUTA: Record<string, string> = { P: 'Lectura', R: 'Revisita' };

type Filtro = 'todos' | 'sinleer' | 'leidos' | 'reincidentes' | 'prioridad';

/** La ruta en el mapa del Mapa; con `estados`, solo esos estados del medidor. */
function verRutaEnMapa(ruta: string, estados?: string[]): void {
  cerrarDetalle();
  ponerFiltro('ruta', { values: [ruta] });
  if (estados?.length) ponerFiltro('estado', { values: estados });
  // En el mapa, con sus medidores a la vista (buscando una ruta no se dibujan hasta entrar en ella).
  abrirRutaEnMapa(ruta, true);
  useEstado.setState({ vista: 'todo', modo: 'mapa', tab: 'mapa' });
}

/**
 * Quien tiene la ruta: arriba de todo en la ficha. Cada asignacion del portal
 * (id_ruta) con su lector:
 *
 *   Asignada hoy a   la del dia de "Asignado hoy", con cuanto se leyo ese dia;
 *   Asignada a       una que sigue abierta pero empezo otro dia, con cuanto lleva;
 *   Terminada        si no queda ninguna abierta: a quien estaba asignada la
 *                    ultima (la de la lectura mas nueva) y cuando se leyo.
 */
function LectorDelDia({ filas, dato }: { filas: string[][]; dato: (v: string[], col: string) => string }) {
  const movil = useMovil();
  const info = useHoy((h) => h.info);
  const dia = diaAsignado();
  const hoy = info?.esHoy ? 'hoy' : dia ? `el ${diaCorto(dia)}` : '';
  const porAsignacion = new Map<string, string[][]>();
  for (const v of filas) {
    const id = dato(v, 'id_ruta') || [dato(v, 'ciclo'), dato(v, 'tipo_ruta'), dato(v, 'fin_ciclo')].join('|');
    porAsignacion.set(id, [...(porAsignacion.get(id) ?? []), v]);
  }
  const asignaciones = [...porAsignacion.values()];
  const fechasDe = (vs: string[][]): string[] => vs.map((v) => dato(v, 'fecha_lectura')).filter(Boolean);
  const porLeer = (vs: string[][]): boolean => vs.some((v) => tonoDe(dato(v, 'estado')) !== 'ok');
  const deHoy = dia
    ? asignaciones.filter((vs) => {
        const fechas = fechasDe(vs);
        return !fechas.some((f) => !f.startsWith(dia)) && (fechas.length > 0 || porLeer(vs));
      })
    : [];
  const abiertas = asignaciones.filter((vs) => porLeer(vs) || vs.some((v) => ['run', 'todo'].includes(tonoDe(dato(v, 'estado_ruta')))));
  const nombres = (vs: string[][]): string => [...new Set(vs.map((v) => dato(v, 'lector')).filter(Boolean))].join(' · ') || 'sin lector en el portal';
  const leidos = (vs: string[][]): number => vs.filter((v) => tonoDe(dato(v, 'estado')) === 'ok').length;
  const armar = (rotulo: string, vs: string[][], detalle: string[]): ReactNode => (
    <Box className="ruta-lector-dia" sx={{ display: 'flex', flexDirection: 'column', gap: '3px', p: '10px 12px', border: '1px solid var(--bd2)', borderRadius: '3px', background: 'var(--s2)' }}>
      <Etiqueta>{rotulo}</Etiqueta>
      <Box component="b" sx={{ font: `600 ${movil ? 16 : 14}px var(--sans)`, color: 'var(--tx)' }}>
        {nombres(vs)}
      </Box>
      <Box component="span" sx={{ font: `${movil ? 13.5 : 12.5}px var(--sans)`, color: 'var(--tx2)' }}>
        {detalle.filter(Boolean).join(' · ')}
      </Box>
    </Box>
  );
  if (deHoy.length) {
    const vs = deHoy.flat();
    const ese = dia ? vs.filter((v) => dato(v, 'fecha_lectura').startsWith(dia)).length : 0;
    return armar(`Asignada ${hoy} a`, vs, [`${fmt(ese)} leídos ${hoy}`, `${fmt(leidos(vs))} de ${fmt(vs.length)} en total`]);
  }
  if (abiertas.length) {
    const vs = abiertas.flat();
    const primera = fechasDe(vs).sort()[0];
    return armar('Asignada a', vs, [`${fmt(leidos(vs))} de ${fmt(vs.length)} leídos`, primera ? `empezó el ${diaCorto(primera.slice(0, 10))}` : 'sin empezar']);
  }
  // Nada abierto: la ultima asignacion (la de la lectura mas nueva).
  let ultima: string[][] = asignaciones[0] ?? [];
  let masNueva = '';
  for (const vs of asignaciones) {
    const f = fechasDe(vs).sort().pop() ?? '';
    if (f > masNueva) {
      ultima = vs;
      masNueva = f;
    }
  }
  return armar('Terminada · estaba asignada a', ultima, [masNueva ? `última lectura ${fechaVisible(masNueva)}` : '']);
}

/** Los dias que se trabajo la ruta (tabla dia_rutas): quien, cuantas lecturas y de que hora a que hora. */
function DiasTrabajados({ ruta }: { ruta: string }) {
  const movil = useMovil();
  const r = useQuery({ queryKey: ['dia-rutas', ruta], queryFn: () => pedir('analisis', { tabla: 'dia_rutas', filters: [{ col: 'ruta', kind: 'in', values: [ruta] }], search: '', sort: [{ col: 'dia', dir: 'desc' }], offset: 0, limit: 60 }) });
  const res = r.data;
  if (r.error || (res && (!res.available || !res.filas.length))) return null;
  const i = (n: string): number => res?.columnas.findIndex((c) => c.name === n) ?? -1;
  const v = (f: string[], k: number): string => (k >= 0 ? (f[k] ?? '') : '');
  const [iDia, iLect, iLecturas, iSin, iPri, iUlt] = ['dia', 'lectores', 'lecturas', 'sin_lectura', 'primera', 'ultima'].map(i) as [number, number, number, number, number, number];
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Etiqueta sx={{ color: 'var(--tx2)' }}>Días trabajados</Etiqueta>
      {!res ? <Box sx={{ color: 'var(--ap)' }}>Cargando los días…</Box> : null}
      {res?.filas.map((f, k) => {
        const hora = (h: string): string => h.slice(0, 5);
        const sin = Number(v(f, iSin)) || 0;
        return (
          <Box key={k} sx={{ display: 'flex', flexDirection: 'column', gap: '2px', py: '6px', borderBottom: '1px solid var(--bd)', font: `${movil ? 14 : 12.5}px var(--sans)` }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'baseline' }}>
              <Box component="b" sx={{ fontWeight: 600, textTransform: 'capitalize' }}>
                {diaSemana(v(f, iDia))}
              </Box>
              <Fecha apagado>{v(f, iPri) ? `${hora(v(f, iPri))} a ${hora(v(f, iUlt))}` : ''}</Fecha>
            </Box>
            <Box sx={{ color: 'var(--tx2)' }}>{[`${fmt(Number(v(f, iLecturas)) || 0)} lecturas`, sin ? `${fmt(sin)} sin lectura` : '', v(f, iLect)].filter(Boolean).join(' · ')}</Box>
          </Box>
        );
      })}
      {res && res.total > res.filas.length ? <Box sx={{ color: 'var(--ap)' }}>{`y ${fmt(res.total - res.filas.length)} días más`}</Box> : null}
    </Box>
  );
}

/** Un medidor de la lista de la ruta: sus valores y su fila de la vista principal. */
interface FilaRuta {
  v: string[];
  id: number;
}

/** La lista vacia del primer dibujo (ver filasLista en FichaRuta). */
const SIN_FILAS: FilaRuta[] = [];

/** Lo que hacen los dos botones de cada medidor (siempre lo del ultimo dibujo de la ficha). */
interface AccionesFila {
  marcar: (f: FilaRuta) => void;
  masDatos: (f: FilaRuta) => void;
}

/**
 * Un medidor de la lista de la ruta, como en las tarjetas de la Lista: la
 * secuencia, el numero y su tipo, la direccion con las entre calles y, con la
 * vista del portal, la lectura y el lector. Aparte (memo) y con las clases de
 * fichas.css: al marcar uno o recorrer la ruta con las flechas solo se vuelven
 * a dibujar el que se marco y el que se desmarco, no los mil de la ruta.
 */
const MedidorDeRuta = memo(function MedidorDeRuta({ f, ix, conEstado, marcado, reincidente, acciones, lat, lng }: { f: FilaRuta; ix: Map<string, number>; conEstado: boolean; marcado: boolean; reincidente: boolean; acciones: AccionesFila; lat: string; lng: string }) {
  const v = f.v;
  const dato = (n: string): string => {
    const i = ix.get(n);
    return i === undefined ? '' : (v[i] ?? '');
  };
  // "Como llegar", directo a Google Maps con el lugar del medidor (el usuario, 2026-11-16: "un link directo a la geo asi
  // evitan hacer tantos clicks los lectores"). Solo si tiene ubicacion.
  const la = Number(dato(lat));
  const lo = Number(dato(lng));
  const llegar = dato(lat).trim() && dato(lng).trim() && Number.isFinite(la) && Number.isFinite(lo) && !(la === 0 && lo === 0) ? `https://www.google.com/maps/dir/?api=1&destination=${la},${lo}` : '';
  const estado = dato('estado');
  const fecha = diaCorto(dato('fecha_lectura').slice(0, 10));
  // La placa completa (numero y tipo), como en el portal: el numero solo puede ser de dos medidores.
  const placa = dato('placa');
  const numero = dato('medidor') || placa.split('-')[0] || `Fila ${fmt(f.id + 1)}`;
  const tipo = dato('tipo_medidor') || (placa.includes('-') ? placa.split('-').pop() : '');
  const entre = nombrePropio(dato('entre_calles'));
  const lugar = [nombrePropio(dato('direccion')), entre ? `e/ ${entre}` : ''].filter(Boolean).join(' · ');
  const lectura = conEstado ? (fecha ? `Leído el ${fecha}` : 'Sin leer') : fecha ? `Última lectura ${fecha}` : 'Sin lecturas';
  const debajo = [lectura, dato('lector')].filter(Boolean).join(' · ');
  return (
    <div id={`ruta-fila-${f.id}`} className="ruta-medidor" data-marcado={marcado || undefined}>
      {/* Tocar el medidor solo lo marca en el mapa (el usuario, 2026-10-10); sus datos, con "Más datos". */}
      <button type="button" className="c-boton marcar-medidor" title="Marcar el medidor en el mapa" aria-pressed={marcado} onClick={() => acciones.marcar(f)}>
        {/* La secuencia de lectura del portal. */}
        <span title="Secuencia de lectura" className="ruta-sec">
          {dato('orden')}
        </span>
        <span className="ruta-datos">
          <span className="ruta-numero">
            <b className="ruta-num">{numero}</b>
            {tipo ? <span className="ruta-tipo">{`tipo ${tipo}`}</span> : null}
          </span>
          <span className={lugar ? 'ruta-lugar' : 'ruta-lugar is-vacio'}>{lugar || 'Sin dirección'}</span>
          {/* Con la vista del portal, como se leyo hoy; con la de consulta, la ultima lectura va en "Más datos" (menos letras). */}
          {conEstado ? (
            <span title={fecha ? 'Fecha de lectura' : ''} className="ruta-debajo">
              {debajo}
            </span>
          ) : null}
        </span>
        {estado || reincidente ? (
          <span className="ruta-marcas">
            {estado ? <Estado valor={estado} /> : null}
            {reincidente ? (
              <Marca tono="run" title={`Más de una visita sin lectura en los últimos ${mesesReincidentes()} meses`}>
                Reincidente
              </Marca>
            ) : null}
            {conEstado && reincidente && tonoDe(estado) !== 'ok' ? (
              <Marca tono="mal" title="Sin leer y con más de una visita sin lectura en los últimos 6 meses: conviene ir primero">
                Prioridad
              </Marca>
            ) : null}
          </span>
        ) : null}
      </button>
      {/* "Más datos" en letras celestes, abajo a la derecha (el usuario, 2026-10-10: "asi se siente menos el ruido visual"),
          y arriba "Cómo llegar" (2026-11-16), cada uno con su icono al lado del texto (2026-11-27). */}
      <div className="ruta-mas">
        {llegar ? (
          <a className="c-boton como-llegar" href={llegar} target="_blank" rel="noopener noreferrer" title="Abre Google Maps con el camino hasta el medidor">
            <Icono nombre="llegar" t={13} />
            Cómo llegar
          </a>
        ) : null}
        <button type="button" className="c-boton mas-datos" title="Todos los datos del medidor, con su última lectura" onClick={() => acciones.masDatos(f)}>
          <Icono nombre="info" t={14} />
          Más datos
        </button>
      </div>
    </div>
  );
});

export function FichaRuta({ ruta, soloPendientes }: { ruta: string; soloPendientes: boolean }) {
  const meta = useEstado((e) => e.meta);
  const movil = useMovil();
  const [filtro, setFiltro] = useState<Filtro>(soloPendientes ? 'sinleer' : 'todos');
  // El medidor de la lista marcado en el mapa (la fila queda resaltada).
  const [marcado, setMarcado] = useState<number | null>(null);
  // Lo escrito en el buscador de la ruta.
  const [busca, setBusca] = useState('');
  const hayBusca = busca.trim() !== '';
  // Se esta mirando el mapa del Mapa: la ruta ya esta a la vista ("Ver en el mapa" no hace falta).
  const enElMapa = useEstado((e) => e.tab === 'mapa' && e.modo === 'mapa');
  // "El más cercano a mí": solo en el celular, mirando el mapa (en la PC no se pide la ubicación).
  const cercaMio = enElMapa && movil;
  // Un lector no consulta los reincidentes (el usuario, 2026-11-05): sin esos filtros (la marca en cada medidor queda).
  const conReinc = useEstado((e) => conReincidentes(e));
  const col = (n: string) => meta.columns.find((c) => c.name === n);
  // Donde esta cada columna en una fila (una vez: se usa por cada medidor de la ruta).
  const ix = useMemo(() => new Map(meta.columns.map((c) => [c.name, c.index])), [meta]);
  const dato = (v: string[], n: string): string => {
    const i = ix.get(n);
    return i === undefined ? '' : (v[i] ?? '');
  };
  // Con el estado de cada pedido del portal: lector del dia, avance y sin leer.
  const conEstado = !!col('estado');
  // Abrir la ficha es entrar en la ruta: si se la busco, el mapa ya muestra sus medidores (el usuario, 2026-10-10).
  useEffect(() => abrirRutaEnMapa(ruta), [ruta]);
  const r = useQuery(consultaRuta(meta, ruta));
  const res = r.data;
  // Las mismas filas en cada dibujo (asi cada medidor de la lista se vuelve a dibujar solo si cambia lo suyo).
  const filas = useMemo<FilaRuta[]>(() => (res?.rows ?? []).map((v, i) => ({ v, id: res!.rowIds[i]! })), [res]);
  // Lo que mira el buscador de la ruta en cada medidor, sin tildes ni mayusculas (una vez, no a cada letra).
  const textoDe = (f: FilaRuta): string => fold([dato(f.v, 'medidor'), dato(f.v, 'placa'), dato(f.v, 'direccion'), dato(f.v, 'entre_calles')].join(' '));
  const textoBusca = useMemo(() => new Map(filas.map((f) => [f, textoDe(f)])), [filas, ix]);
  // La lista de medidores se dibuja en diferido (useDeferredValue): al abrir una ruta grande o al escribir en su
  // buscador, la ficha responde enseguida y la lista se completa apenas puede, sin trabar el dedo (mil medidores son un
  // rato en un celular). El filtro, la cuenta y el anterior/siguiente usan lo de ahora.
  const filasLista = useDeferredValue(filas, SIN_FILAS);
  const filtroLista = useDeferredValue(filtro);
  const buscaLista = useDeferredValue(busca);
  const distintos = (n: string): string[] => [...new Set(filas.map((f) => dato(f.v, n)).filter(Boolean))];
  // La zona que se llama como el partido ("OMBU" y "Ombú") no se repite; si es otra, con mayuscula inicial.
  const partidos = distintos('partido');
  const zonas = distintos('zona').filter((z) => !partidos.some((p) => mismoLugar(z, p)));
  const subtitulo = res
    ? [
        ['Zona', zonas.map(nombrePropio).join(', ')],
        ['Partido', partidos.join(', ')],
      ]
        .filter(([, x]) => x)
        .map(([k, x]) => `${k}: ${x}`)
        .join(' · ')
    : 'cargando…';

  // Donde esta cada medidor (null si no tiene coordenadas).
  const iLat = meta.lat ? col(meta.lat)?.index : undefined;
  const iLng = meta.lng ? col(meta.lng)?.index : undefined;
  const lugarDe = (v: string[]): { lat: number; lng: number } | null => {
    if (iLat === undefined || iLng === undefined) return null;
    const a = (v[iLat] ?? '').trim();
    const b = (v[iLng] ?? '').trim();
    const lat = Number(a);
    const lng = Number(b);
    return a && b && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  };

  // El recorrido en el mapa (el usuario, 2026-10-10): con la ficha abierta en el Mapa, la linea de sus medidores en el
  // orden de lectura y, de cerca, la secuencia de cada uno. Se saca al cerrar la ficha.
  useEffect(() => {
    if (!res || useEstado.getState().tab !== 'mapa') return undefined;
    const puntos = filas.flatMap((f) => {
      const p = lugarDe(f.v);
      return p ? [{ ...p, orden: dato(f.v, 'orden') }] : [];
    });
    mostrarRecorridoEnMapa(puntos.length ? puntos : null);
    return () => mostrarRecorridoEnMapa(null);
  }, [res]);

  /** Lo de la ficha del medidor (con "‹ Ruta" para volver). */
  const volver = (): void => mostrarDetalle({ tipo: 'ruta', ruta, soloPendientes });
  const masDatosDe = (f: FilaRuta): void => mostrarDetalle({ tipo: 'medidor', rowId: f.id, values: f.v, volver, volverEtiqueta: 'Ruta' });
  /**
   * Marca un medidor en el mapa (el usuario, 2026-10-10: "que me los marque en el mapa solamente"): lo centra, resalta
   * su fila y, en el celular, baja la ficha. Fuera del Mapa (no hay mapa), abre su ficha.
   */
  const marcarFila = (f: FilaRuta, llevarALaFila = false): void => {
    if (useEstado.getState().tab !== 'mapa') return masDatosDe(f);
    const p = lugarDe(f.v);
    if (!p) {
      avisar('Este medidor no tiene ubicación en el mapa. Tocá "Más datos" para ver su dirección.');
      return;
    }
    setMarcado(f.id);
    centrarEnMedidor(p.lat, p.lng);
    if (movil) minimizarDetalle();
    if (llevarALaFila) requestAnimationFrame(() => document.getElementById(`ruta-fila-${f.id}`)?.scrollIntoView({ block: 'nearest' }));
  };
  // Anterior / Siguiente: la ficha publica donde esta el marcado (lo usa el boton de abajo en el celular).
  const navActual = useRef<NavRuta | null>(null);
  useEffect(() => {
    // Las flechas llaman a lo del ultimo dibujo (el que se guarda puede ser de uno anterior: ponerNavRuta).
    const n = navActual.current;
    ponerNavRuta(n && { ...n, anterior: n.anterior && (() => navActual.current?.anterior?.()), siguiente: n.siguiente && (() => navActual.current?.siguiente?.()) });
  });
  useEffect(() => () => ponerNavRuta(null), []);
  // Los botones de cada medidor llaman a lo de este dibujo por una referencia: asi no cambian y la fila no se redibuja.
  const ultimas = useRef<AccionesFila>({ marcar: marcarFila, masDatos: masDatosDe });
  ultimas.current = { marcar: marcarFila, masDatos: masDatosDe };
  const acciones = useMemo<AccionesFila>(() => ({ marcar: (f) => ultimas.current.marcar(f), masDatos: (f) => ultimas.current.masDatos(f) }), []);
  const [buscandoCerca, setBuscandoCerca] = useState(false);

  const cuerpo = (): ReactNode => {
    navActual.current = null;
    if (r.error) return <Box sx={{ color: 'var(--ap)' }}>{(r.error as Error).message}</Box>;
    if (!res) return null;
    if (!filas.length) return <Box sx={{ color: 'var(--ap)' }}>No hay medidores con esa ruta en los datos.</Box>;
    const idDe = (v: string[]): string => dato(v, 'placa') || dato(v, 'medidor');
    const leido = (v: string[]): boolean => tonoDe(dato(v, 'estado')) === 'ok';
    const primera = filas[0]!.v;
    const total = filas.length;
    const leidos = filas.filter((f) => leido(f.v)).length;
    const sinLeer = total - leidos;
    const lat = meta.lat ? col(meta.lat) : undefined;
    const sinUbicacion = lat ? filas.filter((f) => !(f.v[lat.index] ?? '').trim()).length : 0;
    const fechas = filas.map((f) => dato(f.v, 'fecha_lectura')).filter(Boolean).sort();
    const pct = total ? Math.round((leidos / total) * 100) : 0;
    const reinc = conReinc ? filas.filter((f) => esReincidente(idDe(f.v))).length : 0;
    const prioridad = conReinc ? filas.filter((f) => esReincidente(idDe(f.v)) && !leido(f.v)).length : 0;
    const estadosSinLeer = [...new Set(filas.filter((f) => !leido(f.v)).map((f) => dato(f.v, 'estado')))];
    const cumple: Record<Filtro, (v: string[]) => boolean> = {
      todos: () => true,
      sinleer: (v) => !leido(v),
      leidos: (v) => leido(v),
      reincidentes: (v) => esReincidente(idDe(v)),
      prioridad: (v) => esReincidente(idDe(v)) && !leido(v),
    };
    const opciones: Array<[Filtro, string, number, string]> = conEstado
      ? [
          ['todos', 'Todos', total, 'Todos, primero los que falta leer'],
          ['sinleer', 'Sin leer', sinLeer, 'Lo que falta leer, en el orden de lectura'],
          ['leidos', 'Leídos', leidos, 'Los ya leídos'],
          ['reincidentes', 'Reincidentes', reinc, 'Más de una visita sin lectura en los últimos 6 meses'],
          ['prioridad', 'Prioridad', prioridad, 'Sin leer y reincidentes: conviene ir primero'],
        ]
      : [
          ['todos', 'Todos', total, 'Todos, en el orden de lectura'],
          ['reincidentes', 'Reincidentes', reinc, 'Más de una visita sin lectura en los últimos 6 meses'],
        ];
    /**
     * Los medidores que se listan: los del filtro elegido y, si se escribio algo, los que tienen cada palabra en el
     * numero, la placa, la direccion o las entre calles, o un numero que es su secuencia (el usuario, 2026-11-16:
     * "buscador por secuencia", como llegan las solicitudes: ruta y secuencia). "sec 7800" busca solo la secuencia; un
     * numero solo, tambien en lo demas, con el de esa secuencia primero.
     */
    const elegir = (de: FilaRuta[], cual: Filtro, texto: string): FilaRuta[] => {
      let out = de.filter((f) => cumple[conEstado ? cual : cual === 'reincidentes' ? cual : 'todos'](f.v));
      // En "Todos", primero lo que falta leer (en el orden de lectura) y despues lo leido.
      if (cual === 'todos' && conEstado) out = [...out.filter((f) => !leido(f.v)), ...out.filter((f) => leido(f.v))];
      const sec = (f: FilaRuta): string => secuenciaDe(dato(f.v, 'orden'));
      const pedida = secuenciaPedida(texto);
      if (pedida !== null) return out.filter((f) => sec(f) === pedida);
      const palabras = fold(texto).split(/\s+/).filter(Boolean);
      if (palabras.length) {
        const numero = (p: string): string | null => (/^\d+$/.test(p) ? String(Number(p)) : null);
        out = out.filter((f) => {
          const t = textoBusca.get(f) ?? textoDe(f);
          return palabras.every((p) => t.includes(p) || (numero(p) !== null && sec(f) === numero(p)));
        });
        const una = palabras.length === 1 ? numero(palabras[0]!) : null;
        if (una !== null) out = [...out.filter((f) => sec(f) === una), ...out.filter((f) => sec(f) !== una)];
      }
      return out;
    };
    const elegidas = elegir(filas, filtro, busca);
    // Lo que se dibuja, con lo diferido (ver filasLista): casi siempre es lo mismo que elegidas.
    const lista = filasLista === filas && filtroLista === filtro && buscaLista === busca ? elegidas : elegir(filasLista, filtroLista, buscaLista);
    // Anterior / Siguiente: entre los de la lista (con su filtro y su busqueda) que tienen ubicacion.
    const conLugar = elegidas.filter((f) => lugarDe(f.v));
    const k = marcado === null ? -1 : conLugar.findIndex((f) => f.id === marcado);
    navActual.current =
      k < 0
        ? null
        : {
            ruta,
            posicion: k + 1,
            total: conLugar.length,
            orden: dato(conLugar[k]!.v, 'orden'),
            anterior: k > 0 ? () => marcarFila(conLugar[k - 1]!, true) : null,
            siguiente: k < conLugar.length - 1 ? () => marcarFila(conLugar[k + 1]!, true) : null,
          };
    const nav = navActual.current;
    // El mas cercano a donde esta el lector (el usuario, 2026-10-10), entre los de la ruta con ubicacion.
    const masCercano = (): void => {
      setBuscandoCerca(true);
      ubicarmeEnElMapa()
        .then((yo) => {
          const metros = (p: { lat: number; lng: number }): number => Math.hypot((p.lat - yo.lat) * 110540, (p.lng - yo.lng) * 111320 * Math.cos((yo.lat * Math.PI) / 180));
          let mejor: { f: (typeof filas)[number]; m: number } | null = null;
          for (const f of filas) {
            const p = lugarDe(f.v);
            if (p && (!mejor || metros(p) < mejor.m)) mejor = { f, m: metros(p) };
          }
          if (!mejor) return avisar('Ningún medidor de la ruta tiene ubicación en el mapa.');
          setFiltro('todos');
          setBusca('');
          marcarFila(mejor.f, true);
          const m = Math.round(mejor.m);
          avisar(`El más cercano: secuencia ${dato(mejor.f.v, 'orden') || '?'}, a ${m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`}.`);
        })
        .catch((err: unknown) => avisar((err as Error).message, true))
        .finally(() => setBuscandoCerca(false));
    };
    const lectores = new Map<string, { total: number; leidos: number }>();
    for (const f of filas) {
      const l = dato(f.v, 'lector') || '(sin lector)';
      const x = lectores.get(l) ?? { total: 0, leidos: 0 };
      x.total++;
      if (leido(f.v)) x.leidos++;
      lectores.set(l, x);
    }
    const fila = (k: string, x: string): ReactNode =>
      x ? (
        <Box key={k} sx={{ display: 'grid', gridTemplateColumns: movil ? '128px minmax(0, 1fr)' : '136px minmax(0, 1fr)', gap: '10px', py: movil ? '9px' : '5px', borderBottom: '1px solid var(--bd)', font: `${movil ? 14.5 : 12.5}px var(--sans)` }}>
          <Box component="span" sx={{ color: 'var(--ap)' }}>
            {k}
          </Box>
          <span>{x}</span>
        </Box>
      ) : null;
    const tablas = meta.analisis ?? [];
    return (
      <>
        <Box className="route-meta" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 12px' }}>
          {/* El ciclo, con su nombre: solo, el numero no dice que es. */}
          {distintos('ciclo').length ? (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--tx2)', font: `${movil ? 14 : 12.5}px var(--sans)` }}>
              {distintos('ciclo').length === 1 ? 'Ciclo' : 'Ciclos'}
              {distintos('ciclo').map((c) => (
                <Ciclo key={c} valor={c} color={colorDeCiclo(c)} />
              ))}
            </Box>
          ) : null}
          {dato(primera, 'estado_ruta') ? <Estado valor={dato(primera, 'estado_ruta')} /> : null}
          {/* P es de lectura y R, una revisita (lo que quedo sin leer). */}
          {distintos('tipo_ruta').map((t) => (
            <Box key={t} component="span" title={`Tipo de ruta ${t}`} sx={{ color: 'var(--tx2)', font: '12.5px var(--sans)' }}>
              {TIPOS_RUTA[t] ?? t}
            </Box>
          ))}
        </Box>
        {conEstado ? <LectorDelDia filas={filas.map((f) => f.v)} dato={dato} /> : null}
        {(() => {
          // La lista de medidores (con la vista del portal, adentro de "Medidores", con el avance).
          const medidores = (): ReactNode => (
            <>
              <Box sx={{ display: conEstado ? 'flex' : 'none', flexDirection: 'column', gap: '6px' }}>
                <Box sx={{ font: `${movil ? 14 : 12.5}px var(--sans)`, color: 'var(--tx2)' }}>
                  <Mono peso={700}>{`${pct} %`}</Mono>
                  {` leído · ${fmt(leidos)} de ${fmt(total)} medidores${sinLeer ? ` · ${fmt(sinLeer)} sin leer` : ''}`}
                </Box>
                <Box role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} title={`${pct} % leído`} sx={{ height: 6, borderRadius: '1px', background: 'var(--s3)', overflow: 'hidden' }}>
                  <Box sx={{ width: `${pct}%`, height: '100%', background: 'var(--ok)' }} />
                </Box>
              </Box>
              {/* "Ver en el mapa" solo si no se esta mirando el mapa (en el mapa, la ruta ya esta a la vista). "Ver en la
                  lista" se saco (el usuario, 2026-10-10: "siento que es inutil"). */}
              {!enElMapa || (conEstado && sinLeer) ? (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                  {!enElMapa ? (
                    <Boton primario icono="mapa" titulo="Todos los medidores de la ruta en el mapa" onClick={() => verRutaEnMapa(ruta)}>
                      Ver en el mapa
                    </Boton>
                  ) : null}
                  {conEstado && sinLeer ? (
                    <Boton titulo="Solo lo que falta leer de la ruta" onClick={() => verRutaEnMapa(ruta, estadosSinLeer)}>
                      {`Sin leer en el mapa (${fmt(sinLeer)})`}
                    </Boton>
                  ) : null}
                </Box>
              ) : null}
              {/* El buscador de la ruta (el usuario, 2026-10-10: "adentro de las rutas me gustaria que haya un buscador"). */}
              <Campo
                id="ruta-buscar"
                type="search"
                icono="buscar"
                ancho="100%"
                autoComplete="off"
                spellCheck={false}
                placeholder={`Buscar entre los ${fmt(total)}: número, calle o secuencia`}
                aria-label="Buscar un medidor de la ruta, por número, calle o secuencia"
                value={busca}
                onChange={(ev) => setBusca(ev.currentTarget.value)}
              />
              {conEstado ? (
                <Box role="group" aria-label="Qué medidores ver" sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {opciones
                    .filter(([id, , n]) => id === 'todos' || id === filtro || n > 0)
                    .map(([id, nombre, n, ayuda]) => (
                      <Ficha key={id} activa={filtro === id} cuenta={fmt(n)} titulo={ayuda} onClick={() => setFiltro(id)}>
                        {nombre}
                      </Ficha>
                    ))}
                </Box>
              ) : null}
              {/* Con la vista de consulta, una sola ficha para los reincidentes (tocarla otra vez, todos) y, mirando el
                  mapa en el celular, "El más cercano a mí" (en letras celestes, como "Más datos"; no en la PC, donde
                  no se pide la ubicación: el usuario, 2026-10-10). */}
              {(!conEstado && reinc) || (cercaMio && conLugar.length) ? (
                <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 14px' }}>
                  {!conEstado && reinc ? (
                    <Ficha activa={filtro === 'reincidentes'} cuenta={fmt(reinc)} titulo="Más de una visita sin lectura en los últimos 6 meses" onClick={() => setFiltro(filtro === 'reincidentes' ? 'todos' : 'reincidentes')}>
                      Solo reincidentes
                    </Ficha>
                  ) : null}
                  {cercaMio && filas.some((f) => lugarDe(f.v)) ? (
                    <ButtonBase
                      id="ruta-cercano"
                      disabled={buscandoCerca}
                      onClick={masCercano}
                      title="Marca en el mapa el medidor de la ruta más cercano a donde estás (usa la ubicación del celular, que no sale de él)"
                      sx={{ gap: '5px', font: `500 ${movil ? 14 : 12.5}px var(--sans)`, color: 'var(--ac)', py: movil ? '6px' : '2px', '&:hover, &:focus-visible': { textDecoration: 'underline' } }}
                    >
                      <Icono nombre="cerca" t={15} />
                      {buscandoCerca ? 'Buscando dónde estás…' : 'El más cercano a mí'}
                    </ButtonBase>
                  ) : null}
                </Box>
              ) : null}
              {/* Con un medidor marcado: Anterior / Siguiente en el orden de la lista (el usuario, 2026-10-10). */}
              {nav ? (
                <Box
                  id="ruta-nav"
                  sx={{ position: 'sticky', top: 0, zIndex: 2, display: 'flex', alignItems: 'center', gap: 1, p: '6px 0', background: 'var(--s1)', borderBottom: '1px solid var(--bd)' }}
                >
                  <Boton icono="izquierda" disabled={!nav.anterior} onClick={() => nav.anterior?.()} titulo="El medidor anterior en la lista">
                    Anterior
                  </Boton>
                  <Box sx={{ flex: 1, textAlign: 'center', font: `${movil ? 14 : 12.5}px var(--sans)`, color: 'var(--tx2)' }}>
                    {`${fmt(nav.posicion)} de ${fmt(nav.total)}`}
                    {nav.orden ? <Box component="span" sx={{ color: 'var(--ap)' }}>{` · sec. ${nav.orden}`}</Box> : null}
                  </Box>
                  <Boton disabled={!nav.siguiente} onClick={() => nav.siguiente?.()} titulo="El medidor siguiente en la lista">
                    Siguiente
                    <Icono nombre="derecha" t={16} />
                  </Boton>
                </Box>
              ) : null}
              {hayBusca ? (
                <Box id="ruta-encontrados" sx={{ font: `${movil ? 13.5 : 12.5}px var(--sans)`, color: 'var(--tx2)' }}>
                  {elegidas.length === 1 ? '1 medidor encontrado' : `${fmt(elegidas.length)} medidores encontrados`}
                </Box>
              ) : null}
              <Box className="route-rows">
                {!elegidas.length ? <Box sx={{ color: 'var(--ap)' }}>{hayBusca ? 'Ningún medidor coincide: probá con otro número, calle o secuencia.' : 'Ningún medidor de la ruta.'}</Box> : null}
                {lista.map((f) => (
                  <MedidorDeRuta key={f.id} f={f} ix={ix} conEstado={conEstado} marcado={marcado === f.id} reincidente={esReincidente(idDe(f.v))} acciones={acciones} lat={meta.lat ?? ''} lng={meta.lng ?? ''} />
                ))}
                {res.total > res.rows.length ? <Box sx={{ color: 'var(--ap)', mt: 1 }}>{`y ${fmt(res.total - res.rows.length)} más`}</Box> : null}
              </Box>
            </>
          );
          return conEstado ? (
          <Plegable
            titulo="Medidores"
            abierta={soloPendientes}
            cuenta={`${pct} % leído de ${fmt(total)}`}
            ayuda="Tocá para ver el avance y la lista de medidores de la ruta"
          >
            {medidores}
          </Plegable>
        ) : (
          // Con la vista de consulta, la lista va directo, sin desplegable (el usuario, 2026-10-10: "mas simple").
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>{medidores()}</Box>
        );
      })()}
        <Plegable titulo="Mostrar más" ayuda={conEstado ? 'Las fechas, las localidades, a quién está asignada y los días que se trabajó' : 'La última lectura, las localidades y los días que se trabajó'}>
          {() => (
            <>
              <Box>
                {conEstado ? fila('Sin leer', sinLeer ? fmt(sinLeer) : 'Ninguno') : null}
                {conEstado ? fila('Primera lectura', fechas.length ? fechaVisible(fechas[0]!) : '') : null}
                {fila('Última lectura', fechas.length ? fechaVisible(fechas[fechas.length - 1]!) : '')}
                {fila('Fin del ciclo', distintos('fin_ciclo').map((d) => fechaVisible(d)).join(', '))}
                {fila('Localidades', distintos('localidad').join(', '))}
                {fila('Sin ubicación', sinUbicacion ? `${fmt(sinUbicacion)} (no se ven en el mapa)` : '')}
              </Box>
              {conEstado ? <Etiqueta sx={{ color: 'var(--tx2)', mt: 1 }}>{lectores.size === 1 ? 'Asignada a' : 'Asignada a (por medidor)'}</Etiqueta> : null}
              <Box sx={{ display: conEstado ? undefined : 'none' }}>
                {[...lectores]
                  .sort((p, q) => q[1].total - p[1].total)
                  .map(([nombre, x]) => (
                    <Box key={nombre} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, py: '5px', borderBottom: '1px solid var(--bd)', font: `${movil ? 14 : 12.5}px var(--sans)` }}>
                      <span>{nombre}</span>
                      <Box component="span" sx={{ color: 'var(--ap)' }}>{`${fmt(x.leidos)} leídos de ${fmt(x.total)}`}</Box>
                    </Box>
                  ))}
              </Box>
              {tablas.includes('dia_rutas') ? <DiasTrabajados ruta={ruta} /> : null}
            </>
          )}
        </Plegable>
      </>
    );
  };

  return (
    <>
      <CabezaFicha etiqueta="Ruta" titulo={ruta} sub={subtitulo} />
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, p: '14px 16px 24px' }}>{cuerpo()}</Box>
    </>
  );
}
