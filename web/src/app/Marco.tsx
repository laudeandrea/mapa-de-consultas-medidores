import { useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import GlobalStyles from '@mui/material/GlobalStyles';
import { ThemeProvider } from '@mui/material/styles';
import { esMovil, useMovil } from '../lib/movil';
import { crearTema } from '../tema/tema';
import { TEMAS, variablesCss } from '../tema/tokens';
import type { NombreTema } from '../tema/tokens';

/*
 * El tema de la pagina (oscuro o claro, compacto en la PC y de 44 px en el
 * celular) y los estilos de base: lo usan la pagina entera (App) y, en la
 * pagina web, la pantalla de acceso (antes de tener los datos).
 */

function estilosGlobales(tema: NombreTema, movil: boolean) {
  return {
    // --alto: el alto de la pantalla sin las barras del navegador del celular (dvh). Los navegadores
    // sin dvh (Chrome antes del 108, Safari antes del 15.4) usan 100vh: sin eso la pagina quedaba con alto 0.
    ':root': { ...variablesCss(tema, movil), colorScheme: tema === 'oscuro' ? 'dark' : 'light', '--alto': '100vh' },
    '@supports (height: 100dvh)': { ':root': { '--alto': '100dvh' } },
    '*, *::before, *::after': { boxSizing: 'border-box' as const },
    // El foco con el teclado (revision de pantallas, 2026-11-26): sin la onda de MUI no quedaba ninguna
    // marca. Solo con teclado (:focus-visible) y por dentro, para que no lo corte una barra con overflow.
    // Los campos de texto ya marcan el foco con su borde; lo que se enfoca por codigo (tabindex -1: hojas,
    // dialogos) no lleva marco.
    ':focus-visible:not(input, textarea, select, [tabindex="-1"])': { outline: '2px solid var(--ac)', outlineOffset: '-2px' },
    'html, body, #raiz': { height: '100%', margin: 0 },
    body: { background: 'var(--bg)', color: 'var(--tx)', font: `${movil ? 14 : 13}px/1.4 var(--sans)`, overscrollBehavior: 'none', WebkitTapHighlightColor: 'transparent' },
    'button, input, select, textarea': { font: 'inherit', color: 'inherit' },
    '::selection': { background: 'var(--selec)' },
    '*': { scrollbarColor: 'var(--bd2) transparent', scrollbarWidth: 'thin' as const },
    '[hidden]': { display: 'none !important' },
  };
}

/** El tema guardado en el navegador (visualizador.v2), para la pantalla de acceso. */
export function temaGuardado(): NombreTema {
  try {
    const g = JSON.parse(localStorage.getItem('visualizador.v2') ?? '{}') as { theme?: string; temaElegido?: boolean };
    // Como en el estado: el celular arranca en el claro si el tema no se eligio a mano.
    if (esMovil() && g.temaElegido !== true) return 'claro';
    return g.theme === 'light' ? 'claro' : 'oscuro';
  } catch {
    return esMovil() ? 'claro' : 'oscuro';
  }
}

export function Marco({ tema, children }: { tema: NombreTema; children: ReactNode }) {
  const movil = useMovil();
  const theme = useMemo(() => crearTema(tema, movil), [tema, movil]);
  // La barra del navegador del celular, del color de la pagina.
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = TEMAS[tema].barra;
    document.documentElement.dataset['theme'] = tema === 'oscuro' ? 'dark' : 'light';
  }, [tema]);
  return (
    <ThemeProvider theme={theme}>
      <GlobalStyles styles={estilosGlobales(tema, movil)} />
      {children}
    </ThemeProvider>
  );
}
