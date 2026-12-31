import { useState } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useQuery } from '@tanstack/react-query';
import type { LecturasResponse, OrdItem, OrdLectura } from '@visualizador/shared/contrato';
import { diaCorto, fechaVisible } from '@visualizador/shared/reglas/fechas';
import { MESES_EN_LA_PAGINA } from '@visualizador/shared/reglas/formato';
import { hayServidor, pedir } from '../api/api';
import { fmt } from '../lib/formato';
import { useMovil } from '../lib/movil';
import { useEstado } from '../estado/estado';
import { Codigo, Estado, Fecha, Luz, Marca, Mono, Seccion } from '../componentes/controles';
import type { Tono } from '../tema/tokens';
import { conNombres, useCatalogo } from '../pestanas/ordenativos/catalogo';
import { esReincidente, mesesReincidentes, tablaReincidentes } from '../pestanas/mapa/vistas';
import { esSupervisor } from '../app/pestanas';
import './fichas.css';

/*
 * Lo que la ficha de un medidor suma a sus datos, para consultar todo en un
 * solo lugar (como src/client/ficha.ts):
 *
 *   resumen                lo esencial, arriba de todo: el estado del medidor,
 *                          cuando se leyo y si es reincidente.
 *   aviso de reincidencia  si tuvo mas de una visita sin lectura: las fechas,
 *                          el motivo y que hacer.
 *   historial              sus visitas, de la mas nueva a la mas vieja: como
 *                          se tomo o se cerro cada una, quien y con que
 *                          ordenativos. Cerrado de entrada, como todo lo que
 *                          se despliega (el usuario, 2026-11-16: "asi el
 *                          usuario ELIGE que quiere ver").
 */

export type Fila = Record<string, string>;

/** Las filas de una tabla de analisis de un medidor (por placa). */
async function filasDelMedidor(tabla: string, placa: string): Promise<Fila[]> {
  const res = await pedir('analisis', { tabla, filters: [{ col: 'placa', kind: 'in', values: [placa] }], search: '', sort: [], offset: 0, limit: 200 });
  if (!res.available) return [];
  const nombres = res.columnas.map((c) => c.name);
  return res.filas.map((f) => Object.fromEntries(nombres.map((n, i) => [n, f[i] ?? ''])));
}

const useFilasDelMedidor = (tabla: string, placa: string, activo = true) =>
  useQuery({ queryKey: ['ficha', tabla, placa], queryFn: () => filasDelMedidor(tabla, placa), enabled: activo && !!placa });

const texto = (movil: boolean) => ({ font: `${movil ? 14 : 12.5}px/1.4 var(--sans)`, color: 'var(--tx)' });
const apagado = (movil: boolean) => ({ font: `${movil ? 13 : 12}px/1.4 var(--sans)`, color: 'var(--ap)' });

/** Anota si una seccion de la ficha quedo abierta o cerrada (ver `abiertas` en estado.ts). */
function recordarAbierta(nombre: string, abierta: boolean): void {
  useEstado.setState((e) => ({ abiertas: abierta ? [...e.abiertas.filter((n) => n !== nombre), nombre] : e.abiertas.filter((n) => n !== nombre) }));
}

/**
 * Una seccion que se abre y se cierra tocando su titulo; lo de adentro se arma
 * la primera vez que se abre (para traer lo que muestra); `cuenta` va al lado
 * del titulo. Con `recordar`, la proxima ficha la abre o la deja cerrada como
 * la dejo el usuario (2026-11-25).
 */
