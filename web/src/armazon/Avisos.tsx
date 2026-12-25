import Box from '@mui/material/Box';
import { useAviso } from '../estado/avisos';
import { useEstado } from '../estado/estado';
import { useMovil } from '../lib/movil';

/** El aviso corto de abajo (uno a la vez); los de error, en rojo. */
export function Avisos() {
  const aviso = useAviso((s) => s.aviso);
  const movil = useMovil();
  // El desenfoque de lo de atras solo se ve con un fondo transparente (el rojo de error del tema oscuro; los demas son
  // opacos): sin el, el celular no lo recalcula en cada cuadro mientras se mueve el mapa debajo.
  const transparente = useEstado((e) => e.theme === 'dark') && !!aviso?.error;
  return (
    <Box
      role="status"
      aria-live="polite"
      sx={{
        position: 'fixed',
        left: '50%',
        transform: 'translateX(-50%)',
        bottom: movil ? 76 : 20,
        zIndex: 1600,
        maxWidth: 'calc(100vw - 32px)',
        display: aviso ? 'block' : 'none',
        px: 2,
        py: '9px',
        borderRadius: '3px',
        border: `1px solid ${aviso?.error ? 'var(--mal)' : 'var(--bd2)'}`,
        background: aviso?.error ? 'var(--malbg)' : 'var(--s3)',
        backdropFilter: transparente ? 'blur(6px)' : 'none',
        color: aviso?.error ? 'var(--mal)' : 'var(--tx)',
        font: `500 ${movil ? 14 : 13}px var(--sans)`,
        boxShadow: 'var(--som)',
        pointerEvents: 'none',
      }}
    >
      {aviso?.texto}
    </Box>
  );
}
