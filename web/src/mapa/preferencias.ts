import type { TipoDeMapa } from './proyeccion';

/*
 * Lo que el mapa recuerda en el navegador (la misma clave y forma de la
 * version anterior, visualizador.mapa): el tipo de mapa, las etiquetas del
 * satelite, "sin fondo", de que color van las zonas y donde estaba el mapa
 * principal. Lo comparten el mapa grande y los chicos de las fichas (si el
 * fondo esta apagado, los chicos no piden mosaicos).
 */

export type ModoColor = 'ciclo' | 'avance' | 'lector';

export interface Vista {
  lat: number;
  lng: number;
  /** Nivel de zoom, admite fracciones. */
  z: number;
}

export interface PreferenciasMapa {
  tipo: TipoDeMapa;
  etiquetas: boolean;
  sinFondo: boolean;
  color: ModoColor;
  vista: Vista | null;
}

const CLAVE = 'visualizador.mapa';

let prefs: PreferenciasMapa | null = null;

export function preferencias(): PreferenciasMapa {
  if (prefs) return prefs;
  prefs = { tipo: 'mapa', etiquetas: true, sinFondo: false, color: 'ciclo', vista: null };
  try {
    const raw = localStorage.getItem(CLAVE);
    if (raw) {
      const p = JSON.parse(raw) as { mapType?: TipoDeMapa; labels?: boolean; noTiles?: boolean; basemap?: string; view?: Vista; color?: ModoColor };
      if (p.color === 'ciclo' || p.color === 'avance' || p.color === 'lector') prefs.color = p.color;
      if (p.mapType === 'mapa' || p.mapType === 'satelite') prefs.tipo = p.mapType;
      else if (p.basemap === 'satelite') prefs.tipo = 'satelite'; // preferencias de una version vieja
      if (typeof p.labels === 'boolean') prefs.etiquetas = p.labels;
      prefs.sinFondo = p.noTiles === true || p.basemap === 'ninguno';
      if (p.view && [p.view.lat, p.view.lng, p.view.z].every(Number.isFinite)) prefs.vista = p.view;
    }
  } catch {
    /* sin almacenamiento local: se usan los valores por defecto */
  }
  return prefs;
}

function guardar(): void {
  const p = preferencias();
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ mapType: p.tipo, labels: p.etiquetas, noTiles: p.sinFondo, view: p.vista, color: p.color }));
  } catch {
    /* no se pudo guardar: no es grave */
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** Cambia y guarda (un rato despues: mientras se arrastra el mapa no se escribe a cada paso). */
export function guardarPreferencias(cambios: Partial<PreferenciasMapa>): void {
  Object.assign(preferencias(), cambios);
  clearTimeout(timer);
  timer = setTimeout(guardar, 400);
}

/** Al cerrar la sesion: donde estaba el mapa no queda guardado (el tipo de mapa y lo demas, si). */
export function olvidarVista(): void {
  preferencias().vista = null;
  guardar();
}
