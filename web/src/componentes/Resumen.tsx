import Box from '@mui/material/Box';
import { Luz } from './controles';
import type { Tono } from '../tema/tokens';

/*
 * Los totales de una franja ("462 casos · 25 sin revisar"): cada numero en
 * monoespaciada y resaltado, las palabras mas suaves. Una parte puede llevar
 * la luz de su tono.
 */
export type ParteResumen = string | { texto: string; tono?: Tono; titulo?: string };

export function Resumen({ partes, fs = 13 }: { partes: ParteResumen[]; fs?: number }) {
  return (
    <Box component="span" className="resumen" sx={{ display: 'inline-flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 14px', minWidth: 0 }}>
      {partes.map((p, i) => {
        const { texto, tono, titulo } = typeof p === 'string' ? { texto: p, tono: undefined, titulo: undefined } : p;
        if (!texto) return null;
        const m = /^([\d.,]+(?:\s?%)?)(.*)$/s.exec(texto);
        return (
          <Box key={i} component="span" title={titulo} sx={{ display: 'inline-flex', alignItems: 'baseline', gap: '5px', whiteSpace: 'nowrap' }}>
            {tono ? (
              <span style={{ alignSelf: 'center', display: 'inline-flex' }}>
                <Luz tono={tono} t={7} />
              </span>
            ) : null}
            {m ? (
              <>
                <Box component="strong" sx={{ font: `600 ${fs}px var(--mono)`, color: 'var(--tx)' }}>
                  {m[1]}
                </Box>
                <Box component="span" sx={{ font: `${fs - 1}px var(--sans)`, color: 'var(--ap)' }}>
                  {m[2]!.trim()}
                </Box>
              </>
            ) : (
              <Box component="span" sx={{ font: `${fs - 1}px var(--sans)`, color: 'var(--tx2)' }}>
                {texto}
              </Box>
            )}
          </Box>
        );
      })}
    </Box>
  );
}
