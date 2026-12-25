import Box from '@mui/material/Box';
import { preferencias } from '../mapa/preferencias';
import { proyectar, TILE, TIPOS } from '../mapa/proyeccion';
import { COLORES_MAPA } from '../tema/tokens';

/*
 * Los mapas chicos de las fichas: mosaicos fijos (sin moverse) con el punto
 * en el medio. Con el fondo apagado ("Sin fondo" en el mapa) no se muestran:
 * no se pide nada a internet.
 */

/** Un alfiler en (x, y) respecto del centro. */
function Alfiler({ x, y, color, titulo }: { x: number; y: number; color: string; titulo?: string }) {
  return (
    <Box
      title={titulo}
      sx={{
        position: 'absolute',
        left: `calc(50% + ${x}px)`,
        top: `calc(50% + ${y}px)`,
        width: 22,
        height: 22,
        m: '-30px 0 0 -11px',
        background: color,
        border: '1px solid rgba(0,0,0,.35)',
        borderRadius: '50% 50% 50% 0',
        transform: 'rotate(-45deg)',
        boxShadow: '-1px 1px 3px rgba(0, 0, 0, .35)',
        zIndex: 2,
        '&::after': { content: '""', position: 'absolute', left: 7, top: 7, width: 7, height: 7, borderRadius: '50%', background: 'rgba(0,0,0,.45)' },
      }}
    />
  );
}

function Creditos({ texto }: { texto: string }) {
  return <Box sx={{ position: 'absolute', right: 0, bottom: 0, zIndex: 3, px: '5px', py: '1px', background: 'rgba(255,255,255,.8)', color: '#444', font: '9.5px var(--sans)' }}>{texto}</Box>;
}

const caja = { position: 'relative', overflow: 'hidden', border: '1px solid var(--bd2)', borderRadius: '3px', background: '#e5e3df', flexShrink: 0 } as const;

/** Los mosaicos alrededor de un punto (en pixeles del mundo a ese zoom), con ese punto en el medio. */
function Mosaicos({ cx, cy, z, dx0, dx1 }: { cx: number; cy: number; z: number; dx0: number; dx1: number }) {
  const t = TIPOS[preferencias().tipo];
  const tx = Math.floor(cx / TILE);
  const ty = Math.floor(cy / TILE);
  const imgs = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = dx0; dx <= dx1; dx++) {
      imgs.push(
        <img
          key={`${dx}/${dy}`}
          src={t.base.url(z, tx + dx, ty + dy)}
          alt=""
          draggable={false}
          onError={(ev) => (ev.currentTarget.style.visibility = 'hidden')}
          style={{ position: 'absolute', left: (tx + dx) * TILE - cx, top: (ty + dy) * TILE - cy, width: TILE, height: TILE, maxWidth: 'none' }}
        />,
      );
    }
  }
  return <Box sx={{ position: 'absolute', left: '50%', top: '50%' }}>{imgs}</Box>;
}

/** Mapa fijo de 3x3 mosaicos centrado en un punto, con el alfiler encima (null con el fondo apagado). */
export function MiniMapa({ lat, lng, alto = 150 }: { lat: number; lng: number; alto?: number }) {
  const p = preferencias();
  if (p.sinFondo) return null;
  const t = TIPOS[p.tipo];
  const z = Math.min(17, t.base.maxZ);
  const c = proyectar(lat, lng, z);
  return (
    <Box className="minimapa" sx={{ ...caja, height: alto }}>
      <Mosaicos cx={c.x} cy={c.y} z={z} dx0={-1} dx1={1} />
      <Alfiler x={0} y={0} color={COLORES_MAPA.mal} />
      <Creditos texto={t.creditos} />
    </Box>
  );
}

