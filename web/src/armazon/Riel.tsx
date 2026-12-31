import { Fragment } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Tooltip from '@mui/material/Tooltip';
import { useEstado, useRielAbierto } from '../estado/estado';
import { cambiarPestana, pestanasVisibles } from '../app/pestanas';
import type { Pestana } from '../app/pestanas';
import { Etiqueta } from '../componentes/controles';
import { Icono } from '../tema/Icono';

/*
 * PC: el riel de la izquierda con las pestanas. Plegado (56 px) muestra solo
 * los iconos, con el nombre al pasar el mouse; desplegado (216 px, el menu de
 * la barra de arriba) muestra los nombres y los grupos. De entrada, desplegado
 * en una pantalla ancha (1600 px o mas; el usuario, 2026-10-07: los nombres a
 * la vista) y plegado en las demas; si se toca el menu, queda como se dejo. Un
 * grupo sin pestanas visibles no aparece.
 */

/** Las pestanas visibles, por grupo, en su orden. */
export function porGrupo(pestanas: Pestana[]): Array<{ grupo: string; items: Pestana[] }> {
  const grupos: Array<{ grupo: string; items: Pestana[] }> = [];
  for (const p of pestanas) {
    const g = grupos.find((x) => x.grupo === p.grupo);
    if (g) g.items.push(p);
    else grupos.push({ grupo: p.grupo, items: [p] });
  }
  return grupos;
}

function ItemRiel({ p, activa, abierto }: { p: Pestana; activa: boolean; abierto: boolean }) {
  const ayuda = abierto ? (
    p.ayuda
  ) : (
    <>
      <strong>{p.nombre}</strong>
      <br />
      {p.ayuda}
    </>
  );
  return (
    <Tooltip title={ayuda} placement="right">
      <ButtonBase
        data-tab={p.id}
        aria-label={p.nombre}
        aria-current={activa ? 'page' : undefined}
        onClick={() => cambiarPestana(p.id)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: abierto ? 'flex-start' : 'center',
          gap: '12px',
          height: abierto ? 38 : 44,
          px: abierto ? '14px' : 0,
          mx: '6px',
          my: '1px',
          borderRadius: '3px',
          background: activa ? 'var(--acbg)' : 'transparent',
          color: activa ? 'var(--ac)' : 'var(--tx2)',
          boxShadow: activa ? 'inset 3px 0 0 var(--ac)' : 'none',
          font: `${activa ? 600 : 500} 13px var(--sans)`,
          whiteSpace: 'nowrap',
          '&:hover': activa ? {} : { background: 'var(--hov)', color: 'var(--tx)' },
        }}
      >
        <Icono nombre={p.icono} t={20} />
        {abierto ? <span>{p.nombre}</span> : null}
      </ButtonBase>
    </Tooltip>
  );
}

export function Riel() {
  const meta = useEstado((e) => e.meta);
  const rol = useEstado((e) => e.rol);
  const tab = useEstado((e) => e.tab);
  const abierto = useRielAbierto();
  const grupos = porGrupo(pestanasVisibles(meta, rol));
  return (
    <Box
      component="nav"
      aria-label="Pestañas"
      sx={{ width: abierto ? 216 : 56, flexShrink: 0, display: 'flex', flexDirection: 'column', py: abierto ? '6px' : 1, background: 'var(--s1)', borderRight: '1px solid var(--bd)', overflowY: 'auto', overflowX: 'hidden' }}
    >
      {grupos.map((g, i) => (
        <Fragment key={g.grupo}>
          {abierto ? (
            <Box sx={{ p: '12px 20px 6px' }}>
              <Etiqueta sx={{ fontSize: '10.5px' }}>{g.grupo}</Etiqueta>
            </Box>
          ) : i > 0 ? (
            <Box component="span" aria-hidden="true" sx={{ height: '1px', m: '8px 12px', background: 'var(--bd)', flexShrink: 0 }} />
          ) : null}
          {g.items.map((p) => (
            <ItemRiel key={p.id} p={p} activa={p.id === tab} abierto={abierto} />
          ))}
        </Fragment>
      ))}
    </Box>
  );
}
