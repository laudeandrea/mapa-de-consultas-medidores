import { useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Modal from '@mui/material/Modal';
import { abrirCapa, cerrarCapa } from '../lib/capas';
import { useMovil } from '../lib/movil';
import { Icono } from '../tema/Icono';
import type { NombreIcono } from '../tema/Icono';

/*
 * La hoja: un panel que sube desde abajo en el celular (en la PC, centrado)
 * con un titulo y lo que se le pase. Se cierra con la cruz, tocando afuera,
 * Escape o el boton "atras" (registra su capa: ver lib/capas).
 */
export interface HojaProps {
  titulo: string;
  abierta: boolean;
  onCerrar: () => void;
  children: ReactNode;
  /** Botones fijos abajo (Listo). */
  pie?: ReactNode;
  /** Ancho en la PC (440 por defecto). */
  ancho?: number;
}

export function Hoja({ titulo, abierta, onCerrar, children, pie, ancho = 440 }: HojaProps) {
  const movil = useMovil();
  const alCerrar = useRef(onCerrar);
  alCerrar.current = onCerrar;
  const porAtras = useRef(false);
  // La capa del boton "atras": si la cierra el historial, no hay que volver a sacar su paso.
  const capa = useMemo(
    () => () => {
      porAtras.current = true;
      alCerrar.current();
    },
    [],
  );
  // En el mismo momento en que se abre o se cierra (antes de pintar): si en un toque se cierra una capa
  // y se abre otra, la nueva usa el paso del historial de la anterior (ver lib/capas).
  useLayoutEffect(() => {
    if (!abierta) return undefined;
    porAtras.current = false;
    abrirCapa(capa);
    return () => {
      if (!porAtras.current) cerrarCapa(capa);
      porAtras.current = false;
    };
  }, [abierta, capa]);

  return (
    <Modal open={abierta} onClose={() => onCerrar()} slotProps={{ backdrop: { sx: { background: 'var(--velo)' } } }}>
      <Box
        role="dialog"
        aria-label={titulo}
        sx={{
          position: 'absolute',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--s1)',
          border: '1px solid var(--bd2)',
          boxShadow: 'var(--som)',
          outline: 0,
          ...(movil
            ? { left: 0, right: 0, bottom: 0, maxHeight: 'calc(var(--alto) * 0.88)', borderRadius: '8px 8px 0 0', borderBottom: 0 }
            : { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: ancho, maxWidth: 'calc(100vw - 32px)', maxHeight: '80vh', borderRadius: '4px' }),
        }}
      >
        {movil ? <Box aria-hidden="true" sx={{ alignSelf: 'center', width: 40, height: 4, mt: 1, borderRadius: 2, background: 'var(--bd2)' }} /> : null}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 2, pr: 1, py: movil ? 0.5 : 1, borderBottom: '1px solid var(--bd)' }}>
          <Box component="strong" sx={{ flex: 1, font: `600 ${movil ? 17 : 14}px var(--sans)` }}>
            {titulo}
          </Box>
          <IconButton aria-label="Cerrar" title="Cerrar" onClick={() => onCerrar()} sx={{ width: movil ? 44 : 32, height: movil ? 44 : 32 }}>
            <Icono nombre="cerrar" t={movil ? 22 : 18} />
          </IconButton>
        </Box>
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>{children}</Box>
        {pie ? <Box sx={{ p: 1.5, borderTop: '1px solid var(--bd)', display: 'flex', gap: 1, justifyContent: 'flex-end' }}>{pie}</Box> : null}
      </Box>
    </Modal>
  );
}

/** Un renglon tocable de una hoja: icono, titulo, una linea de ayuda y que hace. */
export function ItemHoja({ titulo, ayuda, icono, onClick, activo, disabled }: { titulo: string; ayuda?: string; icono?: NombreIcono; onClick: () => void; activo?: boolean; disabled?: boolean }) {
  return (
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'flex-start',
        gap: '14px',
        width: '100%',
        minHeight: 52,
        px: 2,
        py: '10px',
        textAlign: 'left',
        borderBottom: '1px solid var(--bd)',
        color: disabled ? 'var(--ap)' : 'var(--tx)',
        background: activo ? 'var(--acbg)' : 'transparent',
        boxShadow: activo ? 'inset 3px 0 0 var(--ac)' : 'none',
        '&:hover': { background: 'var(--hov)' },
      }}
    >
      {icono ? <Icono nombre={icono} t={20} style={{ color: activo ? 'var(--ac)' : 'var(--tx2)', marginTop: 1 }} /> : null}
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
        <Box component="span" sx={{ font: '500 15px var(--sans)' }}>
          {titulo}
        </Box>
        {ayuda ? (
          <Box component="span" sx={{ font: '13px var(--sans)', color: 'var(--tx2)' }}>
            {ayuda}
          </Box>
        ) : null}
      </Box>
    </ButtonBase>
  );
}