export function Plegable({ titulo, abierta = false, recordar, cuenta, ayuda, children }: { titulo: string; abierta?: boolean; recordar?: string; cuenta?: ReactNode; ayuda?: string; children: (abierta: boolean) => ReactNode }) {
  const deAntes = useEstado((e) => (recordar ? e.abiertas.includes(recordar) : false));
  const [abre, setAbre] = useState(abierta || deAntes);
  const [vista, setVista] = useState(abierta || deAntes);
  return (
    <Box className="plegable" title={ayuda ?? 'Tocá para abrir o cerrar'} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Seccion
        titulo={titulo}
        plegada={!abre}
        derecha={cuenta != null ? <Mono apagado fs="11.5px">{cuenta}</Mono> : undefined}
        onClick={() => {
          setAbre(!abre);
          if (!abre) setVista(true);
          if (recordar) recordarAbierta(recordar, !abre);
        }}
      />
      {vista ? <Box sx={{ display: abre ? 'flex' : 'none', flexDirection: 'column', gap: 1 }}>{children(abre)}</Box> : null}
    </Box>
  );
}

/** Arriba de la ficha: estado, cuando se leyo y si es reincidente. */
export function ResumenFicha({ dato }: { dato: (col: string) => string }) {
  const movil = useMovil();
  const estado = dato('estado');
  const id = dato('placa') || dato('medidor');
  // En la pagina web, una visita mas nueva cargada desde la pagina (Cargar reportes) que todavia no paso por la PC.
  const placa = dato('placa');
  const web = useQuery({ queryKey: ['ultima-lectura', placa], queryFn: () => pedir('ultima-lectura', { placa }), enabled: !hayServidor() && !estado && !!placa, staleTime: Infinity });
  const publicada = dato('fecha_lectura');
  const fecha = web.data?.dia && web.data.dia > publicada.slice(0, 10) ? web.data.dia : publicada;
  return (
    <Box className="ficha-resumen" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 12px' }}>
      {estado ? <Estado valor={estado} fs={movil ? '14.5px' : '13px'} /> : null}
      <Box component="span" sx={{ ...texto(movil), color: 'var(--tx2)' }}>
        {/* Con la vista de consulta (sin el estado del portal) la fecha es la de la ultima lectura (el usuario, 2026-10-10). */}
        {fecha ? (
          <>
            {estado ? 'Leído el ' : 'Última lectura el '}
            <Fecha peso={600}>{fechaVisible(fecha)}</Fecha>
          </>
        ) : estado ? (
          'Todavía sin leer'
        ) : (
          'Sin lecturas'
        )}
      </Box>
      {esReincidente(id) ? (
        <Marca tono="run" title={`Más de una visita sin lectura en los últimos ${mesesReincidentes()} meses`}>
          Reincidente
        </Marca>
      ) : null}
    </Box>
  );
}

/** Un aviso destacado (la reincidencia). */
export function Aviso({ tono, titulo, children }: { tono: Tono; titulo: string; children: ReactNode }) {
  const movil = useMovil();
  return (
    <Box role="note" sx={{ display: 'flex', flexDirection: 'column', gap: '6px', p: '10px 12px', border: `1px solid var(--${tono})`, background: `var(--${tono}bg)`, borderRadius: '3px', ...texto(movil) }}>
      <Box component="strong" sx={{ color: `var(--${tono})`, fontWeight: 600 }}>
        {titulo}
      </Box>
      {children}
    </Box>
  );
}

const Rotulo = ({ children }: { children: string }) => (
  <Box component="span" sx={{ color: 'var(--ap)', fontWeight: 600 }}>
    {children}
  </Box>
);

/** "16/09 · 17/09 · 23/09" desde "2026-09-16 · ..." (o como venga). */
const fechasCortas = (t: string): string => t.replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3/$2');

