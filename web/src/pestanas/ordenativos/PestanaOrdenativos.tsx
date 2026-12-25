import { Fragment, useDeferredValue, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useQuery } from '@tanstack/react-query';
import type { CodigoOrdenativo, CodigosResponse, CriterioAgregado } from '@visualizador/shared/contrato';
import { conFechas, rangoEnTexto, SIN_FECHAS } from '@visualizador/shared/reglas/fechas';
import type { Rango } from '@visualizador/shared/reglas/fechas';
import { pedir } from '../../api/api';
import { Boton, Campo, Codigo, Etiqueta, Ficha, Mono, Seccion } from '../../componentes/controles';
import { Resaltado } from '../../componentes/Resaltado';
import { SelectorFechas } from '../../componentes/SelectorFechas';
import { avisar } from '../../estado/avisos';
import { useEstado, verEnElMapa } from '../../estado/estado';
import { abrirCapa, cerrarCapa } from '../../lib/capas';
import { fmt, fold } from '../../lib/formato';
import { useMovil } from '../../lib/movil';
import { Icono } from '../../tema/Icono';
import { verCodigoEnMapa } from '../mapa/vistas';
import { cargarCodigos, useCodigoElegido } from './catalogo';
import { FotosCodigo } from './FotosCodigo';
import { AsistenteCodigo } from './AsistenteCodigo';
import { SITUACIONES } from './asistente';

/*
 * Ordenativos (la consulta de codigos, como src/client/consulta.ts): el
 * catalogo. Junta la planilla "anomalias ord" (la descripcion de cada
 * codigo), la minuta de controles de calidad (para que se usa,
 * procedimiento, multa... y sus fotos de ejemplo, FotosCodigo.tsx) y los
 * criterios agregados a mano, cada uno con de donde sale. A la izquierda, la lista con un buscador (por numero o por
 * palabras del texto); a la derecha, lo que dice del codigo elegido, o los
 * criterios generales. De cada codigo se ve cuantas veces aparece en el
 * reporte importado (en todo el reporte o en el periodo elegido arriba de la
 * lista) y "Ver en el mapa" suma al Mapa los medidores que lo tuvieron en ese
 * periodo.
 *
 * En el celular: la lista de todos los codigos con su significado, y al tocar
 * uno su explicacion a pantalla completa ("atras" o la flecha vuelven a la
 * lista).
 */

const CRITERIOS = 'criterios';
/** "¿Que codigo uso?": el asistente (AsistenteCodigo.tsx), primero en la lista. */
const ASISTENTE = 'asistente';
/** El glosario del manual de procedimiento, en la lista (despues de los criterios generales). */
const GLOSARIO = 'glosario';

/** Palabras del buscador, en minusculas y sin acentos. */
const palabras = (filtro: string): string[] => fold(filtro).split(/\s+/).filter(Boolean);
/**
 * Los textos del catalogo ya en minusculas y sin acentos: son siempre los
 * mismos, y pasarlos de nuevo en cada tecla (la minuta entera, por cada
 * codigo) trababa el buscador en el celular (2026-11-04).
 */
const plegados = new Map<string, string>();
const plegado = (texto: string): string => {
  let t = plegados.get(texto);
  if (t === undefined) {
    if (plegados.size > 4000) plegados.clear();
    t = fold(texto);
    plegados.set(texto, t);
  }
  return t;
};
const coincide = (texto: string, ps: string[]): boolean => {
  const t = plegado(texto);
  return ps.every((p) => t.includes(p));
};

/** Titulo y texto de criterios agregados, para buscar en ellos. */
const textoDe = (as: CriterioAgregado[]): string => as.map((a) => `${a.titulo} ${a.texto}`).join(' ');

/*
 * Buscar por situacion (el usuario, 2026-10-10): primero los codigos cuyo
 * nombre coincide, despues los que coinciden por una situacion de "¿Que
 * codigo uso?" ("zanja" -> 23, "una obra en la vereda"), despues los de
 * un criterio agregado y al final los que solo lo tienen en el texto de la
 * minuta. Debajo de cada uno, en un renglon, por que aparece.
 */
type Hallazgo = { c: CodigoOrdenativo; puntos: number; porque: string };

/** La frase del texto que tiene lo buscado (la linea, recortada alrededor de la primera palabra). */
function fraseCon(texto: string, ps: string[]): string {
  const lineas = texto.split('\n');
  const linea = lineas.find((l) => coincide(l, ps)) ?? lineas.find((l) => coincide(l, ps.slice(0, 1))) ?? '';
  const limpia = linea.replace(/^• /, '').replace(/^(Procedimiento|Multas?|Nota)\s*:\s*/i, '');
  if (limpia.length <= 120) return limpia;
  const i = Math.max(0, fold(limpia).indexOf(ps[0] ?? '') - 40);
  return `${i ? '…' : ''}${limpia.slice(i, i + 110).trim()}…`;
}

