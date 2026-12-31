import { Suspense, useState } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import { useEstado } from '../estado/estado';
import type { TabName } from '../estado/estado';

/*
 * El contenido de cada pestana. Una pestana que ya se abrio queda armada
 * aunque se pase a otra (oculta), como en la version anterior: al volver esta
 * como se la dejo (filtros, lo elegido, donde estaba el mapa). Las que se
 * cargan recien al abrirse (app/paneles.tsx) dicen "Cargando…" mientras tanto.
 */

export type Paneles = Partial<Record<TabName, () => ReactNode>>;

export function Paneles({ paneles }: { paneles: Paneles }) {
  const tab = useEstado((e) => e.tab);
  const [abiertas, setAbiertas] = useState<TabName[]>(() => [tab]);
  // La primera vez que se abre una pestana se suma (el patron de React para estado que sigue a otro).
  if (!abiertas.includes(tab)) setAbiertas([...abiertas, tab]);
  return (
    <>
      {abiertas.map((t) => {
        const panel = paneles[t];
        if (!panel) return null;
        return (
          <Box key={t} id={`panel-${t}`} role="tabpanel" hidden={t !== tab} sx={{ flex: 1, minHeight: 0, minWidth: 0, display: t === tab ? 'flex' : 'none', flexDirection: 'column' }}>
            <Suspense fallback={<Box sx={{ p: '20px', color: 'var(--ap)', font: '13px var(--sans)' }}>Cargando…</Box>}>{panel()}</Suspense>
          </Box>
        );
      })}
    </>
  );
}
