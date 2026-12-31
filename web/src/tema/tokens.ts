/*
 * Los colores, las alturas y las fuentes del diseno industrial aprobado (la
 * maqueta de la fase 3). Fondos grafito (oscuro) o gris claro (claro), un solo
 * color de acento para lo elegido y lo que se toca, y los colores fuertes solo
 * para lo que tiene significado (estados, niveles, ciclos), siempre con texto
 * o forma al lado. Se usan como variables CSS (--bg, --ac...) en toda la
 * pagina y para armar el tema de MUI.
 */

export type NombreTema = 'oscuro' | 'claro';

export interface Colores {
  /** Fondo de la pagina. */
  bg: string;
  /** Superficies: barras y paneles, encabezados y campos, lo resaltado. */
  s1: string;
  s2: string;
  s3: string;
  /** Bordes: finos y marcados. */
  bd: string;
  bd2: string;
  /** Texto, texto secundario y apagado (etiquetas). */
  tx: string;
  tx2: string;
  ap: string;
  /** Acento (lo elegido y lo que se toca), su fondo, su linea y el texto sobre el. */
  ac: string;
  acbg: string;
  acln: string;
  sobreac: string;
  /**
   * El texto seleccionado (el usuario, 2026-11-16: "que se marque en blanco o transparente cuando seleccionamos
   * texto"; con el fondo del acento al 10-14 % casi no se veia): blanco transparente en el oscuro y, en el claro (blanco
   * sobre blanco no se veria), el celeste transparente mas marcado.
   */
  selec: string;
  /** Estados, con su fondo suave: completado, en curso, pendiente, alarma y otro. */
  ok: string;
  okbg: string;
  run: string;
  runbg: string;
  todo: string;
  todobg: string;
  mal: string;
  malbg: string;
  neu: string;
  neubg: string;
  /** Filas: alternada, al pasar el mouse y elegida. */
  alt: string;
  hov: string;
  sel: string;
  /** Fondo de los campos. */
  campo: string;
  /** Velo debajo de una hoja y sombra de lo que flota. */
  velo: string;
  som: string;
  /** Los colores del logo (armazon/Marca.tsx): el alfiler y su punto. */
  logo: string;
  logo2: string;
  /** La barra de arriba (PC y celular) y su borde: en el claro, celeste (el usuario, 2026-10-15: "más celeste y blanco"). */
  barra: string;
  barrabd: string;
}