function buscarCodigos(res: CodigosResponse, ps: string[]): Hallazgo[] {
  if (!ps.length) return res.codigos.map((c) => ({ c, puntos: 0, porque: '' }));
  const out: Hallazgo[] = [];
  for (const c of res.codigos) {
    // "6" o "06" encuentran el 06.
    if (ps.length === 1 && /^\d+$/.test(ps[0]!) && (c.codigo.startsWith(ps[0]!) || String(Number(c.codigo)).startsWith(ps[0]!))) {
      out.push({ c, puntos: 4, porque: '' });
      continue;
    }
    if (coincide(`${c.codigo} ${c.descripcion} ${c.titulo}`, ps)) {
      out.push({ c, puntos: 3, porque: '' });
      continue;
    }
    const situacion = SITUACIONES.find((x) => x.codigo === c.codigo && coincide(`${x.texto} ${x.aclaracion}`, ps));
    if (situacion) {
      out.push({ c, puntos: 2, porque: coincide(situacion.texto, ps) ? situacion.texto : `${situacion.texto}: ${situacion.aclaracion}` });
      continue;
    }
    const agregados = [...c.agregados, ...generalesDe(res, c.codigo)];
    const agregado = agregados.find((a) => coincide(`${a.titulo} ${a.texto}`, ps));
    if (agregado) {
      out.push({ c, puntos: 1.5, porque: coincide(agregado.titulo, ps) ? agregado.titulo : fraseCon(agregado.texto, ps) });
      continue;
    }
    if (coincide(`${c.codigo} ${c.descripcion} ${c.titulo} ${c.texto} ${textoDe(agregados)}`, ps)) out.push({ c, puntos: 1, porque: fraseCon(c.texto, ps) });
  }
  // Lo mas cercano primero; a igual puntaje, en el orden de los codigos (como venian).
  return out.map((h, i) => ({ h, i })).sort((a, b) => b.h.puntos - a.h.puntos || a.i - b.i).map((x) => x.h);
}

/** Los criterios generales agregados que suelen ir con un codigo (por ejemplo, el de ALPHA con el 52). */
const generalesDe = (res: CodigosResponse, codigo: string): CriterioAgregado[] => res.generales.filter((a) => a.relacionados?.includes(codigo));

/**
 * Rotulos que en la minuta empiezan un bloque ("Procedimiento:", "Multa:"...); con el manual de procedimiento, sus
 * partes (Contexto, Validacion, Submotivos, Criterio adicional...).
 */
const ROTULO =
  /^(Procedimiento|Multas?|Nota|Tipo de observación|Descripción funcional|Descripción|Fotos de ejemplo|Ejemplos?|Contexto|Validación|Submotivos|Puede informarse con|Se informa siempre con|Información adicional|Criterio adicional|Ver también|Medidores con dígitos desplazados)\s*:\s*(.*)$/i;

/*
 * El procedimiento y la multa, cada uno en su recuadro de color (el usuario,
 * 2026-10-07: "que esten resaltadas con algun color... amarillo y rojo", "para
 * que sea mas intuitivo y no sea tan monotono"): ambar (--run) y rojo (--mal),
 * los colores de los estados del tema, que se ven en los dos temas. Un bloque
 * empieza en su rotulo y sigue hasta el proximo rotulo (una "Nota:" queda
 * adentro); la multa termina antes, en un subtitulo de la minuta que cambia de
 * tema: en el 20 "Medidores con digitos desplazados", en el 24 "Nuevo
 * Procedimiento para el relevamiento...", en el 60 "MEDIDORES POSPAGO
 * DESVINCULADOS..." (se probo con todos los codigos: solo corta en esos tres).
 */

/*
 * Lo que sigue a la multa desde un subtitulo (el 20 "Medidores con digitos
 * desplazados", el 24 "Nuevo procedimiento para el relevamiento...", el 60
 * "MEDIDORES POSPAGO DESVINCULADOS") va plegado, hasta el final del texto (el
 * usuario, 2026-10-10: "da pereza bajar tanto con el mouse para llegar a las
 * fotos"; en el 24 eran unos 70 renglones). Adentro, los subtitulos van
 * resaltados. Si el buscador encuentra algo adentro, se abre solo.
 */

/** Un tramo del texto: el procedimiento, la multa, una parte plegada o lo demas (sin color). */
type Bloque = { tipo: 'procedimiento' | 'multa' | 'plegada' | null; titulo: string; lineas: string[] };

/** El titulo de una parte plegada: el subtitulo; si es un parrafo largo, su primera oracion (y el resto, adentro). */
function tituloPlegada(l: string): { titulo: string; resto: string } {
  if (l.length <= 90) return { titulo: l, resto: '' };
  const i = l.indexOf('. ');
  return i > 0 && i < 90 ? { titulo: l.slice(0, i), resto: l.slice(i + 2) } : { titulo: l, resto: '' };
}

/** Un subtitulo de la minuta que no es un rotulo: dos palabras en mayusculas al empezar, o una linea corta o con "procedimiento", sin puntuacion. */
function esSubtitulo(l: string): boolean {
  if (/^[•o] /.test(l)) return false;
  const sinPuntuacion = !/[.,;:]/.test(l);
  return /^\p{Lu}{3,} \p{Lu}{3,}/u.test(l) || (sinPuntuacion && /^\p{Lu}/u.test(l) && l.split(/\s+/).length <= 6) || (sinPuntuacion && /\bprocedimiento\b/i.test(l));
}

/** Parte las lineas en el procedimiento, la multa y lo demas, en orden. */
function enBloques(lineas: string[]): Bloque[] {
  const bloques: Bloque[] = [];
  let actual: Bloque = { tipo: null, titulo: '', lineas: [] };
  const empezar = (b: Bloque): void => {
    if (actual.tipo || actual.lineas.length) bloques.push(actual);
    actual = b;
  };
  for (const l of lineas) {
    // Ya en la parte plegada: va todo adentro, hasta el final.
    if (actual.tipo === 'plegada') {
      actual.lineas.push(l);
      continue;
    }
    const m = ROTULO.exec(l);
    const rotulo = m?.[1]?.toLowerCase() ?? '';
    if (m && (rotulo.startsWith('procedimiento') || rotulo.startsWith('multa'))) {
      empezar({ tipo: rotulo.startsWith('multa') ? 'multa' : 'procedimiento', titulo: m[1]!, lineas: m[2] ? [m[2]] : [] });
      continue;
    }
    // Un subtitulo que termina la multa empieza la parte plegada.
    if (!m && actual.tipo === 'multa' && esSubtitulo(l)) {
      const { titulo, resto } = tituloPlegada(l);
      empezar({ tipo: 'plegada', titulo, lineas: resto ? [resto] : [] });
      continue;
    }
    const termina = m ? !rotulo.startsWith('nota') : false;
    if (actual.tipo && termina) empezar({ tipo: null, titulo: '', lineas: [] });
    actual.lineas.push(l);
  }
  empezar({ tipo: null, titulo: '', lineas: [] });
  return bloques;
}

