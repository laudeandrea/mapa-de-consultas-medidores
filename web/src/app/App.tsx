import Box from '@mui/material/Box';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEstado } from '../estado/estado';
import { useMovil } from '../lib/movil';
import type { NombreTema } from '../tema/tokens';
import { Avisos } from '../armazon/Avisos';
import { BarraSuperior } from '../armazon/BarraSuperior';
import { BarraAbajo, BarraCelular } from '../armazon/Celular';
import { FranjaDatosAl } from '../armazon/DatosAl';
import { Paneles } from '../armazon/Paneles';
import type { Paneles as PanelesDe } from '../armazon/Paneles';
import { PanelPrivacidad } from '../armazon/Privacidad';
import { Riel } from '../armazon/Riel';
import { PanelDetalle } from '../fichas/PanelDetalle';
import { Marco } from './Marco';

/*
 * La pagina entera: el tema (Marco), la barra de arriba, el riel (PC) o la
 * barra de abajo (celular), el contenido de la pestana y la ficha. El arbol es
 * el mismo en la PC y en el celular (lo que cambia se prende y se apaga en su
 * lugar): al girar el celular o achicar la ventana, las pestanas no pierden lo
 * que tenian.
 */

/** Los datos no cambian mientras la pagina esta abierta (Recargar la vuelve a cargar): nada se pide dos veces. */
export const consultas = new QueryClient({
  defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY, gcTime: 10 * 60_000, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } },
});

export function App({ paneles }: { paneles: PanelesDe }) {
  const tema: NombreTema = useEstado((e) => e.theme) === 'dark' ? 'oscuro' : 'claro';
  const movil = useMovil();
  return (
    <Marco tema={tema}>
      <QueryClientProvider client={consultas}>
        <Box sx={{ height: 'var(--alto)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {movil ? <BarraCelular /> : <BarraSuperior />}
          {/* En el celular va dentro de su barra, abajo del buscador. */}
          {movil ? null : <FranjaDatosAl />}
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
            {movil ? null : <Riel />}
            <Box component="main" sx={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
              {/* La busqueda y los filtros de arriba tambien filtran las demas pestanas: se ven (y se quitan) en todas. El Mapa los pone debajo de su franja. */}
              <Paneles paneles={paneles} />
            </Box>
            <PanelDetalle />
          </Box>
          {movil ? <BarraAbajo /> : null}
        </Box>
        <Avisos />
        <PanelPrivacidad />
      </QueryClientProvider>
    </Marco>
  );
}
