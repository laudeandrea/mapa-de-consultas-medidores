// El formato de datos que lee la pagina publicada (el consejo de revision,
// 2026-11-21; la regla en shared/src/reglas/formato.ts): `publicar` lo
// consulta antes de subir y se niega si la pagina es mas vieja que los datos,
// en vez de depender de acordarse de "primero desplegar la pagina".
//
// Lo dice config-web.json de la pagina publicada (lo escribe el armado de la
// pagina, web/vite.config.ts). Es Firebase Hosting del proyecto del usuario: no
// toca a la distribuidora.

import { formatoDe, paginaLee } from '@visualizador/shared/reglas/formato';

type Pedir = (url: string, init?: RequestInit) => Promise<Response>;

/** El formato que lee la pagina publicada del proyecto, o un texto con por que no se pudo saber. */
export async function formatoDeLaPagina(proyecto: string, pedir: Pedir = fetch): Promise<number | string> {
  const url = `https://${proyecto}.web.app/config-web.json`;
  try {
    // Node no guarda nada en cache: siempre la version publicada ahora.
    const res = await pedir(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return `${url} respondio ${res.status}`;
    return formatoDe((await res.json()) as { formato?: unknown });
  } catch (err) {
    return `no se pudo leer ${url} (${(err as Error).message})`;
  }
}

/**
 * Si se puede publicar datos del formato `datos` con la pagina publicada: null
 * si si, o el motivo para no subir nada. Si no se pudo saber cual es la pagina
 * publicada, tampoco se publica (mejor esperar que romperle la pagina a todos).
 */
export async function controlarPagina(proyecto: string, datos: number, pedir: Pedir = fetch): Promise<string | null> {
  const pagina = await formatoDeLaPagina(proyecto, pedir);
  if (typeof pagina === 'string') return `No se pudo saber que version de la pagina esta publicada: ${pagina}. Revisa la conexion y volve a intentar.`;
  if (paginaLee(pagina, datos)) return null;
  return (
    `La pagina publicada lee datos del formato ${pagina} y estos son del formato ${datos}: ` +
    'si se publicaran, la pagina de todos dejaria de andar. Primero  npm run web:desplegar , despues publicar.'
  );
}
