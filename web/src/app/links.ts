import { avisar } from '../estado/avisos';
import { conMapa } from '../estado/estado';
import { abrirMedidor } from '../fichas/abrir';
import { aplicarVistaCompartida } from '../pestanas/mapa/vistas';

/*
 * Los links compartidos: "#medidor=10002307-508" abre ese medidor y
 * "#ver=..." pone la vista y los filtros del Mapa que mando otro consultor.
 * Primero se sacan de la direccion: si no, al cerrar la ficha ("atras" vuelve
 * a la entrada del historial con el link) se volveria a abrir. Llevan solo el
 * numero o la vista: los datos se ven con la cuenta de quien lo abre.
 */

function sacarDeLaDireccion(): void {
  history.replaceState(history.state, '', location.pathname + location.search);
}

/** Una cuenta sin el Mapa (un lector) no abre medidores ni vistas: se le dice. */
function sinElMapa(): boolean {
  if (conMapa()) return false;
  avisar('Ese link es del mapa, y tu cuenta no tiene acceso al mapa.', true);
  return true;
}

function abrirLinkMedidor(): void {
  const m = /^#medidor=(.+)$/.exec(location.hash);
  if (!m) return;
  sacarDeLaDireccion();
  if (sinElMapa()) return;
  let valor: string;
  try {
    valor = decodeURIComponent(m[1]!);
  } catch {
    return;
  }
  // La placa es numero-tipo; con el numero solo, el primer medidor que lo tenga.
  if (valor.includes('-')) void abrirMedidor(valor.split('-')[0]!, valor);
  else void abrirMedidor(valor);
}

function abrirLinkVista(): void {
  const m = /^#ver=([A-Za-z0-9_-]{1,4000})$/.exec(location.hash);
  if (!m) return;
  sacarDeLaDireccion();
  if (sinElMapa()) return;
  if (!aplicarVistaCompartida(m[1]!)) {
    avisar('El link de la vista no se pudo leer.', true);
    return;
  }
  avisar('Se abrió la vista que te compartieron.');
}

/** Al arrancar y cada vez que cambia la direccion (un link abierto con la pagina ya abierta). */
export function atenderLinks(): void {
  abrirLinkMedidor();
  abrirLinkVista();
  window.addEventListener('hashchange', () => {
    abrirLinkMedidor();
    abrirLinkVista();
  });
}
