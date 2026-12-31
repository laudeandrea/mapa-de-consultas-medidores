import Box from '@mui/material/Box';

/*
 * La marca de la barra de arriba: el logo y el titulo de la pagina (sin el
 * archivo ni cuantas filas tiene).
 *
 * El logo es un alfiler dibujado (SVG): se ve nitido en cualquier tamano y
 * toma los colores del tema (--logo y --logo2). Es el mismo dibujo de los
 * iconos (web/iconos/) y del logo de los Word (pestanas/informes/logo.ts).
 */

export const TITULO = 'Mapa de consultas';

const ALFILER = 'M6.103 12.771A7 7 0 1 1 17.897 12.771L12 22Z';
const ANCHO = 14;
const ALTO = 20;

/** El logo, `alto` px de alto. */
export function Logo({ alto = 24 }: { alto?: number }) {
  return (
    <svg viewBox={`5 2 ${ANCHO} ${ALTO}`} role="img" aria-label="Logo" style={{ display: 'block', flexShrink: 0, height: alto, width: Math.round((alto * ANCHO) / ALTO) }}>
      <path fill="var(--logo)" d={ALFILER} />
      <circle fill="var(--logo2)" cx="12" cy="9" r="2.8" />
    </svg>
  );
}

/**
 * El logo y el titulo. Con `soloLogo` (la barra no entra ni con los botones
 * en iconos: una tablet parada, 768 px), el titulo queda para los lectores
 * de pantalla, sin ocupar lugar.
 */
export function Marca({ soloLogo = false }: { soloLogo?: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0, mr: 2 }}>
      <Logo />
      {soloLogo ? null : <Box component="span" aria-hidden="true" sx={{ width: '1px', height: 22, background: 'var(--bd2)' }} />}
      <Box
        component="strong"
        id="titulo-pagina"
        sx={soloLogo ? { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } : { font: '600 14px/1.2 var(--sans)', color: 'var(--tx)', whiteSpace: 'nowrap' }}
      >
        {TITULO}
      </Box>
    </Box>
  );
}
