import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import { cerrarDetalle, useDetalle } from '../estado/detalle';
import { useMovil } from '../lib/movil';
import { Etiqueta } from '../componentes/controles';
import { Icono } from '../tema/Icono';

/** La cabeza de una ficha: que es, el titulo, una linea abajo y la cruz (y "‹ Ruta" si se vino de otra). */
export function CabezaFicha({ etiqueta, titulo, sub, mono = true, derecha }: { etiqueta: string; titulo: ReactNode; sub?: ReactNode; mono?: boolean; derecha?: ReactNode }) {
  const movil = useMovil();
  const d = useDetalle();
  const volver = d.contenido?.tipo === 'medidor' ? d.contenido.volver : undefined;
  const volverEtiqueta = d.contenido?.tipo === 'medidor' ? (d.contenido.volverEtiqueta ?? 'Ruta') : '';
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: '10px', p: movil ? '12px 8px 12px 16px' : '12px 10px 12px 16px', borderBottom: '1px solid var(--bd)', background: 'var(--s2)', flexShrink: 0 }}>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {volver ? (
          <ButtonBase onClick={volver} sx={{ alignSelf: 'flex-start', gap: '4px', color: 'var(--ac)', font: `500 ${movil ? 14 : 12.5}px var(--sans)`, mb: '2px' }}>
            <Icono nombre="izquierda" t={14} />
            {volverEtiqueta}
          </ButtonBase>
        ) : null}
        <Etiqueta>{etiqueta}</Etiqueta>
        <Box component="strong" sx={{ font: `600 ${movil ? 22 : 20}px/1.15 ${mono ? 'var(--mono)' : 'var(--sans)'}`, color: 'var(--tx)', overflowWrap: 'anywhere' }}>
          {titulo}
        </Box>
        {sub ? (
          <Box component="span" sx={{ font: `${movil ? 13.5 : 12.5}px/1.35 var(--sans)`, color: 'var(--tx2)' }}>
            {sub}
          </Box>
        ) : null}
      </Box>
      {derecha}
      <IconButton aria-label="Cerrar la ficha" title="Cerrar" onClick={cerrarDetalle} sx={{ width: movil ? 44 : 32, height: movil ? 44 : 32, color: 'var(--tx2)', flexShrink: 0 }}>
        <Icono nombre="cerrar" t={movil ? 22 : 18} />
      </IconButton>
    </Box>
  );
}
