import { createRoot } from 'react-dom/client';
import Box from '@mui/material/Box';
import { pedir } from './api/api';
import { App } from './app/App';
import { atenderLinks } from './app/links';
import { Marco, temaGuardado } from './app/Marco';
import { paneles } from './app/paneles';
import { avisar } from './estado/avisos';
import { iniciarDetalle } from './estado/detalle';
import { iniciarEstado } from './estado/estado';
import type { Rol } from './estado/estado';
import { iniciarColoresDeCiclos } from './lib/ciclos';
import { iniciarHoy } from './pestanas/mapa/hoy';
import { cargarMarcas } from './pestanas/mapa/vistas';
import { cargarCodigos } from './pestanas/ordenativos/catalogo';
import { modoWeb } from './plataforma/modo';

/*
 * Arranque de la pagina: en la PC le pide al servidor que datos tiene; en la
 * pagina web (Firebase), primero la sesion y lo publicado (plataforma/web,
 * con la pantalla de acceso mientras tanto). Con eso arma el estado (lo
 * guardado en el navegador) y dibuja la pagina. Sin React.StrictMode a
 * proposito: abre y cierra capas en el historial del navegador (el boton
 * "atras"), y el doble montaje de desarrollo las duplicaria.
 */

const raiz = createRoot(document.getElementById('raiz')!);

async function arrancar(): Promise<void> {
  // En la PC no hay cuentas: es la del usuario, que ve todo.
  let rol: Rol = 'admin';
  if (modoWeb()) {
    // La pagina web se carga aparte (el login, Firestore y el motor en segundo plano): la de la PC no la baja.
    const [{ Acceso }, { arrancarWeb }] = await Promise.all([import('./plataforma/web/Acceso'), import('./plataforma/web/arranque')]);
    raiz.render(
      <Marco tema={temaGuardado()}>
        <Acceso />
      </Marco>,
    );
    ({ rol } = await arrancarWeb());
  }
  const meta = await pedir('meta', {});
  iniciarEstado(meta, rol);
  iniciarDetalle();
  // Sin los colores de los ciclos, lo asignado hoy o las marcas la pagina anda igual: un error aca no la frena. Los tres
  // a la vez (no dependen uno de otro): de a uno, en el celular, sumaban esperas antes de mostrar la pagina.
  await Promise.all([
    iniciarColoresDeCiclos().catch(() => {}),
    // Antes de la primera consulta de la lista, para que arranque ya con la vista elegida.
    iniciarHoy().catch(() => {}),
    // Los reincidentes (una vista del Mapa).
    cargarMarcas(meta.analisis ?? []).catch(() => {}),
  ]);
  // El catalogo de codigos (lo que significa cada ordenativo), para la pestana y las fichas.
  if (meta.codigos) void cargarCodigos().catch(() => {});
  raiz.render(<App paneles={paneles} />);
  for (const w of meta.warnings) avisar(w, true);
  // Un link compartido ("#medidor=..." o "#ver=..."): abre ese medidor o esa vista.
  atenderLinks();
}

arrancar().catch((err: unknown) => {
  // Sin el tema todavia (puede fallar antes): claro como el celular, con lo que paso y un boton para reintentar
  // (2026-11-11: antes era una pantalla oscura que decia "visualizador" y no ofrecia nada).
  raiz.render(
    // Fuera del Marco (sin --alto): 100vh en los navegadores sin dvh.
    <Box sx={{ minHeight: '100vh', '@supports (height: 100dvh)': { minHeight: '100dvh' }, display: 'grid', placeItems: 'center', p: 2, background: '#eef6fb', color: '#0f2133', font: '15px/1.5 system-ui, sans-serif' }}>
      <Box role="alert" sx={{ maxWidth: 420, width: '100%', p: '20px 22px', background: '#fff', border: '1px solid #b9d3e4', borderTop: '3px solid #c0392b', borderRadius: '4px' }}>
        <Box component="h2" sx={{ m: 0, mb: 1, fontSize: 18 }}>
          No se pudo abrir la página
        </Box>
        <Box component="p" sx={{ m: 0, mb: 1.5, overflowWrap: 'anywhere' }}>
          {String((err as Error)?.message ?? err)}
        </Box>
        {modoWeb() ? (
          <Box component="button" type="button" onClick={() => location.reload()} sx={{ height: 44, px: 2.5, border: 0, borderRadius: '3px', background: '#0773a9', color: '#fff', font: '600 15px system-ui, sans-serif', cursor: 'pointer' }}>
            Volver a intentar
          </Box>
        ) : (
          <Box component="p" sx={{ m: 0, color: '#4a6275' }}>
            Revisá la consola del servidor.
          </Box>
        )}
      </Box>
    </Box>,
  );
});