export const TEMAS: Record<NombreTema, Colores> = {
  oscuro: {
    bg: '#0b0f14', s1: '#11161d', s2: '#171e27', s3: '#1f2833',
    bd: '#222c38', bd2: '#33404e',
    tx: '#dde3ea', tx2: '#a8b2be', ap: '#7d8997',
    ac: '#3ab4de', acbg: 'rgba(58, 180, 222, 0.14)', acln: 'rgba(58, 180, 222, 0.55)', sobreac: '#051118', selec: 'rgba(255, 255, 255, 0.3)',
    ok: '#3fb950', okbg: 'rgba(63, 185, 80, 0.14)',
    run: '#d4a017', runbg: 'rgba(212, 160, 23, 0.16)',
    todo: '#8391f5', todobg: 'rgba(131, 145, 245, 0.16)',
    mal: '#f0605d', malbg: 'rgba(240, 96, 93, 0.14)',
    neu: '#8b949e', neubg: 'rgba(139, 148, 158, 0.14)',
    alt: '#0e131a', hov: '#18212b', sel: '#0f2d40', campo: '#0b0f14',
    velo: 'rgba(3, 6, 10, 0.55)', som: '0 12px 32px rgba(0, 0, 0, 0.5)',
    logo: '#eef2f6', logo2: '#7dc2d8',
    barra: '#11161d', barrabd: '#222c38',
  },
  // Celeste y blanco (el usuario, 2026-10-15): fondo blanco celeste, paneles blancos, bordes y lo elegido celestes, la
  // barra de arriba celeste claro, el acento un celeste fuerte que se lee sobre blanco (5,2:1) y el texto azul marino.
  claro: {
    bg: '#eef6fb', s1: '#ffffff', s2: '#f5fafd', s3: '#dcedf8',
    bd: '#d3e6f2', bd2: '#9fc6de',
    tx: '#0f2236', tx2: '#2c4762', ap: '#4f6a84',
    // El acento, apenas mas oscuro desde 2026-11-04 (era #0878b0): asi pasa 4,5:1 tambien sobre el fondo celeste (4,8).
    ac: '#0773a9', acbg: 'rgba(7, 115, 169, 0.10)', acln: 'rgba(7, 115, 169, 0.45)', sobreac: '#ffffff', selec: 'rgba(7, 115, 169, 0.28)',
    // Fondos solidos: los transparentes se mezclaban con el fondo celeste (el ambar del Procedimiento quedaba gris).
    ok: '#1a7f37', okbg: '#e4f4e8',
    run: '#8f5f00', runbg: '#fbf1d9',
    todo: '#4450d6', todobg: '#e9ebfb',
    mal: '#c62828', malbg: '#fbe9e8',
    neu: '#6e7781', neubg: '#eceff2',
    alt: '#f7fbfe', hov: '#eaf5fc', sel: '#cfe8f7', campo: '#ffffff',
    velo: 'rgba(15, 34, 54, 0.32)', som: '0 12px 32px rgba(8, 70, 110, 0.16)',
    logo: '#2a295d', logo2: '#2f9ad3',
    barra: '#dbeffb', barrabd: '#a7d2ec',
  },
};

/**
 * Alturas: filas y controles compactos en la PC (lo aprobado en la maqueta) y
 * de al menos 44 px para el dedo en el celular.
 */
export interface Alturas {
  fila: string;
  ctl: string;
  chip: string;
  /** Letra de las tablas. */
  fs: string;
}

export const ALTURAS: Record<'pc' | 'celular', Alturas> = {
  pc: { fila: '26px', ctl: '28px', chip: '22px', fs: '12.5px' },
  celular: { fila: '44px', ctl: '44px', chip: '36px', fs: '14px' },
};

/** Las fuentes del sistema (sin fuentes web): Segoe UI en Windows, Roboto en Android. */
export const FUENTES = {
  sans: "'Segoe UI', system-ui, -apple-system, Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: "ui-monospace, 'Cascadia Mono', 'Segoe UI Mono', Consolas, monospace",
};

/** Las variables CSS de un tema, para la raiz de la pagina. */
export function variablesCss(tema: NombreTema, celular: boolean): Record<string, string> {
  // En el celular, con el oscuro, los textos secundarios mas claros: se usa en la calle, al sol (el usuario, 2026-10-15).
  const sol = celular && tema === 'oscuro' ? { tx2: '#bcc6d1', ap: '#97a3b0' } : {};
  const todo: Record<string, string> = { ...TEMAS[tema], ...sol, ...ALTURAS[celular ? 'celular' : 'pc'], ...FUENTES };
  return Object.fromEntries(Object.entries(todo).map(([k, v]) => [`--${k}`, v]));
}

/** Tono de un estado o nivel: el color que lo acompana. */
export type Tono = 'ok' | 'run' | 'todo' | 'mal' | 'neu';

/**
 * Colores sobre el fondo claro del mapa (Esri): son los mismos con los dos
 * temas, porque el mapa es claro en los dos.
 */
export const COLORES_MAPA = {
  ok: '#1f8a3d',
  run: '#c98a00',
  naranja: '#e0701f',
  mal: '#c62828',
  todo: '#4450d6',
  otro: '#6e7781',
  acento: '#0a7fb0',
  /** El punto pegado en el buscador: violeta, que no es de ningun estado ni ciclo (no se confunde con un medidor). */
  punto: '#7b3fe4',
};
