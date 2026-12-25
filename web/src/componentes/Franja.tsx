import { useState } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import { useMovil } from '../lib/movil';
import { Hoja } from '../armazon/Hoja';
import { Boton, Divisor, Etiqueta } from './controles';

/*
 * La franja de arriba de cada pestana de analisis (como src/client/barra.ts,
 * con el aspecto de la maqueta): el titulo con los totales y, a la derecha,
 * la vista (Casos | Por lector...); debajo, los filtros, cada grupo con su
 * nombre. En el celular los filtros no ocupan la pantalla: van en una hoja,
 * con un boton "Filtros" que dice cuantos hay puestos.
 */

/** Un grupo de filtros con su nombre adelante ("Revisión  Todos · Sin revisar..."). */
export function Grupo({ titulo, children, ayuda }: { titulo: string; children: ReactNode; ayuda?: string }) {
  const movil = useMovil();
  return (
    // En la PC, el nombre a la izquierda y los controles al lado: si no entran en un renglon, siguen debajo de los primeros (no del nombre).
    <Box className="facet" title={ayuda} sx={movil ? { display: 'flex', flexDirection: 'column', gap: 1, px: 2, pt: 1.5 } : { display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
      <Etiqueta sx={movil ? {} : { mr: '2px', flexShrink: 0 }}>{titulo}</Etiqueta>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: movil ? 1 : '6px', minWidth: 0 }}>{children}</Box>
    </Box>
  );
}

export interface FranjaProps {
  titulo: string;
  /** Los totales (ya armados) al lado del titulo. */
  resumen?: ReactNode;
  /** A la derecha: la vista (Casos | Por lector...), otros botones. */
  derecha?: ReactNode;
  /** Los grupos de filtros (Grupo). */
  filtros?: ReactNode[];
  /** Cuantos filtros hay puestos (para el boton del celular). */
  puestos?: number;
  /** Algo mas debajo de los filtros (una ficha "Iguales: ..."). */
  debajo?: ReactNode;
}

export function Franja({ titulo, resumen, derecha, filtros = [], puestos = 0, debajo }: FranjaProps) {
  const movil = useMovil();
  const [abierta, setAbierta] = useState(false);
  const hayFiltros = filtros.some(Boolean);
  if (movil) {
    return (
      <Box className="franja" sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: '12px', py: 1, background: 'var(--s1)', borderBottom: '1px solid var(--bd)', flexShrink: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box component="strong" sx={{ font: '600 16px var(--sans)', color: 'var(--tx)', flex: 1, minWidth: 0 }}>
            {titulo}
          </Box>
          {hayFiltros ? (
            <Boton icono="filtros" onClick={() => setAbierta(true)} aria-label="Filtros" sx={puestos ? { borderColor: 'var(--acln)', background: 'var(--acbg)' } : {}}>
              {puestos ? `Filtros (${puestos})` : 'Filtros'}
            </Boton>
          ) : null}
        </Box>
        {derecha ? <Box sx={{ display: 'flex', gap: 1, overflowX: 'auto', scrollbarWidth: 'none' }}>{derecha}</Box> : null}
        {resumen ? <Box>{resumen}</Box> : null}
        {debajo}
        <Hoja titulo="Filtros" abierta={abierta} onCerrar={() => setAbierta(false)} pie={<Boton primario onClick={() => setAbierta(false)}>Listo</Boton>}>
          <Box sx={{ pb: 2 }}>{filtros}</Box>
        </Hoja>
      </Box>
    );
  }
  return (
    <Box className="franja" sx={{ flexShrink: 0, background: 'var(--s1)', borderBottom: '1px solid var(--bd)' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75, minHeight: 44, px: 2, py: '6px' }}>
        <Box component="strong" sx={{ font: '600 14px var(--sans)', color: 'var(--tx)', whiteSpace: 'nowrap' }}>
          {titulo}
        </Box>
        {resumen ? (
          <>
            <Divisor />
            {resumen}
          </>
        ) : null}
        <Box sx={{ flex: 1 }} />
        {derecha}
      </Box>
      {hayFiltros ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px 14px', flexWrap: 'wrap', minHeight: 44, px: 2, py: 1, borderTop: '1px solid var(--bd)' }}>
          {filtros.filter(Boolean).map((f, i) => (
            <Box key={i} sx={{ display: 'contents' }}>
              {i ? <Divisor /> : null}
              {f}
            </Box>
          ))}
        </Box>
      ) : null}
      {debajo ? <Box sx={{ px: 2, pb: 1 }}>{debajo}</Box> : null}
    </Box>
  );
}