/** Aviso de un medidor con mas de una visita sin lectura (nada si no es reincidente). */
export function AvisoReincidencia({ placa, tablas }: { placa: string; tablas: string[] }) {
  // Un lector ve solo las fechas: su tabla no trae el motivo, que hacer ni quien leyo.
  const tabla = tablaReincidentes(tablas) ?? '';
  const activo = !!placa && !!tabla && esReincidente(placa);
  const r = useFilasDelMedidor(tabla, placa, activo);
  const f = r.data?.[0];
  if (!activo || !f) return null;
  return (
    <Aviso tono="run" titulo={`${f['veces'] ?? ''} visitas sin lectura en los últimos ${mesesReincidentes()} meses${f['fechas'] ? `: ${fechasCortas(f['fechas'])}` : ''}`}>
      {f['motivo'] ? (
        <div>
          <Rotulo>Motivo: </Rotulo>
          {f['motivo']}
        </div>
      ) : null}
      {f['sugerencia'] ? (
        <div>
          <Rotulo>Qué hacer: </Rotulo>
          {f['sugerencia']}
        </div>
      ) : null}
      {f['ultimo_lector'] ? <Box sx={{ color: 'var(--tx2)' }}>{`Último lector: ${f['ultimo_lector']}`}</Box> : null}
    </Aviso>
  );
}

/** Una fila de una lista de visitas (el historial): fecha y hora, como fue, quien y los ordenativos. */
/** `quien` undefined: sin la columna de quien (un lector no ve quien hizo cada visita; el usuario, 2026-11-21). */
export function FilaVisita({ cuando, marca, quien, detalle, titulo, tono }: { cuando: string; marca: ReactNode; quien: string | undefined; detalle?: string; titulo?: string; tono?: Tono }) {
  // Con las clases de fichas.css (el mismo aspecto que con el sx: texto() y apagado() de arriba): hay hasta cien.
  return (
    <div className={tono ? `ficha-visita con-tono tono-${tono}` : 'ficha-visita'} title={titulo}>
      <div className="ficha-visita-fila">
        {tono ? <Fecha peso={600}>{cuando}</Fecha> : <Fecha>{cuando}</Fecha>}
        {marca}
        {quien === undefined ? null : <span className="ficha-visita-quien">{quien || '—'}</span>}
      </div>
      {detalle ? <div className="ficha-visita-detalle">{detalle}</div> : null}
    </div>
  );
}

/**
 * Como se tomo o se cerro una visita: leida (con el estado cargado), cerrada
 * con I (el "Modo Lectura" I del reporte: imposibilidad de lectura) o sin
 * lectura (una visita sin estado que no se cerro con I, o de la que no se sabe
 * el modo: la API no lo trae).
 */
export function comoSeCerro(l: { conValor: boolean; modo?: string }): { texto: string; tono: Tono; ayuda: string } {
  if (l.modo === 'I') return { texto: 'Cerrado con I', tono: 'mal', ayuda: 'Cerrado con I: imposibilidad de lectura' };
  if (l.conValor) return { texto: 'Leído', tono: 'ok', ayuda: 'Se leyó el estado' };
  return { texto: 'Sin lectura', tono: 'run', ayuda: 'Visita sin estado' };
}

/**
 * Las visitas de un medidor, una por renglon: cuando, como se tomo o se cerro, quien y con que ordenativos. Cada
 * visita con una franja del color de como se tomo y la fecha en negrita (el usuario, 2026-11-11: que se distinga
 * cada fecha; se probo un renglon por mes y quedaba uno por visita: se lee casi siempre una vez por mes).
 */
/** `conOrdenativos` false: sin los codigos de cada visita (en la ficha ya estan en la seccion Ordenativos). */
export function ListaVisitas({ lecturas, conOrdenativos = true }: { lecturas: LecturasResponse['lecturas']; conOrdenativos?: boolean }) {
  // Quien hizo cada visita, solo para supervisores y el admin: un lector ve la fecha y como se tomo (el usuario,
  // 2026-11-21; a un lector tampoco le llega: publicar.ts).
  const conQuien = esSupervisor();
  return (
    <Box>
      {lecturas.map((l, i) => {
        const como = comoSeCerro(l);
        return (
          <FilaVisita
            key={i}
            tono={como.tono}
            cuando={`${diaCorto(l.dia)} ${l.hora.slice(0, 5)}`}
            marca={
              <span title={como.ayuda} className="ficha-visita-como">
                <Luz tono={como.tono} />
                {como.texto}
              </span>
            }
            quien={conQuien ? l.lector : undefined}
            {...(conOrdenativos && l.ordenativos ? { detalle: `Ordenativos: ${conNombres(l.ordenativos)}` } : {})}
          />
        );
      })}
    </Box>
  );
}

