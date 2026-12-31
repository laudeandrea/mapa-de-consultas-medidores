// equipos.ts
//
// El equipo de una entrada del registro de accesos, en pocas palabras, para
// npm run usuario -- --accesos (el usuario, 2026-11-17: ver si una cuenta se
// usa desde varios equipos). Del navegador (userAgent) se toman el nombre, el
// sistema y, si viene, el modelo del celular; la version del navegador no,
// asi una actualizacion no cuenta como otro equipo. Chrome en Android manda
// casi siempre "Android 10; K" (oculta el modelo): ahi distinguen la pantalla
// y el idioma. Las entradas de antes (sin navegador) dicen solo celular o PC.

/** El nombre del navegador. */
function navegadorDe(ua: string): string {
  if (/SamsungBrowser\//.test(ua)) return 'Samsung Internet';
  if (/EdgA?\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox';
  if (/CriOS\/|Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'Otro navegador';
}

/** El sistema (y el modelo del celular, si el navegador lo dice). */
function sistemaDe(ua: string): string {
  const android = /Android ([\d.]+)(?:; ([^;)]+))?/.exec(ua);
  if (android) {
    const modelo = (android[2] ?? '').replace(/ Build\/.*/, '').trim();
    return modelo && modelo !== 'K' ? `Android ${android[1]} (${modelo})` : `Android ${android[1]}`;
  }
  const ios = /(iPhone|iPad)[^)]*OS (\d+)/.exec(ua);
  if (ios) return `${ios[1]} iOS ${ios[2]}`;
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Windows NT/.test(ua)) return 'Windows';
  if (/Mac OS X/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Linux';
  return 'otro sistema';
}

/** "Chrome · Android 10 · 412x915 · es-AR" (o "celular, sin detalle" en una entrada de antes). */
export function equipoDe(e: { dispositivo?: unknown; navegador?: unknown; pantalla?: unknown; idioma?: unknown }): string {
  const ua = typeof e.navegador === 'string' ? e.navegador : '';
  if (!ua) return `${String(e.dispositivo ?? '') || 'equipo'}, sin detalle`;
  return [navegadorDe(ua), sistemaDe(ua), e.pantalla, e.idioma].filter((x) => typeof x === 'string' && x).join(' · ');
}

/** Si la entrada trae el detalle del equipo (las de antes del 2026-11-17, no). */
export const conDetalle = (e: { dispositivo?: unknown; navegador?: unknown }): boolean => typeof e.navegador === 'string' && e.navegador !== '';
