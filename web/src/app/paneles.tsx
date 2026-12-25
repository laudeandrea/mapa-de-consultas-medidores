import type { Paneles } from '../armazon/Paneles';
import { PestanaMapa } from '../pestanas/mapa/PestanaMapa';
import { perezosa, precargada } from './precarga';

/**
 * El contenido de cada pestana.
 *
 * El Mapa viene con la pagina; las demas se bajan recien la primera vez que
 * se abren (el usuario, 2026-10-06: achicar lo que se baja; un lector nunca
 * baja las de los supervisores). Paneles.tsx muestra "Cargando…" mientras
 * tanto (precarga.tsx). Ordenativos tambien, desde el 2026-11-05: el celular
 * arranca sin procesar sus ~38 KB (la pestana, el asistente y las fotos) y la
 * prepara en un rato libre despues; el service worker la guarda igual, asi
 * que se abre enseguida y sin conexion.
 */

// Ordenativos, preparada en un rato libre despues de arrancar (precarga.tsx): al tocarla se abre enseguida.
const PestanaOrdenativos = precargada(() => import('../pestanas/ordenativos/PestanaOrdenativos').then((m) => m.PestanaOrdenativos));
const PestanaRutas = perezosa(() => import('../pestanas/rutas/PestanaRutas').then((m) => m.PestanaRutas));
const PestanaInformes = perezosa(() => import('../pestanas/informes/PestanaInformes').then((m) => m.PestanaInformes));
const PestanaAuditoria = perezosa(() => import('../pestanas/informes/PestanaAuditoria').then((m) => m.PestanaAuditoria));
const PestanaCargar = perezosa(() => import('../pestanas/cargar/PestanaCargar').then((m) => m.PestanaCargar));

export const paneles: Paneles = {
  mapa: () => <PestanaMapa />,
  rutas: () => <PestanaRutas />,
  consulta: () => <PestanaOrdenativos />,
  informes: () => <PestanaInformes />,
  auditoria: () => <PestanaAuditoria />,
  cargar: () => <PestanaCargar />,
};
