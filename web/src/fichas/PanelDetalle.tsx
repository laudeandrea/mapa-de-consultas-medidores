import { useEffect, useRef } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { cerrarDetalle, detalleAbierto, detalleVisible, restaurarDetalle, useDetalle } from '../estado/detalle';
import type { ContenidoDetalle } from '../estado/detalle';
import { useMovil } from '../lib/movil';
import { Icono } from '../tema/Icono';
import { FichaMedidor } from './FichaMedidor';
import { FichaRuta } from './FichaRuta';
import { useNavRuta } from './navRuta';

/** La sombra y los botones redondos de abajo (con la ficha bajada en el celular). */
const sombra = '0 4px 14px rgba(0, 0, 0, .35)';
const redondo = { width: 48, height: 48, borderRadius: '50%', background: 'var(--ac)', color: '#fff', boxShadow: sombra, flexShrink: 0 } as const;

/*
 * El panel de la ficha (un medidor o una ruta). En la PC se
 * abre al costado y el mapa o la tabla se achican (lo aprobado en la
 * maqueta); en el celular ocupa la pantalla y "atras" lo cierra. En el celular
 * se puede bajar (minimizarDetalle: tocar un medidor de la ruta lo marca en el
 * mapa) y "Volver a la ruta" la sube como estaba.
 */

function Contenido({ c }: { c: ContenidoDetalle }) {
  if (c.tipo === 'medidor') return <FichaMedidor rowId={c.rowId} values={c.values} />;
  return <FichaRuta ruta={c.ruta} soloPendientes={c.soloPendientes} />;
}

export function PanelDetalle() {
  const d = useDetalle();
  const movil = useMovil();
  const cuerpo = useRef<HTMLElement>(null);
  const visible = detalleVisible(d);
  // Con un medidor de la ruta marcado: anterior y siguiente (la ficha de la ruta lo publica).
  const navRuta = useNavRuta((n) => n.nav);
  // Cada ficha nueva empieza arriba de todo.
  useEffect(() => {
    cuerpo.current?.scrollTo({ top: 0 });
  }, [d.n]);
  // Escape cierra la ficha (si no hay una hoja abierta encima: esa se cierra primero).
  useEffect(() => {
    if (!visible) return undefined;
    const teclas = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape' && !document.querySelector('.MuiModal-root')) cerrarDetalle();
    };
    document.addEventListener('keydown', teclas);
    return () => document.removeEventListener('keydown', teclas);
  }, [visible]);
  if (!detalleAbierto(d) || !d.contenido) return null;
  // Bajada en el celular (para ver un medidor de la ruta en el mapa): la ficha sigue armada, oculta, y un boton
  // abajo la vuelve a subir como estaba.
  const bajada = movil && d.minimizado;
  const c = d.contenido;
  const nav = c.tipo === 'ruta' && navRuta?.ruta === c.ruta ? navRuta : null;
  return (
    <>
      <Box
        component="aside"
        id="detail"
        aria-label="Ficha"
        aria-hidden={bajada || undefined}
        ref={cuerpo}
        sx={
          movil
            ? { position: 'fixed', inset: 0, zIndex: 1200, display: bajada ? 'none' : 'flex', flexDirection: 'column', background: 'var(--s1)', overflowY: 'auto', overscrollBehavior: 'contain' }
            : { width: 440, flexShrink: 0, display: 'flex', flexDirection: 'column', minHeight: 0, background: 'var(--s1)', borderLeft: '1px solid var(--bd2)', boxShadow: 'var(--som)', overflowY: 'auto', overscrollBehavior: 'contain' }
        }
      >
        <Contenido key={d.n} c={c} />
      </Box>
      {bajada ? (
        // Arriba del pie y de la leyenda del mapa, entre ella y el zoom. En una ruta, a los costados, el medidor anterior
        // y el siguiente (el usuario, 2026-10-10: recorrer la ruta con el pulgar, sin volver a la lista); con las flechas,
        // centrado en lo que deja la columna del zoom (a la derecha, 58 px), para no taparla.
        <Box sx={{ position: 'fixed', left: nav ? 'calc(50% - 29px)' : '50%', transform: 'translateX(-50%)', bottom: 'calc(160px + env(safe-area-inset-bottom))', zIndex: 1100, display: 'flex', alignItems: 'center', gap: '8px', maxWidth: nav ? 'calc(100vw - 82px)' : 'calc(100vw - 24px)' }}>
          {nav ? (
            <ButtonBase id="nav-anterior" aria-label="Medidor anterior" disabled={!nav.anterior} onClick={() => nav.anterior?.()} sx={{ ...redondo, opacity: nav.anterior ? 1 : 0.45 }}>
              <Icono nombre="izquierda" t={20} />
            </ButtonBase>
          ) : null}
          <ButtonBase
            id="volver-a-la-ficha"
            onClick={restaurarDetalle}
            sx={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0, p: '12px 18px', borderRadius: '24px', background: 'var(--ac)', color: '#fff', font: '600 15px var(--sans)', boxShadow: sombra, whiteSpace: 'nowrap' }}
          >
            {nav ? null : <Icono nombre="izquierda" t={16} />}
            <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {c.tipo === 'ruta' ? (nav ? `Ruta ${c.ruta} · ${nav.posicion} de ${nav.total}` : `Volver a la ruta ${c.ruta}`) : 'Volver a la ficha'}
            </Box>
          </ButtonBase>
          {nav ? (
            <ButtonBase id="nav-siguiente" aria-label="Medidor siguiente" disabled={!nav.siguiente} onClick={() => nav.siguiente?.()} sx={{ ...redondo, opacity: nav.siguiente ? 1 : 0.45 }}>
              <Icono nombre="derecha" t={20} />
            </ButtonBase>
          ) : null}
        </Box>
      ) : null}
    </>
  );
}