/**
 * Cuantas visitas muestra de entrada la ficha de un medidor (el usuario, 2026-11-11, con un año de diarios): un
 * lector consulta la ultima y su tendencia, 5 alcanzan; un supervisor compara mas atras, 10. Las demas, con "Ver las N anteriores".
 */
const VISITAS_LECTOR = 5;
const VISITAS_SUPERVISOR = 10;

/** El historial de visitas del medidor: como se tomo o se cerro cada una, de la mas nueva a la mas vieja. */
export function SeccionLecturas({ placa }: { placa: string }) {
  const movil = useMovil();
  useCatalogo((c) => c.listo);
  const r = useQuery({ queryKey: ['lecturas', placa], queryFn: () => pedir('lecturas', { placa }) });
  const lecturas = r.data?.lecturas ?? [];
  const [todas, setTodas] = useState(false);
  const tope = esSupervisor() ? VISITAS_SUPERVISOR : VISITAS_LECTOR;
  const vistas = todas ? lecturas : lecturas.slice(0, tope);
  const ocultas = lecturas.length - vistas.length;
  const conI = lecturas.filter((l) => l.modo === 'I').length;
  const sin = lecturas.filter((l) => !l.conValor && l.modo !== 'I').length;
  return (
    <Plegable titulo="Historial: cómo se tomó cada visita" recordar="historial" cuenta={r.data ? fmt(lecturas.length) : undefined} ayuda="Sus visitas: cuándo y cómo se tomó o se cerró cada una (leído, cerrado con I o sin lectura)">
      {() =>
        r.isPending ? (
          <Box sx={apagado(movil)}>Cargando las lecturas…</Box>
        ) : r.error ? (
          <Box sx={apagado(movil)}>{`No se pudieron leer las lecturas: ${(r.error as Error).message}`}</Box>
        ) : !lecturas.length ? (
          <Box sx={apagado(movil)}>{hayServidor() ? 'No hay lecturas guardadas de este medidor.' : `No hay lecturas de este medidor en los últimos ${MESES_EN_LA_PAGINA} meses.`}</Box>
        ) : (
          <>
            <Box sx={apagado(movil)}>
              {`${fmt(lecturas.length)} ${lecturas.length === 1 ? 'visita' : 'visitas'}${conI ? `, ${fmt(conI)} ${conI === 1 ? 'cerrada' : 'cerradas'} con I` : ''}${sin ? `, ${fmt(sin)} sin lectura` : ''}, de la más nueva a la más vieja.`}
              {/* La pagina web lleva solo los ultimos meses (publicar.ts); la PC, todo. */}
              {hayServidor() ? null : <span id="visitas-meses">{` Últimos ${MESES_EN_LA_PAGINA} meses.`}</span>}
            </Box>
            {/* Sin los codigos: van en la seccion Ordenativos, con su detalle (el usuario, 2026-11-25: salian dos veces). */}
            <ListaVisitas lecturas={vistas} conOrdenativos={false} />
            {ocultas > 0 ? (
              <ButtonBase id="visitas-anteriores" className="ficha-visitas-mas toque" onClick={() => setTodas(true)}>
                {`Ver ${ocultas === 1 ? 'la anterior' : `las ${fmt(ocultas)} anteriores`}`}
              </ButtonBase>
            ) : null}
          </>
        )
      }
    </Plegable>
  );
}

/** "23/09/2026 08:11" de una fecha y una hora del reporte. */
const cuando = (fecha: string, hora: string): string => `${diaCorto(fecha)} ${hora.slice(0, 5)}`.trim();

