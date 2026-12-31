import Box from '@mui/material/Box';
import { useEstado } from '../estado/estado';
import { Luz } from '../componentes/controles';
import { datosAl } from './textoDatosAl';
import { PANTALLA_BAJA } from '../lib/movil';

/**
 * Hasta cuando llegan los datos: la franja de abajo de la barra de arriba
 * (en el celular, del buscador), siempre; ambar si son de hace mas de una
 * semana (DIAS_VIEJOS) o sin conexion. Es el unico lugar donde se ve (el usuario, 2026-10-07: uno
 * solo, a la izquierda; antes la PC tenia tambien un bloque en la barra).
 */
export function FranjaDatosAl() {
  const meta = useEstado((e) => e.meta);
  const d = datosAl(meta);
  if (!d) return null;
  return (
    <Box
      role="status"
      id="datos-al"
      title={d.ayuda}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        minHeight: 30,
        flexShrink: 0,
        px: '14px',
        py: '4px',
        background: d.viejo ? 'var(--runbg)' : 'var(--s1)',
        borderBottom: '1px solid var(--bd)',
        font: '12.5px/1.3 var(--sans)',
        color: d.viejo ? 'var(--run)' : 'var(--tx2)',
        [PANTALLA_BAJA]: { minHeight: 22, py: '2px', fontSize: '11.5px' },
      }}
    >
      <Luz tono={d.viejo ? 'run' : 'ok'} t={7} />
      <span>
        {d.antes}
        {d.cuando ? (
          <Box component="strong" sx={{ color: d.viejo ? 'inherit' : 'var(--tx)', fontWeight: 600 }}>
            {d.cuando}
          </Box>
        ) : null}
        {d.despues}
      </span>
    </Box>
  );
}