/** El color de cada bloque: ambar el procedimiento, rojo la multa. */
const COLOR_BLOQUE = { procedimiento: 'run', multa: 'mal' } as const;

/** Las lineas del texto, con el procedimiento y la multa en su recuadro de color. */
function Parrafos({ lineas, ps, marcar = false }: { lineas: string[]; ps: string[]; marcar?: boolean }) {
  const movil = useMovil();
  // Con `marcar` (el texto de la minuta del codigo), el primer procedimiento, la primera multa y cada parte
  // plegada llevan data-ir: a donde llevan los atajos de arriba.
  const marcados = new Set<string>();
  const marca = (id: string): { 'data-ir'?: string } => {
    if (!marcar || marcados.has(id)) return {};
    marcados.add(id);
    return { 'data-ir': id };
  };
  let plegadas = 0;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {enBloques(lineas).map((b, i) => {
        if (!b.tipo) return <Lineas key={i} lineas={b.lineas} ps={ps} />;
        if (b.tipo === 'plegada') return <PartePlegada key={i} titulo={b.titulo} lineas={b.lineas} ps={ps} {...marca(`plegada-${plegadas++}`)} />;
        const color = COLOR_BLOQUE[b.tipo];
        return (
          <Box
            key={i}
            {...marca(b.tipo)}
            component="section"
            className={`bloque-${b.tipo}`}
            sx={{ display: 'flex', flexDirection: 'column', gap: '6px', p: movil ? '10px 12px 12px' : '9px 14px 11px', borderLeft: `3px solid var(--${color})`, borderRadius: '0 3px 3px 0', background: `var(--${color}bg)` }}
          >
            <Box component="h4" sx={{ m: 0, font: `700 ${movil ? 13 : 12}px var(--sans)`, letterSpacing: '0.06em', textTransform: 'uppercase', color: `var(--${color})` }}>
              {b.titulo}
            </Box>
            {b.lineas.length ? <Lineas lineas={b.lineas} ps={ps} /> : null}
          </Box>
        );
      })}
    </Box>
  );
}

/**
 * Una parte plegada de la minuta: una fila con el subtitulo y cuantos renglones
 * tiene; tocandola se abre. Cerrada de entrada, salvo que el buscador encuentre
 * algo adentro. Un atajo de arriba la abre (evento "abrir" sobre el elemento).
 */
function PartePlegada({ titulo, lineas, ps, ...resto }: { titulo: string; lineas: string[]; ps: string[]; 'data-ir'?: string }) {
  const movil = useMovil();
  const caja = useRef<HTMLDivElement>(null);
  const [abierta, setAbierta] = useState(() => ps.length > 0 && coincide(lineas.join(' '), ps));
  useEffect(() => {
    const el = caja.current;
    if (!el) return undefined;
    const abrir = (): void => setAbierta(true);
    el.addEventListener('abrir', abrir);
    return () => el.removeEventListener('abrir', abrir);
  }, []);
  return (
    <Box ref={caja} {...resto} className="parte-plegada" sx={{ display: 'flex', flexDirection: 'column' }}>
      <Box component="h4" sx={{ m: 0 }}>
        <ButtonBase
          className="titulo-plegada"
          aria-expanded={abierta}
          onClick={() => setAbierta((a) => !a)}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            width: '100%',
            justifyContent: 'flex-start',
            textAlign: 'left',
            p: movil ? '11px 10px' : '7px 10px',
            border: '1px solid var(--bd)',
            borderRadius: '3px',
            background: abierta ? 'var(--s2)' : 'transparent',
            '&:hover, &:focus-visible': { background: 'var(--s2)', borderColor: 'var(--bd2)' },
          }}
        >
          <Icono nombre={abierta ? 'abajo' : 'derecha'} t={14} style={{ color: 'var(--ac)', flexShrink: 0 }} />
          <Box component="span" sx={{ flex: 1, minWidth: 0, font: `600 ${movil ? 14.5 : 13.5}px/1.35 var(--sans)`, color: 'var(--tx)' }}>
            <Resaltado texto={titulo} buscado={ps} />
          </Box>
          <Box component="span" sx={{ flexShrink: 0, font: `${movil ? 13 : 12.5}px var(--sans)`, color: 'var(--tx2)' }}>
            {abierta ? 'Cerrar' : `${lineas.length} ${lineas.length === 1 ? 'renglón' : 'renglones'}`}
          </Box>
        </ButtonBase>
      </Box>
      {abierta ? (
        <Box sx={{ p: movil ? '10px 4px 4px' : '10px 10px 4px' }}>
          <Lineas lineas={lineas} ps={ps} subtitulos />
        </Box>
      ) : null}
    </Box>
  );
}