/** Los ordenativos de una lectura: el codigo (tocarlo abre su explicacion), que es y sus datos. */
export function ItemsOrdenativos({ items, alVerCodigo }: { items: OrdItem[]; alVerCodigo?: ((codigo: string) => void) | undefined }) {
  const movil = useMovil();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {items.map((it, i) => (
        <Box key={i} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, ...texto(movil) }}>
          {alVerCodigo ? (
            <ButtonBase title="Ver qué significa en Ordenativos" onClick={() => alVerCodigo(it.ordenativo)} sx={{ borderRadius: '2px', '&:hover span': { borderColor: 'var(--ac)', color: 'var(--ac)' } }}>
              <Codigo valor={it.ordenativo} />
            </ButtonBase>
          ) : (
            <Codigo valor={it.ordenativo} title={`Ordenativo ${it.ordenativo}`} />
          )}
          <Box component="span" sx={{ minWidth: 0 }}>
            {it.descripcion}
            {it.detalle ? (
              <Box component="span" sx={{ color: 'var(--tx2)' }}>
                {it.descripcion ? ' · ' : ''}
                {it.detalle}
              </Box>
            ) : null}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** Las lecturas de un medidor con sus ordenativos (el historial del reporte mensual). */
export function LecturasOrdenativos({ lecturas, alVerCodigo }: { lecturas: OrdLectura[]; alVerCodigo?: ((codigo: string) => void) | undefined }) {
  const movil = useMovil();
  return (
    <Box>
      {lecturas.map((l, i) => (
        <Box key={i} sx={{ display: 'flex', flexDirection: 'column', gap: '6px', py: 1, borderBottom: '1px solid var(--bd)' }}>
          <Box sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 10px', ...texto(movil) }}>
            <Fecha peso={600}>{cuando(l.fecha, l.hora)}</Fecha>
            {l.lector ? <Box component="span" sx={{ color: 'var(--tx2)' }}>{l.lector}</Box> : null}
            {l.actividad && l.actividad.toLowerCase() !== 'lectura' ? (
              <Marca tono="neu" luz={false}>
                {l.actividad}
              </Marca>
            ) : null}
          </Box>
          <ItemsOrdenativos items={l.items} alVerCodigo={alVerCodigo} />
        </Box>
      ))}
    </Box>
  );
}

/** Su historial de ordenativos del reporte mensual (por placa: el numero solo puede ser de dos medidores). */
export function OrdenativosDelMedidor({ medidor, placa, alVerCodigo }: { medidor: string; placa: string; alVerCodigo?: ((codigo: string) => void) | undefined }) {
  const movil = useMovil();
  const r = useQuery({ queryKey: ['ordenativos-medidor', medidor, placa], queryFn: () => pedir('ordenativos', { medidor, placa, filters: [], search: '', sort: [], offset: 0, limit: 1 }) });
  const m = r.data?.items[0];
  // Sin ordenativos, la seccion no va (el usuario, 2026-10-15: menos ruido en cada ficha).
  if (r.isSuccess && !m) return null;
  // Desplegable y cerrado de entrada, con cuantas lecturas tiene en el titulo (el usuario, 2026-11-11: fija y abierta
  // "es tosco"; con un año de diarios la lista es larga).
  return (
    <Plegable titulo="Ordenativos" recordar="ordenativos" cuenta={m ? fmt(m.lecturas.length) : undefined} ayuda="Los ordenativos de cada lectura del medidor: tocá para abrir o cerrar">
      {() =>
        r.isPending ? (
          <Box sx={apagado(movil)}>Cargando ordenativos…</Box>
        ) : r.error || !m ? (
          <Box sx={apagado(movil)}>{`No se pudieron leer los ordenativos: ${(r.error as Error | null)?.message ?? ''}`}</Box>
        ) : (
          <>
            <Box sx={apagado(movil)}>{`${fmt(m.lecturas.length)} ${m.lecturas.length === 1 ? 'lectura' : 'lecturas'} con ordenativos, de la más nueva a la más vieja.`}</Box>
            <LecturasOrdenativos lecturas={m.lecturas} alVerCodigo={alVerCodigo} />
          </>
        )
      }
    </Plegable>
  );
}
