import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import { diaCorto } from '@visualizador/shared/reglas/fechas';
import { Boton, Mono } from '../../componentes/controles';
import { sinUbicacion } from '../../lib/coordenadas';
import { fmt } from '../../lib/formato';
import { contornosDe } from '../../lib/misRutas';
import type { RutaAsignada } from '../../lib/misRutas';
import { useMovil } from '../../lib/movil';
import { encuadre, metrosPorPixel, proyectar, rectangulo, TILE, TIPOS, ubicarRotulos } from '../../mapa/proyeccion';
import { COLORES_MAPA } from '../../tema/tokens';

/*
 * El mapa de Mis rutas (el usuario, 2026-12-25: que los lectores, que no
 * tienen el Mapa, vean sus rutas pendientes y asignadas): las de un dia y nada
 * mas. No usa el motor ni los datos publicados: el contorno de cada ruta viene
 * en su asignacion. Muestra todas juntas y, al tocar una (aca o en la lista),
 * se acerca. "Donde estoy" suma el punto azul con la ubicacion del celular, que
 * no se manda ni se guarda.
 */

export const cuantos = (n: number, uno: string, varios: string): string => `${fmt(n)} ${n === 1 ? uno : varios}`;
export const medidoresDe = (r: RutaAsignada): string => `${cuantos(r.t1, 'medidor', 'medidores')} T1${r.t2 > 0 ? ` · ${fmt(r.t2)} T2` : ''}`;

export function ComoLlegar({ r }: { r: RutaAsignada }) {
  return (
    <Boton icono="llegar" href={`https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`} target="_blank" aria-label={`Cómo llegar a la ruta ${r.ruta}`} sx={{ minHeight: 44, flexShrink: 0 }}>
      Cómo llegar
    </Boton>
  );
}

export const claveDe = (r: RutaAsignada): string => `${r.tipo}|${r.ciclo}|${r.ruta}`;
/** "Lectura del día", o "Pendiente del 22/12": el dia que habia que leerla, si se sabe. */
export const tipoDe = (r: RutaAsignada): string => (r.tipo === 'lectura' ? 'Lectura del día' : `Pendiente${r.desde ? ` del ${diaCorto(r.desde).slice(0, 5)}` : ''}`);

const MARCAS: Record<string, string> = { INT: 'Medidores internos', ZP: 'Zona peligrosa', R: 'Rural', 'C.E': 'Villa Garza', C: 'Marca C' };
const esPeligrosa = (r: RutaAsignada): boolean => r.marca === 'ZP';
/** El signo de alerta en texto (el selector del final evita que salga como emoji, sin el color). */
const ALERTA = '\u26a0\ufe0e';

export function Marca({ r }: { r: RutaAsignada }) {
  if (!r.marca) return null;
  return (
    <Box component="span" sx={{ fontWeight: 600, color: esPeligrosa(r) ? 'var(--mal)' : 'var(--tx2)' }}>
      {esPeligrosa(r) ? `${ALERTA} ` : ''}
      {MARCAS[r.marca] ?? r.marca}
    </Box>
  );
}

const COLOR = { recupero: COLORES_MAPA.naranja, lectura: COLORES_MAPA.acento };

interface Ubicacion {
  lat: number;
  lng: number;
  precision: number;
}

/** Donde esta el celular, mientras este prendido (pide permiso la primera vez); si no se puede, se apaga y dice por que. */
function useUbicacion() {
  const [prendida, setPrendida] = useState(false);
  const [yo, setYo] = useState<Ubicacion | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!prendida) return;
    let hay = false;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        hay = true;
        setYo({ lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy });
      },
      (err) => {
        // Con el punto puesto, perder la senal un rato no lo apaga.
        if (hay && err.code !== err.PERMISSION_DENIED) return;
        setError(sinUbicacion(err));
        setYo(null);
        setPrendida(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [prendida]);
  const alternar = (): void => {
    setError('');
    setYo(null);
    setPrendida(!prendida);
  };
  return { prendida, yo, error, alternar };
}