/** Las lineas de un tramo: parrafos, items de lista y rotulos resaltados; con `subtitulos`, tambien los subtitulos. */
function Lineas({ lineas, ps, subtitulos = false }: { lineas: string[]; ps: string[]; subtitulos?: boolean }) {
  const movil = useMovil();
  const bloques: ReactNode[] = [];
  let items: string[] = [];
  const cerrarLista = (): void => {
    if (!items.length) return;
    const lista = items;
    bloques.push(
      <Box key={`ul${bloques.length}`} component="ul" sx={{ m: 0, pl: '20px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {lista.map((l, i) => (
          <li key={i}>
            <Resaltado texto={l} buscado={ps} />
          </li>
        ))}
      </Box>,
    );
    items = [];
  };
  for (const linea of lineas) {
    if (linea.startsWith('• ')) {
      items.push(linea.slice(2));
      continue;
    }
    cerrarLista();
    const m = ROTULO.exec(linea);
    const k = bloques.length;
    // En una parte plegada, los subtitulos ("COMERCIAL", "Glosario: Otros"...) van como titulos chicos.
    if (subtitulos && !m && esSubtitulo(linea))
      bloques.push(
        <Box key={k} component="h5" className="subtitulo-minuta" sx={{ m: '8px 0 0', font: `700 ${movil ? 13 : 12}px var(--sans)`, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--tx2)' }}>
          <Resaltado texto={linea} buscado={ps} />
        </Box>,
      );
    else if (m && !m[2])
      bloques.push(
        <Box key={k} component="h4" sx={{ m: '6px 0 0', font: `600 ${movil ? 14.5 : 13.5}px var(--sans)`, color: 'var(--tx)' }}>
          {m[1]}
        </Box>,
      );
    else if (m)
      bloques.push(
        <Box key={k} component="p" sx={{ m: 0 }}>
          <b>{`${m[1]}: `}</b>
          <Resaltado texto={m[2]!} buscado={ps} />
        </Box>,
      );
    else
      bloques.push(
        <Box key={k} component="p" sx={{ m: 0 }}>
          <Resaltado texto={linea} buscado={ps} />
        </Box>,
      );
  }
  cerrarLista();
  return <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px', font: `${movil ? 15 : 14}px/1.5 var(--sans)`, color: 'var(--tx)' }}>{bloques}</Box>;
}

/** Un criterio agregado a mano: titulo, de donde sale (y algo mas, si hace falta) y su texto. */
function BloqueAgregado({ a, ps, extra = '' }: { a: CriterioAgregado; ps: string[]; extra?: string }) {
  const movil = useMovil();
  const nota = { fontSize: movil ? 13 : 12, color: 'var(--ap)' };
  return (
    <Box component="section" sx={{ display: 'flex', flexDirection: 'column', gap: '8px', p: '12px 14px', border: '1px solid var(--bd)', borderLeft: '3px solid var(--ac)', borderRadius: '3px', background: 'var(--s1)' }}>
      {a.titulo ? (
        <Box component="h4" sx={{ m: 0, font: `600 ${movil ? 15 : 14}px var(--sans)`, color: 'var(--tx)' }}>
          <Resaltado texto={a.titulo} buscado={ps} />
        </Box>
      ) : null}
      {a.fuente ? <Box sx={nota}>{a.fuente}</Box> : null}
      {extra ? <Box sx={nota}>{extra}</Box> : null}
      <Parrafos lineas={a.texto.split('\n').filter(Boolean)} ps={ps} />
    </Box>
  );
}

/** Una fila de la tabla de datos del codigo (como lo llama la minuta, si es distinto; cuantas veces se cargo). */
function DatoCodigo({ k, children, primero }: { k: string; children: ReactNode; primero?: boolean }) {
  const movil = useMovil();
  const borde = primero ? {} : { borderTop: '1px solid var(--bd)' };
  return (
    <>
      <Box sx={{ p: '9px 12px', background: 'var(--s2)', ...borde }}>
        <Etiqueta>{k}</Etiqueta>
      </Box>
      <Box sx={{ p: '9px 12px', fontSize: movil ? 14.5 : 13.5, color: 'var(--tx)', minWidth: 0, ...borde }}>{children}</Box>
    </>
  );
}

/** Para comparar dos nombres: sin mayusculas, tildes ni signos ("Lugar en obra." = "LUGAR EN OBRA"). */
const comparable = (t: string): string => fold(t).replace(/[^a-z0-9ñ]+/g, ' ').trim();

