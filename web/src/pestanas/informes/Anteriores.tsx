import Box from '@mui/material/Box';
import { Boton, Etiqueta } from '../../componentes/controles';
import { useMovil } from '../../lib/movil';
import { BotonImagen, Panel, plural } from './comun';
import { cuandoTexto } from './registro';
import type { Uso } from './registro';
import type { Registro } from './useRegistro';

/*
 * Lo generado antes en una pestana de informes (registro.ts): un panel abajo
 * con cada "Generar", el mas nuevo primero: cuando, la solapa y el periodo,
 * cuantos y lo principal, y su resumen en PDF para bajar (resumen.ts; el
 * usuario, 2026-11-10: "no me convence la preview, tiene que ser un
 * archivo"). Cada pestana dice que cuenta y como arma el PDF. Arriba dice
 * donde queda (useRegistro.ts): en la nube, con una cuenta de administrador
 * de la pagina web, o en este navegador.
 */

export function Anteriores<F>({
  prefijo,
  registro,
  que,
  resumen,
  onPdf,
  onImagen,
}: {
  prefijo: string;
  registro: Registro<F>;
  que: [string, string];
  resumen: (u: Uso<F>) => string[];
  onPdf: (u: Uso<F>) => void;
  /** El mismo resumen en imagenes, una por hoja (imagen.ts): devuelve cuantas. */
  onImagen: (u: Uso<F>) => Promise<number>;
}) {
  const movil = useMovil();
  const { usos, nube, cargando, aviso } = registro;
  const titulo = (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
      <Etiqueta>Generados antes</Etiqueta>
      <Box component="span" id={`${prefijo}-anteriores-donde`} sx={{ ml: 'auto', color: 'var(--ap)', fontSize: 12 }}>
        {nube ? 'En la nube: lo ves desde cualquier navegador con una cuenta de administrador' : 'Solo en este navegador'}
      </Box>
    </Box>
  );
  const avisos = (
    <>
      {cargando ? (
        <Box id={`${prefijo}-anteriores-cargando`} role="status" sx={{ color: 'var(--tx2)', fontSize: 12 }}>
          Trayendo lo generado de la nube…
        </Box>
      ) : null}
      {aviso ? (
        <Box id={`${prefijo}-anteriores-aviso`} role="alert" sx={{ p: '8px 10px', border: '1px solid var(--mal)', background: 'var(--malbg)', borderRadius: '3px', fontSize: 12 }}>
          {aviso}
        </Box>
      ) : null}
    </>
  );
  // Sin nada todavia, el panel igual se ve (el usuario, 2026-11-09: "no me aparece el historial"), con lo que va a aparecer.
  if (!usos.length)
    return (
      <Panel>
        {titulo}
        {avisos}
        {cargando ? null : (
          <Box id={`${prefijo}-anteriores-vacio`} sx={{ color: 'var(--tx2)', fontSize: 12 }}>
            {nube
              ? `Todavía no hay nada generado. Cada vez que toques Generar, acá queda el resumen (${que[1]}, con sus datos principales) para bajarlo en PDF o en imagen, y lo ves desde cualquier navegador entrando con una cuenta de administrador.`
              : `Todavía no generaste nada en este navegador. Cada vez que toques Generar, acá queda el resumen (${que[1]}, con sus datos principales) para bajarlo en PDF o en imagen, aunque cierres la página.`}
          </Box>
        )}
      </Panel>
    );
  const onBorrar = registro.borrar;
  return (
    <Panel>
      {titulo}
      {avisos}
      <Box id={`${prefijo}-anteriores`} component="ul" sx={{ m: 0, p: 0, listStyle: 'none', border: '1px solid var(--bd)', borderRadius: '3px' }}>
        {usos.map((u) => (
          <Box component="li" key={u.cuando} sx={{ display: 'flex', flexWrap: movil ? 'wrap' : 'nowrap', alignItems: 'center', gap: '6px 12px', p: movil ? '10px' : '7px 10px', '& + li': { borderTop: '1px solid var(--bd)' }, '&:nth-of-type(even)': { background: 'var(--alt)' } }}>
            <Box sx={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 10px' }}>
                <Box component="span" sx={{ font: '600 12px var(--mono)', fontVariantNumeric: 'tabular-nums', color: 'var(--tx2)' }}>
                  {cuandoTexto(u.cuando)}
                </Box>
                <Box component="span" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {[u.solapa, u.periodo].filter(Boolean).join(' · ')}
                </Box>
              </Box>
              <Box component="span" sx={{ color: 'var(--tx2)', fontSize: 12, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                {[plural(u.filas.length, que[0], que[1]), ...resumen(u)].join(' · ')}
              </Box>
            </Box>
            <Box sx={{ display: 'flex', gap: '8px', flexShrink: 0, ...(movil ? { width: '100%', justifyContent: 'flex-end' } : {}) }}>
              <Boton icono="bajar" titulo={`Bajar el resumen en PDF (${u.archivo})`} onClick={() => onPdf(u)}>
                PDF
              </Boton>
              <BotonImagen texto="Imagen" titulo={`El resumen en imagen, una por hoja: en el celular, para compartir por WhatsApp (${u.archivo})`} armar={() => onImagen(u)} />
              <Boton icono="cerrar" titulo="Sacar este del historial" onClick={() => onBorrar(u)}>
                Sacar
              </Boton>
            </Box>
          </Box>
        ))}
      </Box>
      {usos.length > 1 ? (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Boton
            id={`${prefijo}-anteriores-borrar`}
            icono="cerrar"
            onClick={() => {
              if (window.confirm(`¿Borrar los ${usos.length} del historial${nube ? ', para todas las cuentas de administrador' : ''}? Los Word y los PDF ya bajados no se tocan.`)) onBorrar();
            }}
          >
            Borrar todo el historial
          </Boton>
        </Box>
      ) : null}
    </Panel>
  );
}