export function MapaRutas({ rutas, elegida, alElegir }: { rutas: RutaAsignada[]; elegida: string; alElegir: (clave: string) => void }) {
  const movil = useMovil();
  const { prendida, yo, error, alternar } = useUbicacion();
  const [ancho, alto] = movil ? [360, 300] : [640, 400];
  const zonas = rutas.map((r) => {
    const anillos = contornosDe(r).map((a) => a.flatMap((lat, i) => (i % 2 ? [] : proyectar(lat, a[i + 1]!, 0))));
    const puntos = anillos.length ? anillos.flat() : [proyectar(r.lat, r.lng, 0)];
    const c = rectangulo(puntos);
    return { r, clave: claveDe(r), anillos, puntos, c, area: (c.x1 - c.x0) * (c.y1 - c.y0) };
  });
  // Las grandes primero: las chicas quedan arriba y se pueden tocar.
  zonas.sort((a, b) => b.area - a.area);
  const sola = zonas.find((z) => z.clave === elegida);
  // Con "Donde estoy", el punto azul siempre queda a la vista.
  const aca = yo && proyectar(yo.lat, yo.lng, 0);
  const { cx, cy, escala } = encuadre([...(sola ? sola.puntos : zonas.flatMap((z) => z.puntos)), ...(aca ? [aca] : [])], ancho, alto);
  const enX = (x: number): number => ancho / 2 + (x - cx) * escala;
  const enY = (y: number): number => alto / 2 + (y - cy) * escala;

  // El numero de cada ruta, siempre a la vista (el usuario, 2026-12-25), arriba de todas las formas. Un punto mide 16.
  const rotulos = ubicarRotulos(
    zonas.map(({ r, c }) => {
      const [x, y] = [enX((c.x0 + c.x1) / 2), enY((c.y0 + c.y1) / 2)];
      const w = esPeligrosa(r) ? 63 : 46;
      return Math.max(c.x1 - c.x0, c.y1 - c.y0) * escala < 16 ? { x0: x - 8, y0: y - 8, x1: x + 8, y1: y + 8, w } : { x0: enX(c.x0), y0: enY(c.y0), x1: enX(c.x1), y1: enY(c.y1), w };
    }),
    ancho,
    alto,
    16,
  );

  // El fondo: los mosaicos del zoom entero mas parecido, agrandados o achicados lo que falte.
  const { base, creditos } = TIPOS.mapa;
  const z = Math.max(0, Math.round(Math.log2(escala)));
  const lado = TILE / 2 ** z;
  const mosaicos = [];
  for (let ty = Math.floor((cy - alto / 2 / escala) / lado); ty * lado < cy + alto / 2 / escala; ty++) {
    for (let tx = Math.floor((cx - ancho / 2 / escala) / lado); tx * lado < cx + ancho / 2 / escala; tx++) {
      // Medio pixel de mas: sin eso se ven las uniones.
      mosaicos.push(<image key={`${z}/${tx}/${ty}`} href={base.url(z, tx, ty)} x={enX(tx * lado)} y={enY(ty * lado)} width={lado * escala + 0.5} height={lado * escala + 0.5} onError={(ev) => (ev.currentTarget.style.visibility = 'hidden')} />);
    }
  }

  return (
    <Box component="section" id="rutas-mapa" aria-label="Mapa de tus rutas" sx={{ border: '1px solid var(--bd)', borderRadius: '3px', background: 'var(--s1)', overflow: 'hidden' }}>
      <Box component="svg" viewBox={`0 0 ${ancho} ${alto}`} sx={{ display: 'block', width: '100%', background: '#e5e3df', '& [role=button]': { cursor: 'pointer', outline: 'none' }, '& [role=button]:focus-visible .forma': { stroke: '#000', strokeWidth: 4 } }}>
        <g aria-hidden="true">{mosaicos}</g>
        {zonas.map((zona) => {
          const { r, clave, anillos, c } = zona;
          const [w, h] = [(c.x1 - c.x0) * escala, (c.y1 - c.y0) * escala];
          const [x, y] = [enX((c.x0 + c.x1) / 2), enY((c.y0 + c.y1) / 2)];
          const color = COLOR[r.tipo];
          const peligrosa = esPeligrosa(r);
          const elegir = (): void => alElegir(clave);
          return (
            <g key={clave} role="button" tabIndex={0} aria-label={`Ruta ${r.ruta}, ${tipoDe(r)}${peligrosa ? ', zona peligrosa' : ''}: acercar`} aria-pressed={zona === sola} onClick={elegir} onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && (ev.preventDefault(), elegir())}>
              {Math.max(w, h) < 16 ? (
                // De lejos (o sin contorno) no se veria: un punto, con lugar para el dedo.
                <>
                  <circle cx={x} cy={y} r={16} fill="transparent" />
                  <circle className="forma" cx={x} cy={y} r={7} fill={color} stroke={peligrosa ? COLORES_MAPA.mal : '#fff'} strokeWidth={peligrosa ? 3 : 2} />
                </>
              ) : (
                <path className="forma" d={anillos.map((a) => `M${a.map((p) => `${enX(p.x).toFixed(1)} ${enY(p.y).toFixed(1)}`).join('L')}Z`).join('')} fill={color} fillOpacity={zona === sola ? 0.18 : 0.35} stroke={peligrosa ? COLORES_MAPA.mal : color} strokeWidth={peligrosa ? 3.5 : 2} />
              )}
            </g>
          );
        })}
        <g aria-hidden="true" textAnchor="middle" dominantBaseline="central" fill="#111" stroke="#fff" strokeWidth={3} paintOrder="stroke" style={{ font: '600 12px var(--sans)', cursor: 'pointer' }}>
          {zonas.map(({ r, clave }, i) => {
            const p = rotulos[i];
            return p ? (
              <text key={clave} x={p.x} y={p.y} onClick={() => alElegir(clave)} {...(esPeligrosa(r) ? { fill: COLORES_MAPA.mal } : {})}>
                {esPeligrosa(r) ? `${ALERTA} ${r.ruta}` : r.ruta}
              </text>
            ) : null;
          })}
        </g>
        {yo && aca ? (
          <g className="yo" pointerEvents="none">
            {/* El margen de la ubicacion, como en el Mapa. */}
            <circle cx={enX(aca.x)} cy={enY(aca.y)} r={Math.min(yo.precision / metrosPorPixel(yo.lat, Math.log2(escala)), ancho)} fill="rgba(26, 115, 232, .14)" stroke="rgba(26, 115, 232, .45)" />
            <circle cx={enX(aca.x)} cy={enY(aca.y)} r={8} fill="#1a73e8" stroke="#fff" strokeWidth={3} />
          </g>
        ) : null}
      </Box>
      <Box sx={{ p: '10px 16px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', fontSize: 13.5, color: 'var(--tx2)' }}>
        {sola ? (
          <>
            <Box role="status" sx={{ flex: '1 1 150px' }}>
              <Mono peso={600} fs="17px">
                {sola.r.ruta}
              </Mono>
              <Box>
                {tipoDe(sola.r)} · {medidoresDe(sola.r)}
              </Box>
              <Marca r={sola.r} />
            </Box>
            <ComoLlegar r={sola.r} />
            <Boton icono="encuadrar" onClick={() => alElegir('')} sx={{ minHeight: 44 }}>
              Ver todas
            </Boton>
          </>
        ) : (
          <>
            {(['recupero', 'lectura'] as const)
              .filter((t) => rutas.some((r) => r.tipo === t))
              .map((t) => (
                <Box key={t} component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Box component="span" aria-hidden="true" sx={{ width: 12, height: 12, borderRadius: '2px', background: COLOR[t] }} />
                  {t === 'recupero' ? 'Pendiente' : 'Lectura del día'}
                </Box>
              ))}
            {rutas.some(esPeligrosa) ? (
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Box component="span" aria-hidden="true" sx={{ width: 12, height: 12, boxSizing: 'border-box', borderRadius: '2px', border: `3px solid ${COLORES_MAPA.mal}` }} />
                {ALERTA} Zona peligrosa
              </Box>
            ) : null}
            <Box component="span" sx={{ flex: '1 1 150px' }}>Tocá una ruta para acercarte.</Box>
          </>
        )}
        {'geolocation' in navigator && window.isSecureContext ? (
          <Boton icono="ubicar" aria-pressed={prendida} primario={prendida} onClick={alternar} sx={{ minHeight: 44 }}>
            {prendida && !yo ? 'Buscando…' : 'Dónde estoy'}
          </Boton>
        ) : null}
        {error ? (
          <Box role="alert" sx={{ flex: '1 1 100%', color: 'var(--run)' }}>
            {error}
          </Box>
        ) : null}
      </Box>
      <Box sx={{ px: 2, pb: 1, fontSize: 11, color: 'var(--ap)' }}>{creditos}</Box>
    </Box>
  );
}