function DetalleCodigo({ c, generales, ps, veces, rango, conteo, hayOrdenativos, manual }: { c: CodigoOrdenativo; generales: CriterioAgregado[]; ps: string[]; veces: number; rango: Rango; conteo: boolean; hayOrdenativos: boolean; manual: string }) {
  const movil = useMovil();
  const [buscando, setBuscando] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const nombre = c.descripcion || c.titulo || 'Sin descripción en el catálogo';
  // Un atajo: abre la parte si esta plegada y la lleva arriba de la pantalla.
  const irA = (id: string): void => {
    const el = raiz.current?.querySelector<HTMLElement>(`[data-ir="${id}"]`);
    if (!el) return;
    el.dispatchEvent(new Event('abrir'));
    requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const cuando = conteo ? rangoEnTexto(rango.desde, rango.hasta) : '';
  const lineas = c.texto.split('\n').filter(Boolean);
  // Los medidores que lo tuvieron, en el Mapa (con el periodo elegido).
  const verEnMapa =
    veces && hayOrdenativos ? (
      <Boton
        primario
        icono="mapa"
        disabled={buscando}
        titulo={`Suma al Mapa los medidores que tuvieron este código${cuando ? ` (${cuando})` : ''}`}
        onClick={() => {
          setBuscando(true);
          verCodigoEnMapa(c.codigo, nombre, rango).then(
            () => verEnElMapa({ vista: 'todo', modo: 'mapa' }),
            (err: unknown) => avisar(`No se pudieron buscar: ${(err as Error).message}`, true),
          ).finally(() => setBuscando(false));
        }}
        sx={movil ? { width: '100%' } : {}}
      >
        {buscando ? 'Buscando los medidores…' : 'Ver en el mapa los medidores con este código'}
      </Boton>
    ) : null;
  const datos: Array<[string, ReactNode]> = [];
  if (c.noVigente) datos.push(['Ya no vigente', c.noVigente]);
  // El titulo ya es el nombre de la planilla (o, sin planilla, el de la minuta): el de la minuta va aparte solo si
  // dice otra cosa (el usuario, 2026-10-07: sin el mismo nombre tres veces).
  if (c.descripcion && c.titulo && comparable(c.titulo) !== comparable(c.descripcion)) datos.push(['En la minuta', <Resaltado texto={c.titulo} buscado={ps} />]);
  if (veces)
    datos.push([
      'Veces en el reporte',
      <>
        <Mono peso={600}>{fmt(veces)}</Mono>{' '}
        <Box component="span" sx={{ color: 'var(--ap)' }}>
          {cuando ? `(${cuando})` : 'en todo el reporte importado'}
        </Box>
      </>,
    ]);
  else if (conteo) datos.push(['Veces en el reporte', <Box component="span" sx={{ color: 'var(--ap)' }}>{`No aparece en el reporte ${cuando}.`}</Box>]);
  // Los atajos de arriba: a donde lleva cada uno (los data-ir de abajo).
  const bloques = enBloques(lineas);
  const atajos: Array<{ id: string; nombre: string; cuenta?: number; ayuda: string }> = [];
  if (bloques.some((b) => b.tipo === 'procedimiento')) atajos.push({ id: 'procedimiento', nombre: 'Procedimiento', ayuda: 'Ir al procedimiento' });
  if (bloques.some((b) => b.tipo === 'multa')) atajos.push({ id: 'multa', nombre: 'Multa', ayuda: 'Ir a la multa' });
  bloques
    .filter((b) => b.tipo === 'plegada')
    .forEach((b, k) => atajos.push({ id: `plegada-${k}`, nombre: b.titulo.length > 28 ? `${b.titulo.slice(0, 26).trimEnd()}…` : b.titulo, ayuda: `Abrir "${b.titulo}"` }));
  if (c.agregados.length || generales.length) atajos.push({ id: 'agregados', nombre: 'Criterios agregados', ayuda: 'Ir a los criterios agregados' });
  if (c.fotos) atajos.push({ id: 'fotos', nombre: 'Fotos', cuenta: c.fotos, ayuda: 'Ir a las fotos de ejemplo' });
  return (
    <Box ref={raiz} sx={{ display: 'flex', flexDirection: 'column', gap: movil ? '14px' : '18px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: movil ? 'wrap' : 'nowrap', gap: movil ? '10px 12px' : '14px' }}>
        <Codigo valor={c.codigo} grande />
        <Box component="h3" sx={{ m: 0, flex: 1, minWidth: 0, font: `600 ${movil ? 19 : 20}px/1.25 var(--sans)`, color: 'var(--tx)' }}>
          <Resaltado texto={nombre} buscado={ps} />
        </Box>
        {movil ? null : verEnMapa}
      </Box>
      {movil ? verEnMapa : null}
      {/* Los atajos (el usuario, 2026-10-10: "da pereza bajar tanto con el mouse para llegar a las fotos"). */}
      {atajos.length >= 2 ? (
        <Box id="atajos-codigo" role="navigation" aria-label="Ir a una parte del código" sx={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: movil ? 'nowrap' : 'wrap', overflowX: movil ? 'auto' : 'visible', scrollbarWidth: 'none', maxWidth: 760 }}>
          <Etiqueta sx={{ color: 'var(--ap)', flexShrink: 0, mr: '2px' }}>Ir a</Etiqueta>
          {atajos.map((a) => (
            <Ficha key={a.id} titulo={a.ayuda} cuenta={a.cuenta ?? null} onClick={() => irA(a.id)}>
              {a.nombre}
            </Ficha>
          ))}
        </Box>
      ) : null}
      {datos.length ? (
        <Box sx={{ display: 'grid', gridTemplateColumns: movil ? '128px minmax(0, 1fr)' : '200px minmax(0, 1fr)', maxWidth: 760, border: '1px solid var(--bd)', borderRadius: '3px', background: 'var(--s1)', overflow: 'hidden' }}>
          {datos.map(([k, v], i) => (
            <DatoCodigo key={k} k={k} primero={i === 0}>
              {v}
            </DatoCodigo>
          ))}
        </Box>
      ) : null}
      {!c.fuente ? <Box sx={{ color: 'var(--ap)', fontSize: 13 }}>Aparece en el reporte pero no en la planilla ni en la minuta.</Box> : null}
      <Box component="section" sx={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: 760 }}>
        <Seccion titulo={c.deManual ? manual || 'Manual de procedimiento' : 'Minuta de controles de calidad'} />
        {lineas.length ? (
          <Parrafos lineas={lineas} ps={ps} marcar />
        ) : (
          <Box component="p" sx={{ m: 0, color: 'var(--ap)' }}>
            {c.titulo ? 'La minuta lo nombra, sin más detalle.' : 'Ni el manual ni la minuta tienen un apartado para este código.'}
          </Box>
        )}
      </Box>
      {/* Lo agregado a mano va aparte, con de donde sale: no es de la planilla ni de la minuta. Antes de las fotos (el
          usuario, 2026-10-15): son reglas que completan la minuta y las fotos se miran con ese criterio. */}
      {c.agregados.map((a, i) => (
        <Box key={`a${i}`} {...(i === 0 ? { 'data-ir': 'agregados' } : {})} sx={{ maxWidth: 760 }}>
          <BloqueAgregado a={a} ps={ps} />
        </Box>
      ))}
      {/* Y los criterios generales que suelen ir con este codigo (estan tambien en Criterios generales). */}
      {generales.map((a, i) => (
        <Box key={`g${i}`} {...(i === 0 && !c.agregados.length ? { 'data-ir': 'agregados' } : {})} sx={{ maxWidth: 760 }}>
          <BloqueAgregado a={a} ps={ps} extra="Criterio general, para todos los medidores (está en Criterios generales); suele ir con este código." />
        </Box>
      ))}
      {/* Sus fotos de ejemplo de la minuta y de las auditorias (se piden al abrir el codigo). */}
      {c.fotos ? <FotosCodigo key={c.codigo} codigo={c.codigo} cantidad={c.fotos} /> : null}
    </Box>
  );
}

/** El glosario del manual de procedimiento: cada termino con su definicion (lo buscado, resaltado). */
function DetalleGlosario({ res, ps }: { res: CodigosResponse; ps: string[] }) {
  const movil = useMovil();
  const terminos = (res.glosario ?? []).filter((g) => !ps.length || coincide(`${g.termino} ${g.definicion}`, ps));
  return (
    <Box id="glosario" sx={{ display: 'flex', flexDirection: 'column', gap: movil ? '14px' : '18px', maxWidth: 760 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
        <Codigo valor="Aa" grande />
        <Box component="h3" sx={{ m: 0, font: `600 ${movil ? 19 : 20}px/1.25 var(--sans)`, color: 'var(--tx)' }}>
          Glosario
        </Box>
      </Box>
      <Box sx={{ fontSize: 12.5, color: 'var(--ap)' }}>{`Siglas y términos del ${res.manual ?? 'manual de procedimiento'}, en orden alfabético.`}</Box>
      <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: movil ? 'minmax(0, 1fr)' : '190px minmax(0, 1fr)', border: '1px solid var(--bd)', borderRadius: '3px', background: 'var(--s1)', overflow: 'hidden' }}>
        {terminos.map((g, i) => (
          <Fragment key={g.termino}>
            <Box component="dt" sx={{ p: movil ? '10px 12px 2px' : '9px 12px', font: `600 ${movil ? 14.5 : 13.5}px/1.4 var(--sans)`, color: 'var(--tx)', background: movil ? 'transparent' : 'var(--s2)', borderTop: i ? '1px solid var(--bd)' : 0 }}>
              <Resaltado texto={g.termino} buscado={ps} />
            </Box>
            <Box component="dd" sx={{ m: 0, p: movil ? '0 12px 10px' : '9px 12px', font: `${movil ? 14.5 : 13.5}px/1.5 var(--sans)`, color: 'var(--tx)', borderTop: i && !movil ? '1px solid var(--bd)' : 0 }}>
              <Resaltado texto={g.definicion} buscado={ps} />
            </Box>
          </Fragment>
        ))}
      </Box>
    </Box>
  );
}

function DetalleCriterios({ res, ps }: { res: CodigosResponse; ps: string[] }) {
  const movil = useMovil();
  const lineas = res.criterios.split('\n').filter(Boolean);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: movil ? '14px' : '18px', maxWidth: 760 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
        <Codigo valor="§" grande />
        {/* La primera linea de la minuta es su titulo. */}
        <Box component="h3" sx={{ m: 0, font: `600 ${movil ? 19 : 20}px/1.25 var(--sans)`, color: 'var(--tx)' }}>
          {lineas[0] ?? 'Criterios generales'}
        </Box>
      </Box>
      {lineas.length ? (
        <>
          <Box sx={{ fontSize: 12.5, color: 'var(--ap)' }}>Criterios generales de la minuta de controles de calidad.</Box>
          <Parrafos lineas={lineas.slice(1)} ps={ps} />
        </>
      ) : null}
      {/* Los generales agregados a mano, aparte y con de donde salen. */}
      {res.generales.map((a, i) => (
        <BloqueAgregado key={i} a={a} ps={ps} extra={a.relacionados?.length ? `Suele ir con el ${a.relacionados.join(', ')}.` : ''} />
      ))}
    </Box>
  );
}

