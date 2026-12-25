import { useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import { conMapa, useEstado } from '../estado/estado';
import { textoSesion, useSesionPagina } from '../plataforma/pagina';
import { cambiarPestana, pestanasVisibles } from '../app/pestanas';
import { AYUDA_BUSCADOR, Buscador } from '../buscador/Buscador';
import { Icono } from '../tema/Icono';
import { useAcciones } from './acciones';
import { FranjaDatosAl } from './DatosAl';
import { Hoja, ItemHoja } from './Hoja';
import { Logo, TITULO } from './Marca';
import { PANTALLA_BAJA } from '../lib/movil';

/*
 * Celular (hasta 760 px): arriba el logo, el buscador y
 * el menu de opciones (los botones de la barra de la PC, en una lista, con el
 * logo, el titulo y el rol arriba), con la franja de "Datos al" debajo;
 * abajo, las pestanas principales (Mapa, Ordenativos) y
 * "Más" con las demas, que no aparece si no queda ninguna (un lector).
 */

/** Arriba del menu de opciones: el logo, el titulo y el rol de la cuenta (pagina web). */
function MenuOpciones({ abierta, onCerrar }: { abierta: boolean; onCerrar: () => void }) {
  const sesion = textoSesion(useSesionPagina());
  const acciones = useAcciones().filter((a) => a.visible);
  return (
    <Hoja titulo="Opciones" abierta={abierta} onCerrar={onCerrar}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.25, borderBottom: '1px solid var(--bd)' }}>
        <Logo alto={22} />
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
          <Box component="strong" sx={{ font: '600 14px var(--sans)', color: 'var(--tx)' }}>
            {TITULO}
          </Box>
          {sesion ? (
            <Box component="span" className="sesion-rol" sx={{ font: '13px var(--sans)', color: 'var(--tx2)' }}>
              {sesion}
            </Box>
          ) : null}
        </Box>
      </Box>
      {acciones.map((a) => (
        <ItemHoja
          key={a.id}
          titulo={a.menu}
          icono={a.icono}
          {...(a.disabled ? { ayuda: a.titulo, disabled: true } : {})}
          onClick={() => {
            onCerrar();
            a.onClick();
          }}
        />
      ))}
    </Hoja>
  );
}

export function BarraCelular() {
  // El buscador es de medidores: sin el Mapa (un lector), el titulo en su lugar.
  const buscador = useEstado(conMapa);
  const [menu, setMenu] = useState(false);
  const [ayuda, setAyuda] = useState(false);
  return (
    <>
      <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 1, height: 56, flexShrink: 0, pl: '10px', pr: '6px', background: 'var(--barra)', borderBottom: '1px solid var(--barrabd)', [PANTALLA_BAJA]: { height: 44 } }}>
        <Logo alto={24} />
        {buscador ? (
          <Buscador onAyuda={() => setAyuda(true)} />
        ) : (
          <Box component="strong" sx={{ flex: 1, minWidth: 0, font: '600 15px var(--sans)', color: 'var(--tx)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {TITULO}
          </Box>
        )}
        <IconButton id="btn-menu" aria-label="Más opciones" title="Más opciones" onClick={() => setMenu(true)} sx={{ width: 44, height: 44, color: 'var(--tx)', flexShrink: 0 }}>
          <Icono nombre="masv" t={22} />
        </IconButton>
      </Box>
      <FranjaDatosAl />
      <MenuOpciones abierta={menu} onCerrar={() => setMenu(false)} />
      <Hoja titulo="Cómo buscar" abierta={ayuda} onCerrar={() => setAyuda(false)}>
        <Box component="pre" sx={{ m: 0, p: 2, font: '13px/1.5 var(--mono)', color: 'var(--tx)', whiteSpace: 'pre-wrap' }}>
          {AYUDA_BUSCADOR}
        </Box>
      </Hoja>
    </>
  );
}

function ItemAbajo({ id, nombre, icono, activa, onClick }: { id: string; nombre: string; icono: Parameters<typeof Icono>[0]['nombre']; activa: boolean; onClick: () => void }) {
  return (
    <ButtonBase
      data-tab={id}
      aria-current={activa ? 'page' : undefined}
      onClick={onClick}
      sx={{
        flex: '1 1 0',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '4px',
        minWidth: 0,
        color: activa ? 'var(--ac)' : 'var(--tx2)',
        font: `${activa ? 600 : 500} 11.5px var(--sans)`,
        boxShadow: activa ? 'inset 0 2px 0 var(--ac)' : 'none',
        background: activa ? 'var(--acbg)' : 'transparent',
        // Acostado, solo el icono (el nombre queda para el lector de pantalla).
        [PANTALLA_BAJA]: { gap: 0, '& > span': { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)' } },
      }}
    >
      <Icono nombre={icono} t={22} />
      <Box component="span" sx={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', px: '2px' }}>
        {nombre}
      </Box>
    </ButtonBase>
  );
}

export function BarraAbajo() {
  const meta = useEstado((e) => e.meta);
  const rol = useEstado((e) => e.rol);
  const tab = useEstado((e) => e.tab);
  const [mas, setMas] = useState(false);
  const visibles = pestanasVisibles(meta, rol);
  const principales = visibles.filter((p) => p.principal);
  const otras = visibles.filter((p) => !p.principal);
  const enOtra = otras.some((p) => p.id === tab);
  return (
    <>
      <Box component="nav" aria-label="Pestañas" sx={{ display: 'flex', height: 64, flexShrink: 0, background: 'var(--s1)', borderTop: '1px solid var(--bd)', pb: 'env(safe-area-inset-bottom)', [PANTALLA_BAJA]: { height: 44 } }}>
        {principales.map((p) => (
          <ItemAbajo key={p.id} id={p.id} nombre={p.corto} icono={p.icono} activa={p.id === tab} onClick={() => cambiarPestana(p.id)} />
        ))}
        {otras.length ? <ItemAbajo id="mas" nombre="Más" icono="mas" activa={enOtra} onClick={() => setMas(true)} /> : null}
      </Box>
      <Hoja titulo="Más" abierta={mas} onCerrar={() => setMas(false)}>
        {otras.map((p) => (
          <ItemHoja
            key={p.id}
            titulo={p.nombre}
            ayuda={p.ayuda}
            icono={p.icono}
            activo={p.id === tab}
            onClick={() => {
              setMas(false);
              cambiarPestana(p.id);
            }}
          />
        ))}
      </Hoja>
    </>
  );
}