export function PestanaOrdenativos() {
  const movil = useMovil();
  const meta = useEstado((e) => e.meta);
  const tab = useEstado((e) => e.tab);
  const r = useQuery({ queryKey: ['codigos'], queryFn: cargarCodigos });
  const [filtro, setFiltro] = useState('');
  const [elegido, setElegido] = useState('');
  /** El periodo de las cuentas (y de "Ver en el mapa"); sin fechas, todo el reporte. */
  const [rango, setRango] = useState<Rango>(SIN_FECHAS);
  const [periodoAbierto, setPeriodoAbierto] = useState(false);
  /** Celular: la explicacion de un codigo esta abierta encima de la lista. */
  const [abierto, setAbierto] = useState(false);
  const principal = useRef<HTMLElement>(null);
  const elegidoDeAfuera = useCodigoElegido();

  // Veces de cada codigo en el periodo (sin fechas: las del catalogo, de todo el reporte).
  const conFecha = conFechas(rango) && !!meta.ordenativos;
  const cuenta = useQuery({
    queryKey: ['conteo-ordenativos', rango.desde, rango.hasta],
    queryFn: () => pedir('conteo-ordenativos', { desde: rango.desde, hasta: rango.hasta }),
    enabled: conFecha,
  });
  useEffect(() => {
    if (cuenta.error) avisar(`No se pudieron contar los ordenativos: ${(cuenta.error as Error).message}`, true);
  }, [cuenta.error]);
  const conteo = conFecha && cuenta.data ? new Map(Object.entries(cuenta.data.veces)) : null;
  const vecesDe = (c: CodigoOrdenativo): number => (conteo ? (conteo.get(c.codigo) ?? 0) : c.veces);

  // Cerrar la explicacion desde "atras" (celular): solo se oculta (el historial ya se movio).
  const ocultar = useRef(() => setAbierto(false)).current;
  const abrirExplicacion = (): void => {
    if (!movil || abierto) return;
    setAbierto(true);
    abrirCapa(ocultar);
  };
  const volverALaLista = (): void => {
    if (!abierto) return;
    setAbierto(false);
    if (guardada.current) guardada.current = false;
    else cerrarCapa(ocultar);
  };
  // Al pasar a otra pestana, la explicacion se guarda (sin su paso del "atras", que ahi cerraria algo que no se ve)
  // y al volver aparece como estaba, como la ficha.
  const guardada = useRef(false);
  useEffect(() => {
    if (!abierto) return;
    if (tab !== 'consulta' && !guardada.current) {
      guardada.current = true;
      cerrarCapa(ocultar);
    } else if (tab === 'consulta' && guardada.current) {
      guardada.current = false;
      abrirCapa(ocultar);
    }
  }, [tab]);

  // Un codigo elegido desde otro lado (tocado en una ficha): queda elegido y, en el celular, se abre.
  useEffect(() => {
    if (!elegidoDeAfuera.n) return;
    setElegido(elegidoDeAfuera.codigo);
    setFiltro('');
    if (elegidoDeAfuera.abrirAlMostrar && movil) abrirExplicacion();
    useCodigoElegido.setState({ abrirAlMostrar: false });
  }, [elegidoDeAfuera.n]);

  // Cada codigo nuevo se lee desde arriba; buscando, se va a lo encontrado (los criterios generales son largos). En
  // el celular, solo con la explicacion abierta: con la lista a la vista, ir a lo encontrado en cada tecla hacia
  // medir de nuevo la pagina y trababa el buscador (2026-11-04); al abrirla, se va ahi.
  // La lista sigue a lo escrito en diferido: la letra aparece enseguida y la lista se arma sin frenar el teclado (en
  // el celular, cada tecla rearmaba los ~150 codigos con sus resaltados; 2026-11-04).
  const filtroLista = useDeferredValue(filtro);
  const ps = palabras(filtroLista);
  useEffect(() => {
    const main = principal.current;
    if (!main || (movil && !abierto)) return;
    main.scrollTop = 0;
    if (ps.length) main.querySelector('mark')?.scrollIntoView({ block: 'center' });
  }, [elegido, filtroLista, abierto]);

  if (r.isPending) return <Box sx={{ p: 3, color: 'var(--ap)' }}>Cargando el catálogo…</Box>;
  if (r.error) return <Box sx={{ p: 3, color: 'var(--ap)' }}>{`No se pudo leer el catálogo: ${(r.error as Error).message}`}</Box>;
  const res = r.data;

  // Los que ya no se usan (campañas terminadas, el 900 y el 999) no van en la lista (el usuario, 2026-10-14).
  const hallados = buscarCodigos({ ...res, codigos: res.codigos.filter((c) => !c.noVigente) }, ps);
  const lista = hallados.map((h) => h.c);
  const porque = new Map(hallados.map((h) => [h.c.codigo, h.porque]));
  const conCriterios = (!!res.criterios || res.generales.length > 0) && (!ps.length || coincide(`${res.criterios} ${textoDe(res.generales)}`, ps));
  // El glosario del manual (si se cargo): buscando, si algun termino coincide.
  const conGlosario = !!res.glosario?.length && (!ps.length || res.glosario.some((g) => coincide(`${g.termino} ${g.definicion}`, ps)));
  // "¿Que codigo uso?", arriba de todo (sin busqueda): es lo primero que se ve.
  const conAsistente = !ps.length;
  const ids = [...(conAsistente ? [ASISTENTE] : []), ...(conCriterios ? [CRITERIOS] : []), ...(conGlosario ? [GLOSARIO] : []), ...lista.map((c) => c.codigo)];
  // Uno que ya no se usa, tocado en una ficha (un ordenativo viejo), se muestra igual, diciendo por que no esta en la lista.
  const fueraDeLista = res.codigos.some((c) => c.codigo === elegido && c.noVigente);
  const actual = ids.includes(elegido) || fueraDeLista ? elegido : (ids[0] ?? '');
  const codigo = actual && actual !== CRITERIOS && actual !== ASISTENTE && actual !== GLOSARIO ? (res.codigos.find((c) => c.codigo === actual) ?? null) : null;

  const item = (id: string, nombre: ReactNode, veces: number, motivo = '') => {
    const on = id === actual && (!movil || abierto);
    return (
      <ButtonBase
        key={id}
        role="option"
        aria-selected={id === actual}
        onClick={() => {
          setElegido(id);
          // En el celular, tocar un codigo abre su explicacion.
          abrirExplicacion();
        }}
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          gap: movil ? '12px' : '10px',
          minHeight: movil ? 48 : 32,
          px: movil ? '14px' : '12px',
          textAlign: 'left',
          borderRadius: movil ? 0 : '2px',
          borderBottom: movil ? '1px solid var(--bd)' : 0,
          background: on && !movil ? 'var(--acbg)' : 'transparent',
          boxShadow: on && !movil ? 'inset 3px 0 0 var(--ac)' : 'none',
          color: 'var(--tx)',
          '&:hover': { background: on && !movil ? 'var(--acbg)' : 'var(--hov)' },
        }}
      >
        <Box component="span" sx={{ display: 'inline-flex', minWidth: movil ? 40 : 34, justifyContent: 'center' }}>
          <Codigo valor={id === CRITERIOS ? '§' : id === ASISTENTE ? '?' : id === GLOSARIO ? 'Aa' : id} />
        </Box>
        <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px', py: motivo ? '5px' : 0 }}>
          <Box component="span" sx={{ fontSize: movil ? 15 : 13, fontWeight: on && !movil ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: movil ? 'normal' : 'nowrap' }}>
            {nombre}
          </Box>
          {/* Buscando por una situacion o una palabra de la minuta: en un renglon, por que aparece este codigo. */}
          {motivo ? (
            <Box component="span" className="porque-codigo" sx={{ font: `${movil ? 13 : 11.5}px/1.35 var(--sans)`, color: 'var(--tx2)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'normal' }}>
              <Resaltado texto={motivo} buscado={ps} />
            </Box>
          ) : null}
        </Box>
        {veces ? (
          <Mono apagado fs={movil ? '13px' : '11.5px'}>
            <span title={conteo ? `Veces en el reporte, ${rangoEnTexto(rango.desde, rango.hasta)}` : 'Veces en el reporte importado'}>{fmt(veces)}</span>
          </Mono>
        ) : null}
        {movil ? <Icono nombre="derecha" t={16} style={{ color: 'var(--ap)' }} /> : null}
      </ButtonBase>
    );
  };

  const periodo = meta.ordenativos ? (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <ButtonBase aria-expanded={periodoAbierto} onClick={() => setPeriodoAbierto(!periodoAbierto)} sx={{ alignSelf: 'flex-start', gap: '6px', fontSize: movil ? 14 : 12.5, color: 'var(--tx2)' }}>
        <Icono nombre={periodoAbierto ? 'abajo' : 'derecha'} t={14} style={{ color: 'var(--ac)' }} />
        Período:{' '}
        <Box component="strong" sx={{ color: 'var(--tx)', fontWeight: 600 }}>
          {conFechas(rango) ? rangoEnTexto(rango.desde, rango.hasta) : 'todo el reporte'}
        </Box>
      </ButtonBase>
      {periodoAbierto ? <SelectorFechas rango={rango} onCambiar={setRango} apilado={movil} /> : null}
    </Box>
  ) : null;

  const listaCodigos = (
    <Box
      component="aside"
      sx={
        movil
          ? { display: abierto ? 'none' : 'flex', flexDirection: 'column', flex: 1, minHeight: 0, background: 'var(--s1)' }
          : { width: 360, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: '10px', p: '14px 10px 0 14px', background: 'var(--s1)', borderRight: '1px solid var(--bd)', minHeight: 0 }
      }
    >
      <Box sx={movil ? { display: 'flex', flexDirection: 'column', gap: '8px', p: '10px 12px', borderBottom: '1px solid var(--bd)', flexShrink: 0 } : { display: 'contents' }}>
        <Campo
          id="cons-buscar"
          type="search"
          icono="buscar"
          placeholder={movil ? 'Buscar código o palabra (24, visor…)' : 'Buscar código o palabra (24, visor, obra...)'}
          autoComplete="off"
          spellCheck={false}
          value={filtro}
          onChange={(ev) => setFiltro(ev.currentTarget.value)}
          aria-label="Buscar código o palabra"
          ancho="100%"
        />
        {periodo}
      </Box>
      <Box role="listbox" aria-label="Códigos" sx={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: movil ? 0 : '1px', pb: 2, pr: movil ? 0 : '4px' }}>
        {conAsistente ? item(ASISTENTE, <b style={{ fontWeight: 600 }}>¿Qué código uso? Respondé unas preguntas</b>, 0) : null}
        {conCriterios ? item(CRITERIOS, 'Criterios generales', 0) : null}
        {conGlosario ? item(GLOSARIO, 'Glosario: siglas y términos', 0) : null}
        {lista.map((c) => item(c.codigo, <Resaltado texto={c.descripcion || c.titulo || 'Sin descripción'} buscado={ps} />, vecesDe(c), porque.get(c.codigo) ?? ''))}
        {!ids.length ? <Box sx={{ p: '12px', fontSize: 12.5, color: 'var(--ap)' }}>Ningún código coincide.</Box> : null}
      </Box>
    </Box>
  );

  const explicacion = (
    <Box
      component="article"
      ref={principal}
      sx={
        movil
          ? { display: abierto ? 'flex' : 'none', flexDirection: 'column', gap: '14px', flex: 1, minHeight: 0, overflowY: 'auto', p: '12px 16px 28px', background: 'var(--bg)' }
          : { flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', p: '22px 28px 32px', background: 'var(--bg)' }
      }
    >
      {/* Celular: la flecha para volver a la lista, arriba de la explicacion. */}
      {movil ? (
        <ButtonBase onClick={volverALaLista} sx={{ alignSelf: 'flex-start', gap: '4px', color: 'var(--ac)', font: '500 14px var(--sans)', py: '4px' }}>
          <Icono nombre="izquierda" t={16} />
          Todos los ordenativos
        </ButtonBase>
      ) : null}
      {actual === ASISTENTE ? (
        <AsistenteCodigo
          res={res}
          onVer={(c) => {
            setFiltro('');
            setElegido(c);
          }}
        />
      ) : actual === CRITERIOS ? (
        <DetalleCriterios res={res} ps={ps} />
      ) : actual === GLOSARIO ? (
        <DetalleGlosario res={res} ps={ps} />
      ) : codigo ? (
        <DetalleCodigo c={codigo} generales={generalesDe(res, codigo.codigo)} ps={ps} veces={vecesDe(codigo)} rango={rango} conteo={!!conteo} hayOrdenativos={!!meta.ordenativos} manual={res.manual ?? ''} />
      ) : null}
    </Box>
  );

  return (
    <Box id="cons" sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: movil ? 'column' : 'row' }}>
      {listaCodigos}
      {explicacion}
    </Box>
  );
}
