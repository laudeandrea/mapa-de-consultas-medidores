import type { Area, Meta, PointsResponse, QuerySpec } from '@visualizador/shared/contrato';
import { esCancelado, pedir } from '../api/api';
import { colorDeCiclo, PALETA } from '../lib/ciclos';
import { tonoDe } from '../lib/estados';
import { consejoCoordenadas, textoDePunto } from '../lib/coordenadas';
import { conPausa, fmt, lugarDe, mismoLugar, nombrePropio } from '../lib/formato';
import { COLORES_MAPA, FUENTES } from '../tema/tokens';
import type { GruposPuntos } from '../pestanas/mapa/vistas';
import { cercanosEscalonados, distancia } from './cercanos';
import { ciclo, el, estado, icono, vaciar } from './dom';
import { guardarPreferencias, preferencias } from './preferencias';
import type { ModoColor, Vista } from './preferencias';
import { desproyectar, MAX_Z, metrosPorPixel, MIN_Z, proyectar, rgba, TILE, TIPOS, unirBbox } from './proyeccion';
import type { Bbox, CapaDeMosaicos } from './proyeccion';

/*
 * El mapa (como src/client/mapview.ts, con los controles del diseno nuevo): se
 * arrastra para mover, la rueda acerca y aleja, doble clic acerca, las
 * flechas y +/- del teclado tambien, y con dos dedos se pellizca. Arriba a la
 * izquierda el tipo de mapa (Mapa | Satelite, con "Sin fondo" y las
 * etiquetas), arriba a la derecha pantalla completa, abajo a la derecha mi
 * ubicacion, ver todo y el zoom, abajo a la izquierda la leyenda y en la
 * franja de abajo cuantos medidores hay en pantalla, los que no tienen
 * ubicacion, los creditos y la escala. Al mover el mapa aparece "Buscar en
 * esta zona".
 *
 * Cada ruta se ve como una zona pintada con el color de su ciclo (o, eligiendo
 * en la leyenda, por su avance o por su lector), con el ciclo y la ruta
 * escritos adentro cuando entran. La forma es la del mapa de zonas de la
 * empresa (npm run zonas); si la ruta no esta ahi, el contorno de las
 * coordenadas de sus medidores. De cerca, encima de las zonas, cada medidor
 * es un alfiler (o un punto, si son muchos) del color del estado de la ruta;
 * en Reincidentes, de cuantas visitas tuvo sin lectura. Un clic en un
 * medidor abre su ventanita; en una zona, la ficha de la ruta.
 *
 * Se dibuja fuera de React: un lienzo, los mosaicos y unos pocos botones que
 * cambian a cada movimiento. Cada lugar que muestra un mapa tiene el suyo.
 */

interface MosaicoImg extends HTMLImageElement {
  _l: number;
  _z: number;
  _x: number;
  _y: number;
  /** Ya se volvio a pedir una vez despues de fallar. */
  _reintento?: boolean;
  /** Lo ultimo que se le puso (transform y capa): si no cambia, no se vuelve a escribir. */
  _t?: string;
  _zi?: string;
}

/**
 * Hasta cuantos niveles de zoom de diferencia se deja un mosaico viejo debajo
 * mientras llega el del zoom actual (antes 2: en un salto mas grande, como el
 * de "Ver en el mapa", la pantalla quedaba vacia hasta que cargaban).
 */
const NIVELES_DE_RESPALDO = 4;

/** Medidores en las mismas coordenadas (por ejemplo, un edificio). */
interface Lugar {
  lat: number;
  lng: number;
  /** Donde cae en el mundo a zoom 0 (proyectar(lat, lng, 0)): en cada cuadro solo se escala y se corre. */
  wx: number;
  wy: number;
  filas: number[];
  /** Indice de la categoria de color (estado), o -1. */
  cat: number;
}

/** Zona de una ruta, lista para dibujar. */
interface Zona {
  ruta: string;
  ciclo: string;
  cantidad: number;
  /** Valores mas frecuentes (zona, localidad...), por nombre de columna. */
  info: Record<string, string>;
  /** Contornos [lat, lng, ...]: del mapa de zonas o de las lecturas. */
  anillos: number[][];
  origen: 'mapa' | 'lecturas';
  /** Con forma del mapa: proporcion de sus medidores que caen adentro. */
  adentro: number | null;
  bbox: Bbox;
  centro: { lat: number; lng: number };
  color: string;
  /**
   * Los contornos ya proyectados al mundo a zoom 0 ([x, y, ...]): la cuenta
   * con logaritmos y tangentes se hace una vez al cargar las zonas, no en cada
   * cuadro (eran 40 mil por cuadro al arrastrar el mapa de lejos).
   */
  mundo: Float64Array[];
  /** Los contornos en pixeles de la ultima pasada (se reusan) y cuantos valores de cada uno valen. */
  pantalla: Float64Array[];
  largos: number[];
  /** El rectangulo de la zona y su centro (el del rotulo), en el mundo a zoom 0. */
  caja0: { x0: number; y0: number; x1: number; y1: number };
  centro0: { x: number; y: number };
}

interface Toque {
  lugar: Lugar;
  x: number;
  y: number;
  alfiler: boolean;
}

/**
 * Lo elegido en el mapa: un medidor (o varios en el mismo lugar), una zona o
 * el punto pegado en el buscador (`punto`: su ventanita dice en que ruta cae y
 * que medidores tiene cerca).
 */
interface Elegido {
  lat: number;
  lng: number;
  filas: number[];
  zona?: Zona;
  punto?: true;
}

/**
 * Zona dibujada en la ultima pasada: sus contornos en pixeles quedan en
 * `zona.pantalla` (y `zona.largos`), y aca el rectangulo que ocupan.
 */
interface ZonaDibujada {
  zona: Zona;
  tamano: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OpcionesMapa {
  meta: Meta;
  /** La consulta de los medidores del mapa (con la vista, si hay). */
  consulta: () => QuerySpec;
  /** Hay busqueda, filtros o una vista: solo las rutas con resultados van con color. */
  conFiltro: () => boolean;
  /** La busqueda o los filtros apuntan a rutas puntuales: `ruta:...` o el filtro de ruta. */
  consultaDeRuta: () => boolean;
  /** El buscador tiene solo un numero entero de 6 cifras o mas (se busca exacto). */
  numeroSolo: () => string | null;
  /** Los colores de los alfileres segun la vista (Reincidentes), si los hay. */
  grupos?: () => GruposPuntos | null;
  /** Recordar donde quedo el mapa (el mapa principal). */
  guardarVista?: boolean;
  alAbrirFila: (rowId: number, values: string[]) => void;
  /** "Ver medidores en la lista" de la ventanita de una zona. */
  alVerRutaEnLista: (ruta: string) => void;
  /** Clic en una zona: la ficha de la ruta. */
  alTocarZona: (ruta: string) => void;
  /** El pie "N sin ubicacion": verlos en la lista. */
  alSinUbicacion?: () => void;
  /**
   * Sin la Lista (un lector, el usuario 2026-11-05): el pie "N sin ubicacion" no va
   * y la ventanita de una zona ofrece sus medidores en la ficha de la ruta.
   */
  sinLista?: () => boolean;
  /** "Buscar en esta zona": la vista pasa a ser un filtro de latitud y longitud. */
  alFiltrarZona?: (b: Bbox) => void;
  avisar: (texto: string, error?: boolean) => void;
  esMovil: () => boolean;
  /**
   * La leyenda desplegada o no, si el usuario la eligio (se recuerda); null o sin esto: abierta en la PC y cerrada
   * en el celular. alCambiarLeyenda guarda lo que eligio al tocar su titulo.
   */
  leyendaAbierta?: () => boolean | null;
  alCambiarLeyenda?: (abierta: boolean) => void;
  /**
   * Sin ningun resultado (ni en pantalla ni fuera), un cartel lo dice con lo buscado y un boton para borrarlo
   * (el usuario, 2026-11-11: "muy amigable"; antes solo decia "0 en pantalla" y el mapa quedaba gris).
   */
  textoBuscado?: () => string;
  alQuitarBusqueda?: () => void;
  /** "Medidores cerca" de la ventanita del punto pegado: la lista de los de alrededor, con su distancia. */
  alVerCercanos?: (lat: number, lng: number) => void;
}

/** Por debajo de esta cantidad en pantalla se dibuja cada medidor. */
const LIMITE_PUNTOS = 4000;
/** Con hasta esta cantidad de lugares se dibujan alfileres; con mas, puntos. */
const LIMITE_ALFILERES = 300;

/** El pie del mapa: "1 medidor en pantalla", "12 medidores en pantalla" (en el celular, solo "12 en pantalla"). */
const enPantalla = (n: number, movil: boolean): string => `${fmt(n)} ${movil ? 'en pantalla' : n === 1 ? 'medidor en pantalla' : 'medidores en pantalla'}`;
/** Columnas que se piden de cada ruta para la zona. */
const COLS_ZONA = ['ciclo', 'zona', 'localidad', 'partido', 'lector', 'estado_ruta'];
/** Alfiler chico (medidores) y grande (el elegido): radio de la cabeza y altura hasta su centro. */
const ALFILER = { r: 8, h: 21 };
const ALFILER_GRANDE = { r: 12, h: 29 };
const ROJO = { fill: COLORES_MAPA.mal, dark: rgba(COLORES_MAPA.mal, 1, -0.4) };
const PUNTO = { fill: COLORES_MAPA.punto, dark: rgba(COLORES_MAPA.punto, 1, -0.4) };
const GRIS = '#80868b';
const LETRA = `${FUENTES.sans}`;

/** Los tramos del avance de una ruta, con su color (de lo completo a lo que no empezo). */
const AVANCE: Array<{ nombre: string; color: string; hasta: number }> = [
  { nombre: 'Completa', color: COLORES_MAPA.ok, hasta: 1 },
  { nombre: 'Más de la mitad', color: COLORES_MAPA.run, hasta: 0.5 },
  { nombre: 'Menos de la mitad', color: COLORES_MAPA.naranja, hasta: 0.000001 },
  { nombre: 'Sin empezar', color: COLORES_MAPA.mal, hasta: 0 },
];

const PINTURA_TONO: Record<string, string> = { ok: COLORES_MAPA.ok, run: COLORES_MAPA.run, todo: COLORES_MAPA.todo, mal: COLORES_MAPA.mal, neu: COLORES_MAPA.otro };

/** Los colores de un estado sobre el mapa (relleno y borde). */
export function pinturaDeEstado(valor: string): { fill: string; dark: string } {
  const fill = PINTURA_TONO[tonoDe(valor)] ?? COLORES_MAPA.otro;
  return { fill, dark: rgba(fill, 1, -0.4) };
}

export class MapaVivo {
  private readonly o: OpcionesMapa;
  private readonly host: HTMLElement;
  private wrap!: HTMLElement;
  private cajasDeMosaicos: HTMLElement[] = [];
  private lienzo!: HTMLCanvasElement;
  private leyenda!: HTMLElement;
  /** El cartel de "no se encontro" (pintarVacio). */
  private vacio!: HTMLElement;
  private pieInfo!: HTMLElement;
  private pieSin!: HTMLElement;
  private pieCreditos!: HTMLElement;
  private escalaTexto!: HTMLElement;
  private escalaBarra!: HTMLElement;
  private cartel!: HTMLElement;
  private ventanita!: HTMLElement;
  private ventTitulo!: HTMLElement;
  private ventCuerpo!: HTMLElement;
  private botonZona!: HTMLElement;
  private botonPantalla!: HTMLElement;
  private botonYo: HTMLElement | null = null;
  private botonesTipo: HTMLElement[] = [];
  private chkEtiquetas!: HTMLInputElement;
  private chkSinFondo!: HTMLInputElement;
  private armado = false;

  private vista: Vista | null = null;
  /** Donde esta quien mira el mapa (boton Mi ubicacion) y con que precision, en metros. */
  private yo: { lat: number; lng: number; precision: number } | null = null;
  private vigilando = 0;
  private control: AbortController | null = null;
  /** Medidores en pantalla: cada uno (si son pocos) o solo la cantidad; `pinturas`, el color de cada categoria. */
  private datos:
    | { tipo: 'puntos'; lugares: Lugar[]; categorias: string[]; pinturas: Array<{ fill: string; dark: string }>; cantidad: number; grupos: GruposPuntos | null }
    | { tipo: 'muchos'; cantidad: number }
    | null = null;
  /** Medidores leidos de cada ruta (para colorear por avance); se piden una vez. */
  private leidos: Map<string, number> | null = null;
  private leidosPromesa: Promise<void> | null = null;
  /** Color de cada lector: los que tienen mas rutas, los primeros de la paleta. */
  private colorLector: Map<string, string> | null = null;
  /** Medidores de la consulta sin coordenadas: el pie del mapa los ofrece en la lista. */
  private faltan = 0;
  /** La consulta no tiene ningun medidor (ni en pantalla, ni fuera, ni sin ubicacion): el cartel lo dice. */
  private sinResultados = false;
  /** Zonas de todas las rutas: el fondo del mapa, igual con o sin busqueda. Se piden una vez. */
  private zonas: Zona[] = [];
  /** Las mismas, de la mas grande a la mas chica (el orden en que se dibujan: las chicas quedan arriba). */
  private zonasPorTamano: Zona[] = [];
  private zonasPromesa: Promise<void> | null = null;
  /** Con busqueda o filtros: las rutas del resultado, las unicas que van con color. */
  private rutasConResultados: Set<string> | null = null;
  private claveResultados = '';
  private controlResultados: AbortController | null = null;
  private promesaResultados: Promise<void> = Promise.resolve();
  /** Lo que se dibujo en la ultima pasada, para saber que hay bajo el mouse. */
  private dibujados: Toque[] = [];
  private zonasDibujadas: ZonaDibujada[] = [];
  /**
   * Las zonas ya dibujadas, en un lienzo aparte del tamano del mapa: con que
   * se dibujaron (`clave`: zoom, colores, elegida...) y donde estaba el mapa
   * (`ox`, `oy`). Ver dibujarZonas.
   */
  private capaZonas: { lienzo: HTMLCanvasElement; clave: string; ox: number; oy: number } | null = null;
  private zonaBajoElMouse: Zona | null = null;
  /**
   * Lo elegido: un medidor (lleva el alfiler grande y, si tiene filas, la
   * ventanita) o una zona (se remarca).
   */
  private elegido: Elegido | null = null;
  private abrirAlMostrar = false;
  /**
   * El punto pegado en el buscador (el usuario, 2026-12-18): su alfiler violeta queda mientras siga en el buscador,
   * aunque se toque otra cosa del mapa; tocandolo vuelve su ventanita.
   */
  private punto: { lat: number; lng: number } | null = null;
  /**
   * Buscando una ruta, sus medidores no se dibujan hasta entrar en ella (el
   * usuario, 2026-10-10: "solo se centre en el mapa la ruta misma... los
   * medidores solo deben aparecer cuando se clickee sobre la ruta"): la ruta
   * en la que se entro (tocando su zona o abriendo su ficha) y para que
   * consulta vale; con `clave` null, para la proxima (la de "Ver en el mapa",
   * que pone el filtro despues). Otra busqueda la olvida.
   */
  private rutaAbierta: { ruta: string; clave: string | null } | null = null;
  /**
   * El recorrido de la ruta abierta en su ficha (el usuario, 2026-10-10): sus
   * medidores en el orden de lectura, unidos por una linea, y de cerca, al
   * lado de cada uno, su secuencia.
   */
  private recorrido: Array<{ lat: number; lng: number; orden: string; wx: number; wy: number }> | null = null;
  /** Consulta que se encuadro por ultima vez: si cambia, se vuelve a encuadrar. */
  private claveEncuadrada = '';
  private hayQueEncuadrar = true;
  private tamano = { w: 0, h: 0 };
  /** Hay que volver a medir el mapa (cambio de tamano): si no, cada cuadro usa la medida guardada. */
  private medir = true;
  /** Donde esta el mapa en la pantalla, para los dedos y el mouse (se vuelve a medir al apoyar el dedo). */
  private caja: DOMRect | null = null;
  /** El centro de la vista en pixeles del mundo, para no proyectarlo de nuevo con cada punto. */
  private centroVista = { lat: Number.NaN, lng: Number.NaN, z: Number.NaN, x: 0, y: 0 };
  private readonly mosaicos = new Map<string, MosaicoImg>();
  private readonly filasGuardadas = new Map<number, string[]>();
  private animacion = 0;
  private ultimaRueda = 0;
  private dibujoPendiente = false;
  private observador: ResizeObserver | null = null;
  private readonly alCambiarPantallaCompleta = (): void => {
    const on = document.fullscreenElement === this.wrap;
    vaciar(this.botonPantalla);
    this.botonPantalla.appendChild(icono(on ? 'cerrar' : 'pantalla', 18));
    this.botonPantalla.title = on ? 'Salir de pantalla completa' : 'Pantalla completa';
    this.botonPantalla.setAttribute('aria-label', this.botonPantalla.title);
  };
  private readonly cargarEnUnRato = conPausa(() => {
    if (this.o.guardarVista && this.vista) guardarPreferencias({ vista: this.vista });
    void this.cargarDatos();
  }, 180);

  constructor(host: HTMLElement, o: OpcionesMapa) {
    this.host = host;
    this.o = o;
    const p = preferencias();
    if (o.guardarVista && p.vista) {
      this.vista = p.vista;
      this.hayQueEncuadrar = false;
      this.claveEncuadrada = this.claveConsulta();
    }
    this.armar();
  }

  // ------------------------------------------------------------ preparacion

  private tieneColumna(nombre: string): boolean {
    return this.o.meta.columns.some((c) => c.name === nombre);
  }

  private claveConsulta(): string {
    return JSON.stringify({ ...this.o.consulta(), sort: [] });
  }

  private armar(): void {
    if (this.armado) return;
    this.armado = true;
    vaciar(this.host);
    if (!this.o.meta.lat || !this.o.meta.lng) {
      this.host.appendChild(el('div.mapa-sin-coordenadas', null, 'El archivo no tiene columnas de latitud y longitud reconocibles.'));
      return;
    }
    const capaMosaicos = el('div.mapa-mosaicos');
    this.cajasDeMosaicos = [0, 1, 2].map(() => capaMosaicos.appendChild(el('div.mapa-capa')));
    this.lienzo = el('canvas.mapa-lienzo') as HTMLCanvasElement;
    this.cartel = el('div.mapa-cartel', { role: 'tooltip', hidden: true });

    // --- tipo de mapa, con su menu al pasar el mouse (o al tocarlo) ---
    this.chkEtiquetas = el('input', { type: 'checkbox' }) as HTMLInputElement;
    this.chkSinFondo = el('input', { type: 'checkbox' }) as HTMLInputElement;
    this.chkEtiquetas.addEventListener('change', () => {
      guardarPreferencias({ etiquetas: this.chkEtiquetas.checked, tipo: 'satelite', sinFondo: false });
      this.aplicarFondo();
    });
    this.chkSinFondo.addEventListener('change', () => {
      guardarPreferencias({ sinFondo: this.chkSinFondo.checked, tipo: 'mapa' });
      this.aplicarFondo();
    });
    const itemTipo = (t: 'mapa' | 'satelite', texto: string, menu: HTMLElement): HTMLElement => {
      const b = el('button.mapa-tipo-boton', { type: 'button', 'data-t': t }, texto);
      b.addEventListener('click', () => {
        guardarPreferencias({ tipo: t, sinFondo: false });
        this.aplicarFondo();
      });
      this.botonesTipo.push(b);
      return el('div.mapa-tipo', null, b, el('div.mapa-tipo-menu', null, menu));
    };
    const tipos = el(
      'div.mapa-tipos',
      { role: 'group', 'aria-label': 'Tipo de mapa' },
      // "Calles", no "Mapa": arriba ya esta "Mapa | Lista" (dos botones Mapa juntos confundian; 2026-11-11).
      itemTipo('mapa', 'Calles', el('label', { title: 'No descarga el fondo: ningún pedido sale a internet' }, this.chkSinFondo, 'Sin fondo')),
      itemTipo('satelite', 'Satélite', el('label', null, this.chkEtiquetas, 'Etiquetas')),
    );

    // --- pantalla completa ---
    // Sin el boton donde el navegador no la tiene (el iPhone: el toque no hacia nada; revision de compatibilidad, 2026-11-26).
    this.botonPantalla = el(
      'button.mapa-boton.mapa-pantalla',
      { type: 'button', title: 'Pantalla completa', 'aria-label': 'Pantalla completa', hidden: !document.fullscreenEnabled },
      icono('pantalla', 18),
    );
    this.botonPantalla.addEventListener('click', () => {
      if (document.fullscreenElement === this.wrap) void document.exitFullscreen();
      else void this.wrap.requestFullscreen?.().catch(() => this.o.avisar('El navegador no permitió la pantalla completa.', true));
    });
    document.addEventListener('fullscreenchange', this.alCambiarPantallaCompleta);

    // --- "Buscar en esta zona", aparece al mover el mapa ---
    this.botonZona = el(
      'button.mapa-zona',
      { type: 'button', title: 'Deja solo los medidores de la zona que se ve (filtro de latitud y longitud)', hidden: true },
      icono('buscar', 16),
      'Buscar en esta zona',
    );
    this.botonZona.addEventListener('click', () => this.filtrarZona());

    // --- "No se encontro": arriba, al centro, con un boton para borrar la busqueda ---
    this.vacio = el('div.mapa-vacio', { role: 'status', hidden: true });
    this.vacio.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    // --- abajo a la derecha: mi ubicacion, ver todo y zoom ---
    const boton = (nombre: Parameters<typeof icono>[0], titulo: string, fn: () => void): HTMLElement => {
      const b = el('button.mapa-boton', { type: 'button', title: titulo, 'aria-label': titulo }, icono(nombre, 18));
      b.addEventListener('click', fn);
      return b;
    };
    const conUbicacion = 'geolocation' in navigator && window.isSecureContext;
    if (conUbicacion) {
      this.botonYo = boton('ubicar', 'Mi ubicación', () => {
        this.ubicarme().catch((err: unknown) => this.o.avisar((err as Error).message, true));
      });
      this.botonYo.classList.add('mapa-yo');
    }
    const controles = el(
      'div.mapa-controles',
      null,
      this.botonYo,
      boton('encuadrar', 'Ver todos los medidores', () => {
        this.hayQueEncuadrar = true;
        this.cerrarVentanita();
        void this.actualizar();
      }),
      boton('sumar', 'Acercar', () => {
        this.animarZoom(+1);
        this.seMovio();
      }),
      boton('restar', 'Alejar', () => {
        this.animarZoom(-1);
        this.seMovio();
      }),
    );
    // Acercar y Alejar: el celular acostado los esconde (mapa.css; con el dedo se acerca con dos dedos).
    for (const b of [...controles.children].slice(-2)) b.classList.add('mapa-zoom');

    // --- franja de abajo: cantidad en pantalla, sin ubicacion, creditos y escala ---
    this.pieInfo = el('span.mapa-pie-info');
    this.pieSin = el('button.mapa-pie-sin', { type: 'button', title: 'Los medidores sin coordenadas no se pueden dibujar: verlos en la lista', hidden: true });
    this.pieSin.addEventListener('click', () => this.o.alSinUbicacion?.());
    this.pieCreditos = el('span.mapa-pie-creditos');
    this.escalaTexto = el('span');
    this.escalaBarra = el('i');
    const pie = el('div.mapa-pie', null, this.pieInfo, this.pieSin, el('span.mapa-pie-espacio'), this.pieCreditos, el('span.mapa-escala', null, this.escalaTexto, this.escalaBarra));
    // La leyenda se despliega y se pliega tocando su titulo, en la PC y en el celular (selectorColor).
    this.leyenda = el('div.mapa-leyenda', { id: 'mapa-leyenda', hidden: true });

    // --- ventanita de informacion ---
    const cerrar = el('button.mapa-vent-cerrar', { type: 'button', title: 'Cerrar', 'aria-label': 'Cerrar' }, icono('cerrar', 16));
    cerrar.addEventListener('click', () => this.cerrarVentanita());
    this.ventTitulo = el('div.mapa-vent-titulo');
    this.ventCuerpo = el('div.mapa-vent-cuerpo');
    this.ventanita = el('div.mapa-vent', { role: 'dialog', hidden: true }, el('div.mapa-vent-cabeza', null, this.ventTitulo, cerrar), this.ventCuerpo);
    // Que arrastrar o hacer rueda sobre la ventanita no mueva el mapa.
    this.ventanita.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    this.ventanita.addEventListener('wheel', (ev) => ev.stopPropagation());

    this.wrap = el(
      'div.mapa',
      { tabindex: '0', 'aria-label': 'Mapa de medidores' },
      capaMosaicos,
      this.lienzo,
      tipos,
      this.botonPantalla,
      this.botonZona,
      controles,
      this.leyenda,
      this.vacio,
      pie,
      this.cartel,
      this.ventanita,
    );
    this.host.appendChild(this.wrap);

    this.aplicarFondo(false);
    this.prepararInteraccion();
    this.observador = new ResizeObserver(() => {
      // Cambio de tamano (girar el celular, abrir la ficha al costado): se vuelve a medir.
      this.medir = true;
      this.caja = null;
      this.dibujar();
      this.cargarEnUnRato();
    });
    this.observador.observe(this.wrap);
  }

  /** Suelta todo lo que quedo escuchando (al desmontar). */
  destruir(): void {
    this.observador?.disconnect();
    document.removeEventListener('fullscreenchange', this.alCambiarPantallaCompleta);
    if (this.vigilando) navigator.geolocation.clearWatch(this.vigilando);
    this.control?.abort();
    this.controlResultados?.abort();
    cancelAnimationFrame(this.animacion);
  }

  private capasActivas(): CapaDeMosaicos[] {
    const p = preferencias();
    if (p.sinFondo) return [];
    const t = TIPOS[p.tipo];
    return p.tipo === 'satelite' && p.etiquetas ? [t.base, ...t.etiquetas] : [t.base];
  }

  /** Aplica tipo de mapa, etiquetas y "sin fondo": botones, creditos y mosaicos. */
  private aplicarFondo(dibujar = true): void {
    const p = preferencias();
    for (const img of this.mosaicos.values()) img.remove();
    this.mosaicos.clear();
    for (const b of this.botonesTipo) b.classList.toggle('is-on', b.dataset['t'] === p.tipo);
    this.chkEtiquetas.checked = p.etiquetas;
    this.chkSinFondo.checked = p.sinFondo;
    this.wrap?.classList.toggle('is-sat', p.tipo === 'satelite' && !p.sinFondo);
    this.pieCreditos.textContent = p.sinFondo ? 'Sin fondo' : TIPOS[p.tipo].creditos;
    if (dibujar) this.dibujar();
  }

  // ------------------------------------------------------------------ vista

  private limitarZ(z: number): number {
    return Math.max(MIN_Z, Math.min(MAX_Z, z));
  }

  /** Rectangulo geografico que se ve en pantalla. */
  private bboxVisible(): Bbox | null {
    const v = this.vista;
    if (!v || this.tamano.w === 0) return null;
    const c = proyectar(v.lat, v.lng, v.z);
    const no = desproyectar(c.x - this.tamano.w / 2, c.y - this.tamano.h / 2, v.z);
    const se = desproyectar(c.x + this.tamano.w / 2, c.y + this.tamano.h / 2, v.z);
    return { minLat: se.lat, maxLat: no.lat, minLng: no.lng, maxLng: se.lng };
  }

  /** El centro de la vista en pixeles del mundo (proyectado una vez por vista, no con cada punto). */
  private centro(): { x: number; y: number } {
    const v = this.vista!;
    const c = this.centroVista;
    if (c.lat !== v.lat || c.lng !== v.lng || c.z !== v.z) {
      const p = proyectar(v.lat, v.lng, v.z);
      this.centroVista = { lat: v.lat, lng: v.lng, z: v.z, x: p.x, y: p.y };
    }
    return this.centroVista;
  }

  /**
   * Para pasar del mundo a zoom 0 (proyectar(lat, lng, 0)) a la pantalla: x * s - ox, y * s - oy. Asi los
   * puntos y las zonas, proyectados una vez, se ubican en cada cuadro sin volver a proyectarlos.
   */
  private escalaDelMundo(): { s: number; ox: number; oy: number } {
    const c = this.centro();
    return { s: 2 ** this.vista!.z, ox: c.x - this.tamano.w / 2, oy: c.y - this.tamano.h / 2 };
  }

  /** Pasa de lat/lng a pixeles de la pantalla, para la vista actual. */
  private aPantalla(lat: number, lng: number): { x: number; y: number } {
    const v = this.vista!;
    const c = this.centro();
    const p = proyectar(lat, lng, v.z);
    return { x: p.x - c.x + this.tamano.w / 2, y: p.y - c.y + this.tamano.h / 2 };
  }

  /** Pasa de pixeles de la pantalla a lat/lng, para la vista actual. */
  private aGeo(x: number, y: number): { lat: number; lng: number } {
    const v = this.vista!;
    const c = proyectar(v.lat, v.lng, v.z);
    return desproyectar(c.x + x - this.tamano.w / 2, c.y + y - this.tamano.h / 2, v.z);
  }

  /** Acerca o aleja manteniendo fijo el punto de la pantalla (ax, ay). */
  private zoomEn(nuevoZ: number, ax: number, ay: number): void {
    const v = this.vista;
    if (!v) return;
    const z = this.limitarZ(nuevoZ);
    const c = proyectar(v.lat, v.lng, v.z);
    const ancla = desproyectar(c.x + ax - this.tamano.w / 2, c.y + ay - this.tamano.h / 2, v.z);
    const p = proyectar(ancla.lat, ancla.lng, z);
    const nc = desproyectar(p.x - (ax - this.tamano.w / 2), p.y - (ay - this.tamano.h / 2), z);
    this.vista = { lat: nc.lat, lng: nc.lng, z };
  }

  /** Corre una animacion corta con aceleracion suave, como las de Google. */
  private animar(ms: number, paso: (e: number) => void): void {
    cancelAnimationFrame(this.animacion);
    const t0 = performance.now();
    const cuadro = (ahora: number): void => {
      const t = Math.min(1, (ahora - t0) / ms);
      paso(1 - (1 - t) ** 3);
      this.dibujar();
      if (t < 1) this.animacion = requestAnimationFrame(cuadro);
      else this.cargarEnUnRato();
    };
    this.animacion = requestAnimationFrame(cuadro);
  }

  private animarZoom(delta: number, ax = this.tamano.w / 2, ay = this.tamano.h / 2): void {
    if (!this.vista) return;
    const desde = this.vista.z;
    const hasta = this.limitarZ(Math.round(desde + delta));
    this.animar(200, (e) => this.zoomEn(desde + (hasta - desde) * e, ax, ay));
  }

  /** Desplaza el contenido del mapa (dx, dy) pixeles. */
  private animarPaneo(dx: number, dy: number): void {
    if (!this.vista) return;
    const { z } = this.vista;
    const c = proyectar(this.vista.lat, this.vista.lng, z);
    this.animar(250, (e) => {
      const nc = desproyectar(c.x - dx * e, c.y - dy * e, z);
      this.vista = { lat: nc.lat, lng: nc.lng, z };
    });
  }

  /** Encuadra un rectangulo geografico en la pantalla. */
  private encuadrar(b: Bbox): void {
    const a = proyectar(b.maxLat, b.minLng, 0);
    const c = proyectar(b.minLat, b.maxLng, 0);
    const dx = Math.max(1e-9, c.x - a.x);
    const dy = Math.max(1e-9, c.y - a.y);
    const z = Math.log2(Math.min((this.tamano.w * 0.9) / dx, (this.tamano.h * 0.9) / dy));
    const centro = desproyectar((a.x + c.x) / 2, (a.y + c.y) / 2, 0);
    this.vista = { lat: centro.lat, lng: centro.lng, z: this.limitarZ(Math.min(Math.floor(z), 18)) };
  }

  /**
   * Centra el mapa en un medidor y le abre la ventanita (desde la ficha: "Ver en el mapa"), de cerca. Con
   * `mantenerZoom` (un medidor de la lista de la ruta) solo lo centra y lo marca, con el zoom que habia (el
   * usuario, 2026-10-11: "no hace falta que haga zoom, que mantenga el zoom que tenia antes").
   */
  enfocar(lat: number, lng: number, rowId?: number, mantenerZoom = false): void {
    this.elegido = { lat, lng, filas: rowId === undefined ? [] : [rowId] };
    this.abrirAlMostrar = rowId !== undefined;
    this.vista = { lat, lng, z: mantenerZoom && this.vista ? this.vista.z : 18 };
    this.hayQueEncuadrar = false;
    this.claveEncuadrada = this.claveConsulta();
    if (this.o.guardarVista) guardarPreferencias({ vista: this.vista });
  }

  /**
   * Coordenadas pegadas en el buscador (el usuario, 2026-12-18): el mapa va al punto, de cerca (como "Ver en el
   * mapa"), con su alfiler y su ventanita, sin filtrar nada. Con null se saca. Despues, actualizar() lo muestra.
   */
  marcarPunto(p: { lat: number; lng: number } | null): void {
    this.punto = p ? { lat: p.lat, lng: p.lng } : null;
    // Donde quedo el punto (lo mira probar-pagina: el alfiler esta dibujado en el lienzo).
    if (this.lienzo) {
      if (p) this.lienzo.dataset['punto'] = `${p.lat},${p.lng}`;
      else delete this.lienzo.dataset['punto'];
    }
    if (!p) {
      if (this.elegido?.punto) this.cerrarVentanita();
      else this.pedirDibujo();
      return;
    }
    this.elegido = { lat: p.lat, lng: p.lng, filas: [], punto: true };
    this.abrirAlMostrar = true;
    // Sin filtrar nada: si antes se entro en una ruta (su ficha), el mapa dejaba de mostrar solo sus medidores recien
    // con otra busqueda; el punto no cambia la consulta, y en otro lugar quedaba "0 en pantalla".
    this.rutaAbierta = null;
    this.vista = { lat: p.lat, lng: p.lng, z: 18 };
    this.hayQueEncuadrar = false;
    // La consulta nueva (sin la busqueda de antes) no se encuadra: el mapa queda en el punto. Lo que se contaba al
    // encuadrar (el cartel de "no se encontro", "N sin ubicacion") se vuelve a contar con ella.
    const clave = this.claveConsulta();
    const cambio = clave !== this.claveEncuadrada;
    this.claveEncuadrada = clave;
    if (this.botonZona) this.botonZona.hidden = true;
    if (this.o.guardarVista) guardarPreferencias({ vista: this.vista });
    if (!cambio || !this.wrap) return;
    this.sinResultados = false;
    this.pintarVacio();
    void pedir('map', { ...this.o.consulta(), grid: 8, bbox: null })
      .then((res) => {
        if (this.claveConsulta() !== clave) return;
        this.faltan = res.missing;
        this.pintarFaltan();
        this.sinResultados = this.o.conFiltro() && res.points === 0 && res.missing === 0;
        this.pintarVacio();
      })
      .catch(() => {
        /* sin el recuento queda lo de antes: no es grave */
      });
  }

  /**
   * Se entro en una ruta (su zona o su ficha): buscandola, ya se dibujan sus
   * medidores. Con `paraLaProxima`, vale para la consulta que viene (el filtro
   * de "Ver en el mapa" todavia no esta puesto).
   */
  abrirRuta(ruta: string, paraLaProxima = false): void {
    this.rutaAbierta = { ruta, clave: paraLaProxima ? null : this.claveConsulta() };
    if (!paraLaProxima && this.vista) void this.cargarDatos();
  }

  /** El recorrido de la ruta abierta (sus medidores en el orden de lectura), o null para sacarlo. */
  mostrarRecorrido(puntos: Array<{ lat: number; lng: number; orden: string }> | null): void {
    this.recorrido =
      puntos
        ?.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
        .map((p) => {
          const w = proyectar(p.lat, p.lng, 0);
          return { ...p, wx: w.x, wy: w.y };
        }) ?? null;
    // Cuantos puntos tiene (lo mira probar-pagina: la linea esta dibujada en el lienzo).
    if (this.recorrido) this.lienzo.dataset['recorrido'] = String(this.recorrido.length);
    else delete this.lienzo.dataset['recorrido'];
    this.pedirDibujo();
  }

  /** La linea del recorrido, debajo de los alfileres: blanca de fondo y azul encima, como el de un lector. */
  private dibujarLineaRecorrido(ctx: CanvasRenderingContext2D): void {
    const r = this.recorrido;
    if (!r || r.length < 2) return;
    ctx.save();
    ctx.globalAlpha = 0.8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    const { s, ox, oy } = this.escalaDelMundo();
    r.forEach((p, i) => {
      if (i) ctx.lineTo(p.wx * s - ox, p.wy * s - oy);
      else ctx.moveTo(p.wx * s - ox, p.wy * s - oy);
    });
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = COLORES_MAPA.acento;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  /** De cerca (zoom 16 o mas, y no demasiados en pantalla), la secuencia al lado de cada medidor del recorrido. */
  private dibujarSecuencias(ctx: CanvasRenderingContext2D, alfileres: boolean): void {
    const r = this.recorrido;
    if (!r || !this.vista || this.vista.z < 16) return;
    const { s, ox, oy } = this.escalaDelMundo();
    const enPantalla = r.map((p) => ({ p, x: p.wx * s - ox, y: p.wy * s - oy })).filter((q) => q.x > -40 && q.y > -40 && q.x < this.tamano.w + 40 && q.y < this.tamano.h + 40);
    if (enPantalla.length > 250) return;
    // Primero la del marcado; una etiqueta que pisaria a otra ya puesta no va (de lejos se tapaban todas).
    const e = this.elegido;
    if (e) enPantalla.sort((a, b) => Number(b.p.lat === e.lat && b.p.lng === e.lng) - Number(a.p.lat === e.lat && a.p.lng === e.lng));
    const puestas: Array<{ x: number; y: number; w: number }> = [];
    ctx.save();
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const q of enPantalla) {
      if (!q.p.orden) continue;
      // Al lado de la cabeza del alfiler (o del punto).
      const x = q.x + (alfileres ? ALFILER.r + 3 : 7);
      const y = alfileres ? q.y - ALFILER.h : q.y;
      const w = anchoDe(ctx, q.p.orden) + 8;
      if (puestas.some((o) => x < o.x + o.w + 2 && o.x < x + w + 2 && Math.abs(o.y - y) < 18)) continue;
      puestas.push({ x, y, w });
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.rect(x, y - 8, w, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1b2430';
      ctx.fillText(q.p.orden, x + 4, y + 0.5);
    }
    ctx.restore();
  }

  /** Buscando una ruta, la ruta en la que se entro (si es de esta consulta); null si no se entro en ninguna. */
  private rutaConMedidores(): string | null {
    const a = this.rutaAbierta;
    return a && a.clave === this.claveConsulta() ? a.ruta : null;
  }

  /** Buscando una ruta sin haber entrado en ella: no se dibujan sus medidores, solo la zona. */
  private medidoresOcultos(): boolean {
    return this.enfocaRutas() && this.rutaConMedidores() === null && !this.rutasSinZona();
  }

  /**
   * Las rutas buscadas no tienen ninguna zona dibujada (las que no estan en My Maps, como la 131423: 3 medidores
   * sueltos dentro de otras rutas; el usuario, 2026-11-17): no hay zona que tocar, se ven sus medidores.
   */
  private rutasSinZona(): boolean {
    const r = this.rutasConResultados;
    if (!r || r.size === 0 || this.zonas.length === 0) return false;
    for (const z of this.zonas) if (r.has(z.ruta)) return false;
    return true;
  }

  /** La consulta cambio de forma (otra vista del Mapa): se vuelve a encuadrar y se cierra lo abierto. */
  reencuadrar(): void {
    this.hayQueEncuadrar = true;
    this.claveResultados = '';
    this.datos = null;
    this.cerrarVentanita();
  }

  /** El usuario movio el mapa: se ofrece buscar en la zona nueva. */
  private seMovio(): void {
    if (this.botonZona) this.botonZona.hidden = !this.o.alFiltrarZona;
  }

  // ------------------------------------------------------------------ dibujo

  private pedirDibujo(): void {
    if (this.dibujoPendiente) return;
    this.dibujoPendiente = true;
    requestAnimationFrame(() => {
      this.dibujoPendiente = false;
      this.dibujar();
    });
  }

  private dibujar(): void {
    if (!this.armado || !this.wrap) return;
    // Se mide solo si cambio el tamano (lo avisa el ResizeObserver) o si estaba oculto: medir en cada cuadro, mientras
    // se arrastra, obligaba al navegador a recalcular la pagina.
    if (this.medir || this.tamano.w === 0 || this.tamano.h === 0) {
      const r = this.wrap.getBoundingClientRect();
      this.tamano = { w: r.width, h: r.height };
      this.medir = false;
    }
    if (this.tamano.w === 0 || this.tamano.h === 0 || !this.vista) return;
    this.dibujarMosaicos();
    this.dibujarEncima();
    this.actualizarEscala();
  }

  private dibujarMosaicos(): void {
    const v = this.vista!;
    const capas = this.capasActivas();
    const necesarios = new Set<string>();
    const cargadas: boolean[] = [];
    const { w, h } = this.tamano;

    capas.forEach((capa, li) => {
      const tz = Math.max(0, Math.min(capa.maxZ, Math.round(v.z)));
      const n = 2 ** tz;
      const escala = 2 ** (v.z - tz);
      const c = proyectar(v.lat, v.lng, tz);
      const ox = c.x - w / 2 / escala;
      const oy = c.y - h / 2 / escala;
      let todas = true;
      const x0 = Math.floor(ox / TILE);
      const x1 = Math.floor((ox + w / escala) / TILE);
      const y0 = Math.max(0, Math.floor(oy / TILE));
      const y1 = Math.min(n - 1, Math.floor((oy + h / escala) / TILE));
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          const wx = ((tx % n) + n) % n;
          const clave = `${li}/${tz}/${tx}/${ty}`;
          necesarios.add(clave);
          let img = this.mosaicos.get(clave);
          if (!img) {
            const nueva = new Image() as MosaicoImg;
            nueva._l = li;
            nueva._z = tz;
            nueva._x = tx;
            nueva._y = ty;
            nueva.className = 'mapa-mosaico';
            nueva.alt = '';
            nueva.draggable = false;
            nueva.addEventListener('load', () => {
              nueva.classList.add('is-cargado');
              this.pedirDibujo();
            });
            // Sin conexion (o con mala senal) el mosaico no llega: se vuelve a pedir una vez y, si tampoco, queda oculto
            // (sin el icono de imagen rota) y sin contar como cargado, asi el del zoom anterior sigue debajo en lugar
            // de un hueco (el usuario, 2026-10-11: en el satelite, de cerca, "se pone en negro toda la pantalla").
            const url = capa.url(tz, wx, ty);
            nueva.addEventListener('error', () => {
              if (!nueva._reintento) {
                nueva._reintento = true;
                setTimeout(() => {
                  if (this.mosaicos.get(clave) === nueva) nueva.src = url;
                }, 1500);
                return;
              }
              nueva.classList.add('is-fallido');
            });
            nueva.src = url;
            this.mosaicos.set(clave, nueva);
            this.cajasDeMosaicos[li]!.appendChild(nueva);
            img = nueva;
          }
          if (!img.classList.contains('is-cargado')) todas = false;
        }
      }
      cargadas[li] = todas;
    });

    // Cada mosaico se ubica segun su propio zoom: asi los del zoom anterior
    // siguen tapando el hueco hasta que cargan los nuevos.
    for (const [clave, img] of this.mosaicos) {
      const actual = necesarios.has(clave);
      const capa = capas[img._l];
      const tz = capa ? Math.max(0, Math.min(capa.maxZ, Math.round(v.z))) : -1;
      const s = 2 ** (v.z - img._z);
      const ci = proyectar(v.lat, v.lng, img._z);
      const izq = (img._x * TILE - ci.x) * s + w / 2;
      const arriba = (img._y * TILE - ci.y) * s + h / 2;
      // Uno viejo se va cuando ya cargo todo el zoom actual, si es de este mismo zoom, si esta muy lejos de zoom o si
      // quedo fuera de la pantalla (no tapa nada).
      const afuera = izq > w || arriba > h || izq + TILE * s < 0 || arriba + TILE * s < 0;
      if (!capa || (!actual && (cargadas[img._l] || img._z === tz || Math.abs(img._z - tz) > NIVELES_DE_RESPALDO || afuera))) {
        img.remove();
        this.mosaicos.delete(clave);
        continue;
      }
      // Solo con transform (el tamano, como escala de los 256 px de mapa.css): cambiar el ancho y el alto en cada cuadro
      // obligaba a recalcular la pagina mientras se arrastraba. Lo que no cambio no se vuelve a escribir.
      const t = `translate(${izq}px, ${arriba}px) scale(${(TILE * s + 0.5) / TILE})`;
      if (img._t !== t) {
        img._t = t;
        img.style.transform = t;
      }
      const zi = actual ? '2' : '1';
      if (img._zi !== zi) {
        img._zi = zi;
        img.style.zIndex = zi;
      }
    }
  }

  private dibujarEncima(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(this.tamano.w * dpr);
    const h = Math.round(this.tamano.h * dpr);
    if (this.lienzo.width !== w || this.lienzo.height !== h) {
      this.lienzo.width = w;
      this.lienzo.height = h;
    }
    const ctx = this.lienzo.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.tamano.w, this.tamano.h);
    this.dibujados = [];
    // Con los medidores a la vista, las zonas van mas tenues para que se vean los puntos.
    this.dibujarZonas(ctx, this.datos?.tipo !== 'puntos', dpr);
    this.dibujarLineaRecorrido(ctx);

    if (this.datos?.tipo === 'puntos') {
      const alfileres = this.datos.lugares.length <= LIMITE_ALFILERES;
      const punto = this.radioPunto();
      const margen = alfileres ? ALFILER.h + ALFILER.r : punto;
      // Ya proyectados (wx, wy) y con la figura de cada color dibujada una vez (figuraDe): en cada cuadro solo se ubican.
      // Por color, el alfiler o el punto (y el punto de un lugar con varios, un poco mas grande).
      const figuras = (p: { fill: string; dark: string }): Figura[] =>
        alfileres ? [figuraDe('alfiler', p.fill, p.dark, ALFILER.r, ALFILER.h, dpr)] : [figuraDe('punto', p.fill, '#ffffff', punto, 0, dpr), figuraDe('punto', p.fill, '#ffffff', punto + 1, 0, dpr)];
      const porCategoria = this.datos.pinturas.map(figuras);
      const rojas = figuras(ROJO);
      let sinColor: Figura[] | null = null;
      const { s, ox, oy } = this.escalaDelMundo();
      const { w, h } = this.tamano;
      for (const lugar of this.datos.lugares) {
        const x = lugar.wx * s - ox;
        const y = lugar.wy * s - oy;
        if (x < -margen || y < -punto || x > w + margen || y > h + margen) continue;
        const fs = lugar.cat < 0 ? rojas : (porCategoria[lugar.cat] ?? (sinColor ??= figuras(pinturaDeEstado(''))));
        if (alfileres) {
          ponerFigura(ctx, fs[0]!, x, y, dpr);
          if (lugar.filas.length > 1) dibujarCuenta(ctx, x + ALFILER.r * 0.85, y - ALFILER.h - ALFILER.r * 0.75, lugar.filas.length);
        } else {
          ponerFigura(ctx, fs[lugar.filas.length > 1 ? 1 : 0]!, x, y, dpr);
        }
        this.dibujados.push({ lugar, x, y, alfiler: alfileres });
      }
    }

    this.dibujarSecuencias(ctx, this.datos?.tipo === 'puntos' ? this.datos.lugares.length <= LIMITE_ALFILERES : true);
    if (this.elegido && !this.elegido.zona && !this.elegido.punto) {
      const p = this.aPantalla(this.elegido.lat, this.elegido.lng);
      // Un halo en el lugar exacto: entre los alfileres rojos de una ruta, se ve cual es (el usuario, 2026-10-10).
      ctx.beginPath();
      ctx.arc(p.x, p.y, 15, 0, Math.PI * 2);
      ctx.fillStyle = rgba(COLORES_MAPA.acento, 0.28);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = COLORES_MAPA.acento;
      ctx.stroke();
      dibujarAlfiler(ctx, p.x, p.y, ROJO, ALFILER_GRANDE);
    }
    if (this.punto) this.dibujarPunto(ctx, this.punto);
    if (this.yo) this.dibujarYo(ctx, this.yo);
    this.ubicarVentanita();
  }

  /**
   * El punto pegado en el buscador: en el lugar exacto, un circulito, y encima el alfiler grande violeta con el centro
   * blanco (no es de ningun estado: no se confunde con un medidor ni con el elegido, que va en rojo).
   */
  private dibujarPunto(ctx: CanvasRenderingContext2D, u: { lat: number; lng: number }): void {
    const p = this.aPantalla(u.lat, u.lng);
    if (p.x < -60 || p.y < -60 || p.x > this.tamano.w + 60 || p.y > this.tamano.h + 60) return;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
    ctx.fillStyle = rgba(COLORES_MAPA.punto, 0.3);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORES_MAPA.punto;
    ctx.stroke();
    dibujarAlfiler(ctx, p.x, p.y, PUNTO, ALFILER_GRANDE);
    ctx.beginPath();
    ctx.arc(p.x, p.y - ALFILER_GRANDE.h, ALFILER_GRANDE.r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  /** El punto pegado esta bajo (x, y): el alfiler o el circulito de abajo. */
  private tocaPunto(x: number, y: number): boolean {
    if (!this.punto || !this.vista) return false;
    const p = this.aPantalla(this.punto.lat, this.punto.lng);
    const r = ALFILER_GRANDE.r + 3;
    return Math.abs(x - p.x) <= r && y <= p.y + 9 && y >= p.y - ALFILER_GRANDE.h - r;
  }

  /** Mi ubicacion: el punto azul y, alrededor, el circulo de la precision (como Google Maps). */
  private dibujarYo(ctx: CanvasRenderingContext2D, u: { lat: number; lng: number; precision: number }): void {
    const p = this.aPantalla(u.lat, u.lng);
    const r = Math.min(u.precision / metrosPorPixel(u.lat, this.vista!.z), Math.max(this.tamano.w, this.tamano.h));
    if (r > 12) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(26, 115, 232, .14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(26, 115, 232, .45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0, 0, 0, .35)';
    ctx.shadowBlur = 4;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#1a73e8';
    ctx.fill();
  }

  /**
   * Donde esta el celular: centra el mapa ahi (pide permiso la primera vez) y
   * deja el punto azul, que se sigue moviendo con la persona sin mover el mapa.
   * Lo usan el boton del mapa y "Cerca mio".
   */
  ubicarme(): Promise<{ lat: number; lng: number; precision: number }> {
    return new Promise((ok, mal) => {
      const boton = this.botonYo;
      boton?.classList.add('is-buscando');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          boton?.classList.remove('is-buscando');
          boton?.classList.add('is-on');
          const aca = { lat: pos.coords.latitude, lng: pos.coords.longitude, precision: pos.coords.accuracy };
          this.yo = aca;
          this.vista = { lat: aca.lat, lng: aca.lng, z: this.limitarZ(Math.max(this.vista?.z ?? 0, 17)) };
          this.hayQueEncuadrar = false;
          this.claveEncuadrada = this.claveConsulta();
          this.dibujar();
          this.cargarEnUnRato();
          if (!this.vigilando) {
            this.vigilando = navigator.geolocation.watchPosition(
              (p) => {
                this.yo = { lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy };
                if (this.vista) this.dibujarEncima();
              },
              () => {},
              { enableHighAccuracy: true, maximumAge: 10000 },
            );
          }
          ok(aca);
        },
        (err) => {
          boton?.classList.remove('is-buscando');
          mal(
            new Error(
              err.code === err.PERMISSION_DENIED
                ? 'Para ver dónde estás, permití la ubicación para esta página (tocá el candado de la barra de direcciones > Permisos).'
                : 'No se pudo saber dónde estás: revisá que la ubicación del celular esté prendida y probá de nuevo.',
            ),
          );
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
      );
    });
  }

  /**
   * Zonas de las rutas: relleno del color del ciclo, borde del mismo color mas
   * oscuro y, donde entra, el ciclo y la ruta escritos en el medio.
   */
  private dibujarZonas(ctx: CanvasRenderingContext2D, fuerte: boolean, dpr: number): void {
    this.zonasDibujadas = [];
    if (!this.zonas.length || !this.vista) return;
    const b = this.bboxVisible();
    if (!b) return;
    const elegida = this.elegido?.zona ?? null;
    const e = this.escalaDelMundo();
    const s = e.s;
    // Las zonas van justo sobre los pixeles de la pantalla (a lo sumo medio pixel del celular de diferencia, no se nota):
    // asi lo ya dibujado se puede correr de a pixeles enteros al arrastrar (ver mas abajo).
    const ox = Math.round(e.ox * dpr) / dpr;
    const oy = Math.round(e.oy * dpr) / dpr;
    // Las grandes primero (ya vienen ordenadas): las chicas quedan arriba y se pueden tocar.
    for (const zona of this.zonasPorTamano) {
      const a = zona.bbox;
      if (a.maxLat < b.minLat || a.minLat > b.maxLat || a.maxLng < b.minLng || a.minLng > b.maxLng) continue;
      // A pixeles, desde lo proyectado al cargar (sin volver a proyectar): un punto a menos de medio pixel del anterior
      // no cambia nada en la pantalla y no se repite (de lejos, una zona entera cae en unos pocos pixeles).
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let k = 0; k < zona.mundo.length; k++) {
        const m = zona.mundo[k]!;
        const out = zona.pantalla[k]!;
        let n = 0;
        let px = 0;
        let py = 0;
        for (let i = 0; i + 1 < m.length; i += 2) {
          const x = m[i]! * s - ox;
          const y = m[i + 1]! * s - oy;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
          if (n && i + 2 < m.length && Math.abs(x - px) < 0.4 && Math.abs(y - py) < 0.4) continue;
          out[n++] = px = x;
          out[n++] = py = y;
        }
        zona.largos[k] = n;
      }
      const c = zona.caja0;
      this.zonasDibujadas.push({ zona, tamano: Math.max(1, (c.x1 - c.x0) * s * ((c.y1 - c.y0) * s)), x0, y0, x1, y1 });
    }

    // Buscando una ruta puntual, su zona va bien marcada aunque haya medidores encima.
    const enfasis = this.rutasConResultados !== null && this.enfocaRutas();
    const p = preferencias();
    const satelite = p.tipo === 'satelite' && !p.sinFondo;
    // En el satelite, de cerca, el relleno se aclara (la zona tapa toda la pantalla y, con un color oscuro, no se veia la
    // foto): zoom 16 entero, 17 al 70 %, 18 al 40 %, de ahi en mas al 30 %. El borde queda igual.
    const z = this.vista?.z ?? 0;
    const suave = satelite ? Math.max(0.3, Math.min(1, 1 - (z - 16) * 0.3)) : 1;
    // El modo de la leyenda, una vez por cuadro (no por zona).
    const modo = this.modoColor();

    /*
     * Las zonas se dibujan en un lienzo aparte (capaZonas) y de ahi se copian
     * al mapa. Mientras no cambie nada de como se ven (el zoom, los colores, la
     * elegida, la busqueda...), en el cuadro siguiente no se vuelven a dibujar
     * las dos mil: si el mapa se corrio, se corre lo dibujado de a pixeles
     * enteros y solo se dibuja la franja que aparecio por el borde (con las
     * zonas que la tocan, en el mismo orden); si no se movio (llego un mosaico,
     * llegaron los medidores), se copia tal cual. Es lo que mas costaba al
     * arrastrar el mapa de lejos en un celular.
     */
    const W = this.lienzo.width;
    const H = this.lienzo.height;
    const clave = [W, H, z, fuerte, enfasis, satelite, suave, modo, idDe(this.zonasPorTamano), idDe(this.rutasConResultados), idDe(this.leidos), idDe(this.colorLector), idDe(elegida), idDe(this.zonaBajoElMouse)].join('|');
    let capa = this.capaZonas;
    if (!capa || capa.lienzo.width !== W || capa.lienzo.height !== H) {
      const lienzo = capa?.lienzo ?? document.createElement('canvas');
      lienzo.width = W;
      lienzo.height = H;
      capa = this.capaZonas = { lienzo, clave: '', ox: 0, oy: 0 };
    }
    const cctx = capa.lienzo.getContext('2d');
    if (!cctx) return;
    // Cuanto se corrio lo ya dibujado (en pixeles del celular) y que franjas quedaron sin dibujar.
    const dx = Math.round((capa.ox - ox) * dpr);
    const dy = Math.round((capa.oy - oy) * dpr);
    const franjas: Array<[number, number, number, number]> = [];
    const todas = capa.clave !== clave || Math.abs(dx) >= W / 2 || Math.abs(dy) >= H / 2;
    if (!todas && (dx || dy)) {
      cctx.setTransform(1, 0, 0, 1, 0, 0);
      cctx.globalCompositeOperation = 'copy';
      cctx.drawImage(capa.lienzo, dx, dy);
      cctx.globalCompositeOperation = 'source-over';
      // En pixeles del celular: la franja de los costados (de arriba a abajo) y la de arriba o abajo.
      if (dx > 0) franjas.push([0, 0, dx, H]);
      else if (dx < 0) franjas.push([W + dx, 0, -dx, H]);
      if (dy > 0) franjas.push([0, 0, W, dy]);
      else if (dy < 0) franjas.push([0, H + dy, W, -dy]);
      for (const [fx, fy, fw, fh] of franjas) cctx.clearRect(fx, fy, fw, fh);
    }
    if (todas) {
      cctx.setTransform(1, 0, 0, 1, 0, 0);
      cctx.clearRect(0, 0, W, H);
    }
    cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cctx.lineJoin = 'round';
    if (!todas && franjas.length) {
      // Solo adentro de las franjas (en pixeles CSS): las zonas que las tocan (con lugar para el borde mas grueso).
      cctx.save();
      cctx.beginPath();
      for (const [fx, fy, fw, fh] of franjas) cctx.rect(fx / dpr, fy / dpr, fw / dpr, fh / dpr);
      cctx.clip();
    }
    const tocaFranja = (d: ZonaDibujada): boolean =>
      franjas.some(([fx, fy, fw, fh]) => d.x1 + 4 >= fx / dpr && d.x0 - 4 <= (fx + fw) / dpr && d.y1 + 4 >= fy / dpr && d.y0 - 4 <= (fy + fh) / dpr);
    const camino = (zona: Zona): void => {
      cctx.beginPath();
      for (let k = 0; k < zona.pantalla.length; k++) {
        const pts = zona.pantalla[k]!;
        const n = zona.largos[k]!;
        if (n < 2) continue;
        cctx.moveTo(pts[0]!, pts[1]!);
        for (let i = 2; i < n; i += 2) cctx.lineTo(pts[i]!, pts[i + 1]!);
        cctx.closePath();
      }
    };
    for (const d of todas || franjas.length ? this.zonasDibujadas : []) {
      if (!todas && !tocaFranja(d)) continue;
      const on = d.zona === elegida || d.zona === this.zonaBajoElMouse;
      const color = this.colorDeZona(d.zona, modo);
      camino(d.zona);
      if (this.conColor(d.zona) && enfasis) {
        cctx.fillStyle = rgbaGuardado(color, (on ? 0.62 : 0.5) * suave);
        cctx.fill();
        cctx.strokeStyle = satelite ? 'rgba(255,255,255,.95)' : 'rgba(32,33,36,.9)';
        cctx.lineWidth = 3;
      } else if (this.conColor(d.zona)) {
        cctx.fillStyle = rgbaGuardado(color, (on ? (fuerte ? 0.6 : 0.4) : fuerte ? 0.42 : 0.26) * suave);
        cctx.fill();
        cctx.strokeStyle = rgbaGuardado(color, 0.95, -0.45);
        cctx.lineWidth = d.zona === elegida ? 3 : on ? 2.2 : 1.2;
      } else if (enfasis) {
        // Buscando una ruta, las demas con su color apagado (el usuario, 2026-10-11: sin perder los colores del mapa,
        // pero sin competir con la buscada).
        cctx.fillStyle = rgbaGuardado(color, (on ? 0.26 : 0.16) * suave);
        cctx.fill();
        cctx.strokeStyle = rgbaGuardado(color, 0.55, -0.45);
        cctx.lineWidth = on ? 1.6 : 1;
      } else {
        // Con busqueda, las rutas sin resultados quedan en gris: se ve su forma, no compiten.
        cctx.fillStyle = on ? 'rgba(95,99,104,.28)' : 'rgba(128,134,139,.12)';
        cctx.fill();
        cctx.strokeStyle = 'rgba(95,99,104,.55)';
        cctx.lineWidth = d.zona === elegida ? 3 : on ? 2 : 1;
      }
      cctx.stroke();
    }
    if (!todas && franjas.length) cctx.restore();
    capa.clave = clave;
    capa.ox = ox;
    capa.oy = oy;
    // Al mapa, pixel a pixel (el lienzo aparte tiene el mismo tamano).
    ctx.drawImage(capa.lienzo, 0, 0, W / dpr, H / dpr);
    this.dibujarRotulos(ctx);
  }

  /** Cuanto se leyo de una ruta (0 a 1), o null si todavia no se sabe. */
  private avanceDe(zona: Zona): number | null {
    if (!this.leidos || !zona.cantidad) return null;
    return Math.min(1, (this.leidos.get(zona.ruta) ?? 0) / zona.cantidad);
  }

  private static tramoDe(p: number): (typeof AVANCE)[number] {
    return AVANCE.find((t) => p >= t.hasta) ?? AVANCE[AVANCE.length - 1]!;
  }

  /**
   * Como se pueden colorear las zonas con estos datos: el avance sale del
   * estado de cada medidor y el lector de la ruta, que vienen del portal (la
   * vista del Mapa de consulta, el padron, no los tiene).
   */
  private modosColor(): ModoColor[] {
    const modos: ModoColor[] = ['ciclo'];
    if (this.tieneColumna('estado')) modos.push('avance');
    if (this.tieneColumna('lector')) modos.push('lector');
    return modos;
  }

  /** El modo elegido en la leyenda, si se puede con estos datos (si no, por ciclo). */
  private modoColor(): ModoColor {
    const m = preferencias().color;
    return this.modosColor().includes(m) ? m : 'ciclo';
  }

  /** El color de una zona segun lo elegido en la leyenda (`modo`: el de modoColor, ya pedido). */
  private colorDeZona(zona: Zona, modo: ModoColor = this.modoColor()): string {
    if (modo === 'avance') {
      const p = this.avanceDe(zona);
      return p === null ? GRIS : MapaVivo.tramoDe(p).color;
    }
    if (modo === 'lector') return this.colorLector?.get(zona.info['lector'] ?? '') ?? GRIS;
    return zona.color;
  }

  /** Los medidores leidos de cada ruta (estado del medidor completado), una vez. */
  private cargarLeidos(): Promise<void> {
    if (!this.tieneColumna('ruta') || !this.tieneColumna('estado')) return Promise.resolve();
    this.leidosPromesa ??= (async () => {
      try {
        const estados = await pedir('facets', { col: 'estado', limit: 50, includeEmpty: false });
        const ok = estados.values.map((v) => v.value).filter((v) => tonoDe(v) === 'ok');
        const res = await pedir('facets', { filters: [{ col: 'estado', kind: 'in', values: ok }], col: 'ruta', limit: 10000, includeEmpty: false });
        this.leidos = new Map(res.values.map((v) => [v.value, v.count]));
        this.dibujarEncima();
        this.pintarLeyenda();
      } catch (err) {
        this.pieInfo.textContent = (err as Error).message;
        this.leidosPromesa = null;
      }
    })();
    return this.leidosPromesa;
  }

  /** Un color por lector, de los que tienen mas rutas a los que menos (la paleta se repite). */
  private armarColorLector(): void {
    const rutas = new Map<string, number>();
    for (const z of this.zonas) {
      const l = z.info['lector'] ?? '';
      if (l) rutas.set(l, (rutas.get(l) ?? 0) + 1);
    }
    this.colorLector = new Map([...rutas].sort((a, b) => b[1] - a[1]).map(([l], i) => [l, PALETA[i % PALETA.length]!]));
  }

  /** Elige como se colorean las zonas (desde la leyenda). */
  private cambiarModoColor(m: ModoColor): void {
    guardarPreferencias({ color: m });
    if (m === 'avance') void this.cargarLeidos();
    if (m === 'lector') this.armarColorLector();
    this.dibujarEncima();
    this.pintarLeyenda();
  }

  /** Sin busqueda van todas con color; con busqueda, solo las rutas del resultado. */
  private conColor(zona: Zona): boolean {
    return !this.rutasConResultados || this.rutasConResultados.has(zona.ruta);
  }

  /** Ciclo y ruta en el medio de cada zona, si entran y no pisan a otro rotulo. */
  private dibujarRotulos(ctx: CanvasRenderingContext2D): void {
    const p = preferencias();
    const satelite = p.tipo === 'satelite' && !p.sinFondo;
    const puestos: Array<[number, number, number, number]> = [];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    // De la mas grande a la mas chica: las grandes tienen prioridad. El rectangulo de cada una ya salio al dibujarla.
    const { s, ox, oy } = this.escalaDelMundo();
    for (const d of this.zonasDibujadas) {
      const w = d.x1 - d.x0;
      const h = d.y1 - d.y0;
      if (w < 42 || h < 16) continue;
      const c = { x: d.zona.centro0.x * s - ox, y: d.zona.centro0.y * s - oy };
      if (c.x < 0 || c.y < 0 || c.x > this.tamano.w || c.y > this.tamano.h) continue;
      const dos = h >= 34 && w >= 56;
      ctx.font = `bold 11px ${LETRA}`;
      const tw = Math.max(anchoDe(ctx, d.zona.ciclo), dos ? anchoDe(ctx, d.zona.ruta) : 0);
      const th = dos ? 26 : 13;
      const caja: [number, number, number, number] = [c.x - tw / 2 - 2, c.y - th / 2 - 2, c.x + tw / 2 + 2, c.y + th / 2 + 2];
      if (puestos.some((q) => caja[0] < q[2] && caja[2] > q[0] && caja[1] < q[3] && caja[3] > q[1])) continue;
      puestos.push(caja);
      const texto = (t: string, y: number, letra: string): void => {
        ctx.font = letra;
        ctx.lineWidth = 3;
        ctx.strokeStyle = satelite ? 'rgba(0,0,0,.75)' : 'rgba(255,255,255,.9)';
        ctx.strokeText(t, c.x, y);
        ctx.fillStyle = satelite ? '#ffffff' : '#202124';
        ctx.fillText(t, c.x, y);
      };
      texto(d.zona.ciclo || d.zona.ruta, dos ? c.y - 6 : c.y, `bold 11px ${LETRA}`);
      if (dos && d.zona.ciclo) texto(d.zona.ruta, c.y + 7, `10px ${LETRA}`);
    }
  }

  /** El color de cada categoria de los puntos (una vez por carga, no por punto en cada cuadro). */
  private pinturasDe(categorias: string[], grupos: GruposPuntos | null): Array<{ fill: string; dark: string }> {
    return categorias.map((cat) => {
      if (grupos) {
        const fill = grupos.colores[cat] ?? GRIS;
        return { fill, dark: rgba(fill, 1, -0.4) };
      }
      return pinturaDeEstado(cat);
    });
  }

  private radioPunto(): number {
    const z = this.vista?.z ?? 10;
    return z >= 17 ? 6 : z >= 15 ? 5 : 4;
  }

  /** Escala de Google: la distancia redonda mas larga que entra en 100 px. */
  private actualizarEscala(): void {
    if (!this.vista) return;
    const mpp = metrosPorPixel(this.vista.lat, this.vista.z);
    const max = mpp * 100;
    const pot = 10 ** Math.floor(Math.log10(max));
    const d = max / pot;
    const redondo = (d >= 5 ? 5 : d >= 2 ? 2 : 1) * pot;
    this.escalaTexto.textContent = redondo >= 1000 ? `${fmt(redondo / 1000)} km` : `${fmt(redondo)} m`;
    this.escalaBarra.style.width = `${Math.round(redondo / mpp)}px`;
  }

  // ----------------------------------------------------------------- leyenda

  private filaLeyenda(marca: HTMLElement, texto: string, cuenta: string, titulo?: string): HTMLElement {
    return el('div.mapa-leyenda-fila', titulo ? { title: titulo } : null, marca, el('span.mapa-leyenda-texto', null, texto), cuenta ? el('span.mapa-leyenda-n', null, cuenta) : null);
  }

  private cuadro(color: string, clase = ''): HTMLElement {
    const i = el(`i.mapa-cuadro${clase}`);
    if (color) i.style.background = color;
    return i;
  }

  private puntito(color: string): HTMLElement {
    const i = el('i.mapa-puntito');
    i.style.background = color;
    return i;
  }

  private tituloLeyenda(texto: string, ayuda?: string): HTMLElement {
    return el('div.mapa-leyenda-titulo', ayuda ? { title: ayuda } : null, texto);
  }

  /** La leyenda va desplegada: lo que eligio el usuario o, si no eligio, abierta en la PC y cerrada en el celular. */
  private leyendaAbierta(): boolean {
    return this.o.leyendaAbierta?.() ?? !this.o.esMovil();
  }

  /** Despliega o pliega la leyenda (su titulo) y lo guarda. */
  private alternarLeyenda(): void {
    const abierta = !this.leyenda.classList.contains('is-abierta');
    this.marcarLeyenda(abierta);
    this.o.alCambiarLeyenda?.(abierta);
  }

  private marcarLeyenda(abierta: boolean): void {
    this.leyenda.classList.toggle('is-abierta', abierta);
    const boton = this.leyenda.querySelector('.mapa-leyenda-abrir');
    if (boton) {
      boton.setAttribute('aria-expanded', String(abierta));
      boton.setAttribute('aria-label', abierta ? 'Ocultar los colores' : 'Mostrar los colores');
      boton.setAttribute('title', abierta ? 'Ocultar los colores' : 'Mostrar los colores');
    }
  }

  private pintarLeyenda(): void {
    const ley = this.leyenda;
    vaciar(ley);
    // Primero, de que color van las zonas (en el celular, lo unico que se ve con la leyenda cerrada).
    if (this.zonas.length) ley.appendChild(this.selectorColor());
    const cuerpo = el('div.mapa-leyenda-cuerpo');
    ley.appendChild(cuerpo);
    if (this.rutasConResultados) {
      const n = this.rutasConResultados.size;
      cuerpo.appendChild(this.tituloLeyenda(n === 1 ? '1 ruta con resultados' : `${fmt(n)} rutas con resultados`));
      // Buscando una ruta, las demas no van en gris (van con su color apagado): sin esa fila.
      if (!this.enfocaRutas()) cuerpo.appendChild(this.filaLeyenda(this.cuadro('', '.is-gris'), 'Sin resultados', '', 'Con búsqueda o filtros, solo las rutas con resultados van con su color'));
    }
    const modo = this.modoColor();
    if (modo === 'avance') this.leyendaAvance(cuerpo);
    else if (modo === 'lector') this.leyendaLector(cuerpo);
    // Ciclos de las zonas que se ven, de los que tienen mas rutas a los que menos.
    const vistos = new Map<string, number>();
    for (const d of this.zonasDibujadas) if (d.zona.ciclo && this.conColor(d.zona)) vistos.set(d.zona.ciclo, (vistos.get(d.zona.ciclo) ?? 0) + 1);
    if (vistos.size && modo === 'ciclo') {
      const MAX = 8;
      const lista = [...vistos].sort((a, b) => b[1] - a[1]);
      cuerpo.appendChild(this.tituloLeyenda('Ciclos en pantalla'));
      for (const [c, n] of lista.slice(0, MAX)) cuerpo.appendChild(this.filaLeyenda(this.cuadro(colorDeCiclo(c)), c, `${fmt(n)} ${n === 1 ? 'ruta' : 'rutas'}`));
      if (lista.length > MAX) cuerpo.appendChild(el('div.mapa-leyenda-mas', null, `y ${lista.length - MAX} ciclos más`));
    }
    if (this.datos?.tipo === 'puntos' && this.datos.categorias.length) {
      const cuentas = new Map<number, number>();
      for (const p of this.datos.lugares) cuentas.set(p.cat, (cuentas.get(p.cat) ?? 0) + p.filas.length);
      const titulo = this.datos.grupos?.titulo ?? (this.tieneColumna('estado_ruta') ? 'Estado de la ruta' : 'Estado');
      cuerpo.appendChild(this.tituloLeyenda(titulo));
      for (const [cat, n] of [...cuentas].sort((a, b) => b[1] - a[1])) {
        const valor = this.datos.categorias[cat] ?? '';
        const fill = this.datos.grupos ? (this.datos.grupos.colores[valor] ?? GRIS) : pinturaDeEstado(valor).fill;
        cuerpo.appendChild(this.filaLeyenda(this.puntito(fill), valor || '(vacío)', fmt(n)));
      }
    }
    ley.hidden = ley.childElementCount === 0 || (!this.zonas.length && cuerpo.childElementCount === 0);
    this.marcarLeyenda(this.leyendaAbierta());
  }

  /**
   * "Colorear por: Ciclo | Avance | Lector" (los que se pueden con estos datos), arriba de la leyenda. Con uno solo
   * (la vista de consulta, la de la pagina web: solo el ciclo), "Colores por ciclo", sin un desplegable de una
   * opcion que no elegia nada (2026-11-05).
   */
  private selectorColor(): HTMLElement {
    const modo = this.modoColor();
    // La flecha despliega y pliega el resto de la leyenda (el usuario, 2026-11-11); tocar el titulo hace lo mismo.
    const abrir = el('button.mapa-leyenda-abrir', { type: 'button', 'aria-controls': 'mapa-leyenda' }, icono('arriba', 14));
    abrir.addEventListener('click', (e) => {
      e.stopPropagation();
      this.alternarLeyenda();
    });
    const cabeza = (...hijos: HTMLElement[]): HTMLElement => {
      const c = el('div.mapa-leyenda-color', null, ...hijos, abrir);
      c.addEventListener('click', () => this.alternarLeyenda());
      return c;
    };
    if (this.modosColor().length < 2) return cabeza(el('span.mapa-leyenda-etiqueta', null, 'Colores por ciclo'));
    const NOMBRES: Record<ModoColor, string> = { ciclo: 'Ciclo', avance: 'Avance', lector: 'Lector' };
    const sel = el(
      'select.mapa-color',
      { 'aria-label': 'Colorear las zonas por', title: 'De qué color van las zonas de las rutas' },
      ...this.modosColor().map((m) => el('option', { value: m, selected: modo === m }, NOMBRES[m])),
    ) as HTMLSelectElement;
    // Elegir no despliega ni pliega la leyenda.
    for (const ev of ['click', 'pointerdown']) sel.addEventListener(ev, (e) => e.stopPropagation());
    sel.addEventListener('change', () => this.cambiarModoColor(sel.value as ModoColor));
    return cabeza(el('span.mapa-leyenda-etiqueta', null, 'Colorear por'), sel);
  }

  /** Leyenda del avance: cuantas rutas en pantalla hay en cada tramo. */
  private leyendaAvance(cuerpo: HTMLElement): void {
    cuerpo.appendChild(this.tituloLeyenda('Avance de la ruta', 'Medidores completados sobre los de la ruta'));
    if (!this.leidos) {
      cuerpo.appendChild(el('div.mapa-leyenda-mas', null, 'Calculando…'));
      return;
    }
    const n = new Map<string, number>();
    for (const d of this.zonasDibujadas) {
      const p = this.avanceDe(d.zona);
      if (p !== null && this.conColor(d.zona)) n.set(MapaVivo.tramoDe(p).nombre, (n.get(MapaVivo.tramoDe(p).nombre) ?? 0) + 1);
    }
    for (const t of AVANCE) {
      const k = n.get(t.nombre) ?? 0;
      cuerpo.appendChild(this.filaLeyenda(this.cuadro(t.color), t.nombre, `${fmt(k)} ${k === 1 ? 'ruta' : 'rutas'}`));
    }
  }

  /** Leyenda por lector: los que tienen mas rutas en pantalla. */
  private leyendaLector(cuerpo: HTMLElement): void {
    const n = new Map<string, number>();
    for (const d of this.zonasDibujadas) {
      const l = d.zona.info['lector'] ?? '';
      if (l && this.conColor(d.zona)) n.set(l, (n.get(l) ?? 0) + 1);
    }
    if (!n.size) return;
    const MAX = 8;
    const lista = [...n].sort((a, b) => b[1] - a[1]);
    cuerpo.appendChild(this.tituloLeyenda('Lectores en pantalla'));
    for (const [l, k] of lista.slice(0, MAX)) cuerpo.appendChild(this.filaLeyenda(this.cuadro(this.colorLector?.get(l) ?? GRIS), l, `${fmt(k)} ${k === 1 ? 'ruta' : 'rutas'}`));
    if (lista.length > MAX) cuerpo.appendChild(el('div.mapa-leyenda-mas', null, `y ${lista.length - MAX} lectores más`));
  }

  // ------------------------------------------------------------------- datos

  /** Punto de entrada: filtros nuevos o el mapa recien mostrado. */
  async actualizar(): Promise<void> {
    if (!this.wrap) return; // sin columnas de coordenadas no hay mapa
    this.dibujar();
    if (this.tamano.w === 0) return;
    const clave = this.claveConsulta();
    // La ruta en la que se entro vale para su consulta (o la toma la que sigue a "Ver en el mapa"); otra la olvida.
    if (this.rutaAbierta?.clave === null) this.rutaAbierta.clave = clave;
    else if (this.rutaAbierta && this.rutaAbierta.clave !== clave) this.rutaAbierta = null;
    // Busqueda o filtros nuevos: el mapa va a los resultados, como en Google.
    if (this.hayQueEncuadrar || !this.vista || clave !== this.claveEncuadrada) {
      try {
        // Buscando rutas, el encuadre necesita sus zonas: se esperan junto con los puntos.
        const quizasRuta = this.o.consultaDeRuta() || this.o.numeroSolo() !== null;
        const [res] = await Promise.all([pedir('map', { ...this.o.consulta(), grid: 8, bbox: null }), quizasRuta ? Promise.all([this.cargarZonas(), this.cargarResultados()]) : null]);
        if (this.claveConsulta() !== clave) return; // cambio la consulta mientras tanto
        this.faltan = res.missing;
        this.pintarFaltan();
        this.sinResultados = this.o.conFiltro() && res.points === 0 && res.missing === 0;
        this.pintarVacio();
        // Buscando una ruta, se centra solo su zona (el usuario, 2026-10-10: "solo se centre en el mapa la ruta
        // misma"); si no tiene zona (o son muchas rutas), donde estan sus medidores.
        const limites = this.enfocaRutas() ? (this.bboxDeRutas() ?? res.bounds) : res.bounds;
        if (limites) this.encuadrar(limites);
        else if (!this.vista) this.vista = { lat: -34.6, lng: -58.45, z: 10 };
        this.claveEncuadrada = clave;
        this.hayQueEncuadrar = false;
        this.botonZona.hidden = true;
        if (!this.abrirAlMostrar) this.cerrarVentanita();
      } catch (err) {
        this.pieInfo.textContent = (err as Error).message;
        return;
      }
    }
    this.dibujar();
    if (this.abrirAlMostrar && this.elegido) {
      this.abrirAlMostrar = false;
      this.abrirVentanita(this.elegido);
    }
    void this.cargarZonas();
    void this.cargarResultados();
    await this.cargarDatos();
  }

  /** Trae las zonas de todas las rutas, sin la busqueda ni los filtros (una vez). */
  private cargarZonas(): Promise<void> {
    if (!this.tieneColumna('ruta')) return Promise.resolve();
    this.zonasPromesa ??= (async () => {
      const cols = COLS_ZONA.filter((c) => this.tieneColumna(c));
      try {
        const res = await pedir('areas', { by: 'ruta', cols });
        this.zonas = res.areas.map((a) => aZona(a, cols));
        // Las grandes primero (las chicas quedan arriba y se pueden tocar): ordenadas una vez, no en cada cuadro.
        const area = (z: Zona): number => (z.caja0.x1 - z.caja0.x0) * (z.caja0.y1 - z.caja0.y0);
        this.zonasPorTamano = [...this.zonas].sort((x, y) => area(y) - area(x));
        const modo = this.modoColor();
        if (modo === 'lector') this.armarColorLector();
        if (modo === 'avance') void this.cargarLeidos();
        this.dibujarEncima();
        this.pintarLeyenda();
      } catch (err) {
        this.pieInfo.textContent = (err as Error).message;
        this.zonasPromesa = null; // se reintenta la proxima vez
      }
    })();
    return this.zonasPromesa;
  }

  /** Con busqueda o filtros, las rutas que tienen resultados: solo esas se pintan con su color. */
  private cargarResultados(): Promise<void> {
    const clave = this.claveConsulta();
    if (clave === this.claveResultados) return this.promesaResultados;
    this.claveResultados = clave;
    this.controlResultados?.abort();
    // Sin busqueda, filtros ni vista van todas las zonas con color.
    if (!this.o.conFiltro() || !this.tieneColumna('ruta')) {
      this.rutasConResultados = null;
      this.dibujarEncima();
      this.pintarLeyenda();
      return (this.promesaResultados = Promise.resolve());
    }
    const control = (this.controlResultados = new AbortController());
    this.promesaResultados = (async () => {
      try {
        const res = await pedir('facets', { ...this.o.consulta(), sort: [], col: 'ruta', limit: 5000, includeEmpty: false }, control.signal);
        if (control.signal.aborted) return;
        this.rutasConResultados = new Set(res.values.map((v) => v.value));
        this.dibujarEncima();
        this.pintarLeyenda();
      } catch (err) {
        if (!esCancelado(err)) this.pieInfo.textContent = (err as Error).message;
      }
    })();
    return this.promesaResultados;
  }

  /** Hay que centrar y remarcar rutas: `ruta:...`, el filtro de ruta o un numero que es una ruta. */
  private enfocaRutas(): boolean {
    if (this.o.consultaDeRuta()) return true;
    const n = this.o.numeroSolo();
    return n !== null && !!this.rutasConResultados?.has(n);
  }

  /** Rectangulo que abarca las zonas de las rutas con resultados (si son pocas). */
  private bboxDeRutas(): Bbox | null {
    const r = this.rutasConResultados;
    if (!r || r.size === 0 || r.size > 50) return null;
    let out: Bbox | null = null;
    for (const z of this.zonas) if (r.has(z.ruta)) out = unirBbox(out, z.bbox);
    return out;
  }

  private async cargarDatos(): Promise<void> {
    const bbox = this.bboxVisible();
    if (!bbox || !this.vista) return;
    this.control?.abort();
    const control = (this.control = new AbortController());
    const signal = control.signal;
    // Buscando una ruta, sin entrar en ella: solo la zona, sin sus medidores.
    if (this.medidoresOcultos()) {
      this.datos = null;
      this.pieInfo.textContent = this.o.esMovil() ? 'Tocá la ruta para ver sus medidores' : 'Tocá la ruta para ver sus medidores en el mapa';
      this.pintarFaltan();
      this.dibujarEncima();
      this.pintarLeyenda();
      return;
    }
    // Ya adentro: solo los de esa ruta (la busqueda puede traer varias).
    const abierta = this.rutaConMedidores();
    const base = this.o.consulta();
    const spec = abierta ? { ...base, filters: [...(base.filters ?? []), { col: 'ruta', kind: 'in' as const, values: [abierta] }] } : base;
    // En Reincidentes, los alfileres van del color de su grupo (visitas sin lectura).
    const g = this.o.grupos?.() ?? null;
    const colorBy = g ? g.col : ['estado_ruta', 'estado'].find((c) => this.tieneColumna(c));
    try {
      const pts = await pedir('points', { ...spec, bbox, limit: LIMITE_PUNTOS, ...(colorBy ? { colorBy } : {}), ...(g ? { grupos: g.grupos } : {}) }, signal);
      if (signal.aborted) return;
      let texto: string;
      if (pts.points) {
        const categorias = pts.categories ?? [];
        this.datos = { tipo: 'puntos', lugares: armarLugares(pts), categorias, pinturas: this.pinturasDe(categorias, g), cantidad: pts.count, grupos: g };
        texto = enPantalla(pts.count, this.o.esMovil());
      } else {
        // Muchos medidores: se ven solo las zonas; del motor, solo la cuenta.
        const res = await pedir('map', { ...spec, grid: 8, bbox }, signal);
        if (signal.aborted) return;
        this.datos = { tipo: 'muchos', cantidad: res.points };
        texto = enPantalla(res.points, this.o.esMovil());
      }
      this.pieInfo.textContent = this.sinResultados ? 'Sin resultados' : texto;
      this.pintarFaltan();
      this.dibujarEncima();
      this.pintarLeyenda();
    } catch (err) {
      if (esCancelado(err)) return;
      this.pieInfo.textContent = (err as Error).message;
    }
  }

  /**
   * El cartel de "no se encontro": que se busco, que probar y un boton para borrar la busqueda (o quitar los
   * filtros, si no hay texto). Solo sin ningun resultado y en el mapa principal.
   */
  private pintarVacio(): void {
    const ver = this.sinResultados && !!this.o.alQuitarBusqueda;
    this.vacio.hidden = !ver;
    if (!ver) return;
    vaciar(this.vacio);
    const texto = this.o.textoBuscado?.() ?? '';
    const largo = texto.length > 40 ? `${texto.slice(0, 40)}…` : texto;
    const boton = el('button.mapa-vacio-boton', { type: 'button' }, texto ? 'Borrar la búsqueda' : 'Quitar los filtros');
    boton.addEventListener('click', () => this.o.alQuitarBusqueda?.());
    this.vacio.append(
      el('div.mapa-vacio-titulo', null, texto ? `No se encontró «${largo}»` : 'No hay medidores con estos filtros'),
      el(
        'div.mapa-vacio-texto',
        null,
        texto ? (consejoCoordenadas(texto) ?? 'Revisá el número del medidor, o escribí la calle con la altura (por ejemplo: San Martín 1200).') : 'Probá quitando algún filtro.',
      ),
      boton,
    );
  }

  /** El pie "N sin ubicación": un boton que los muestra en la lista. */
  private pintarFaltan(): void {
    this.pieSin.hidden = this.faltan <= 0 || !this.o.alSinUbicacion || !!this.o.sinLista?.();
    this.pieSin.textContent = `${fmt(this.faltan)} sin ubicación`;
  }

  private async fila(rowId: number): Promise<string[]> {
    const hay = this.filasGuardadas.get(rowId);
    if (hay) return hay;
    const { values } = await pedir('row', { id: rowId });
    if (this.filasGuardadas.size > 500) this.filasGuardadas.clear();
    this.filasGuardadas.set(rowId, values);
    return values;
  }

  /** Valor de una columna por nombre, o '' si el archivo no la tiene. */
  private valor(values: string[], nombre: string): string {
    const col = this.o.meta.columns.find((c) => c.name === nombre);
    return col ? (values[col.index] ?? '') : '';
  }

  /** Medidor que haya debajo de (x, y): lo dibujado ultimo esta arriba. */
  private tocado(x: number, y: number): Toque | null {
    const punto = this.radioPunto() + 3;
    for (let i = this.dibujados.length - 1; i >= 0; i--) {
      const t = this.dibujados[i]!;
      if (t.alfiler) {
        if (Math.abs(x - t.x) <= ALFILER.r + 2 && y <= t.y + 2 && y >= t.y - ALFILER.h - ALFILER.r - 2) return t;
      } else if ((x - t.x) ** 2 + (y - t.y) ** 2 <= punto * punto) return t;
    }
    return null;
  }

  /** Zona que haya debajo de (x, y); si se superponen, la mas chica. */
  private zonaEn(x: number, y: number): Zona | null {
    for (let i = this.zonasDibujadas.length - 1; i >= 0; i--) {
      const d = this.zonasDibujadas[i]!;
      // Fuera de su rectangulo no puede estar adentro (asi no se recorre cada contorno).
      if (x < d.x0 || x > d.x1 || y < d.y0 || y > d.y1) continue;
      // Cada contorno por su lado (los de My Maps de una misma ruta pueden superponerse).
      for (let k = 0; k < d.zona.pantalla.length; k++) {
        const pts = d.zona.pantalla[k]!;
        const n = d.zona.largos[k]!;
        let adentro = false;
        for (let a = 0, b = n - 2; a < n; b = a, a += 2) {
          const ya = pts[a + 1]!;
          const yb = pts[b + 1]!;
          if (ya > y !== yb > y && x < ((pts[b]! - pts[a]!) * (y - ya)) / (yb - ya) + pts[a]!) adentro = !adentro;
        }
        if (adentro) return this.zonasDibujadas[i]!.zona;
      }
    }
    return null;
  }

  // ------------------------------------------------------------- ventanita

  private abrirVentanita(objetivo: Elegido): void {
    this.elegido = objetivo;
    this.cartel.hidden = true;
    if (objetivo.punto) {
      this.ventanita.hidden = false;
      this.llenarVentanitaDePunto(objetivo);
      this.dibujarEncima();
      this.ubicarVentanita();
      this.acomodarAlAbrir();
      return;
    }
    if (objetivo.zona) {
      this.llenarVentanitaDeZona(objetivo.zona);
      this.ventanita.hidden = false;
      this.dibujarEncima();
      this.ubicarVentanita();
      this.acomodarAlAbrir();
      return;
    }
    if (objetivo.filas.length === 0) {
      this.ventanita.hidden = true;
      this.dibujarEncima();
      return;
    }
    this.ventTitulo.textContent = '';
    vaciar(this.ventCuerpo);
    this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, 'Cargando…'));
    this.ventanita.hidden = false;
    this.dibujarEncima();
    void this.llenarVentanita(objetivo)
      .then(() => {
        if (this.elegido !== objetivo) return;
        this.ubicarVentanita();
        this.acomodarAlAbrir();
      })
      .catch((err: unknown) => {
        vaciar(this.ventCuerpo);
        this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, (err as Error).message));
      });
  }

  cerrarVentanita(): void {
    if (!this.elegido && this.ventanita?.hidden !== false) return;
    this.elegido = null;
    this.ventanita.hidden = true;
    this.dibujarEncima();
  }

  /** La ventanita sigue al punto cuando se mueve el mapa. */
  private ubicarVentanita(): void {
    const e = this.elegido;
    if (!e || this.ventanita.hidden || !this.vista) return;
    const p = this.aPantalla(e.lat, e.lng);
    this.ventanita.style.left = `${p.x}px`;
    // Sobre un medidor, arriba del alfiler; sobre una zona, donde se hizo clic.
    this.ventanita.style.top = `${p.y - (e.zona ? 10 : ALFILER_GRANDE.h + ALFILER_GRANDE.r + 8)}px`;
  }

  /** Ventanita de una zona: los datos de la ruta y como seguir. */
  private llenarVentanitaDeZona(zona: Zona): void {
    vaciar(this.ventCuerpo);
    this.ventTitulo.textContent = `Ruta ${zona.ruta}`;
    const i = zona.info;
    const est = i['estado_ruta'] ?? '';
    this.ventCuerpo.appendChild(el('div.mapa-vent-meta', null, zona.ciclo ? ciclo(zona.ciclo) : null, est ? estado(est) : null));
    const donde = lugarDe(i['localidad'] ?? '', i['partido'] ?? '');
    if (i['zona'] || donde) this.ventCuerpo.appendChild(el('div.mapa-vent-dir', null, [i['zona'], donde].filter(Boolean).join(' · ')));
    if (i['lector']) this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, `Lector: ${i['lector']}`));
    const p = this.avanceDe(zona);
    this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, p === null ? `${fmt(zona.cantidad)} medidores` : `${fmt(zona.cantidad)} medidores · ${fmt(this.leidos?.get(zona.ruta) ?? 0)} leídos (${Math.round(p * 100)} %)`));
    // De donde sale la forma y, si es del mapa, cuanto coincide con las lecturas.
    if (zona.origen === 'mapa') {
      const pct = zona.adentro === null ? null : Math.round(zona.adentro * 100);
      const texto = pct === null ? 'Zona del mapa (sus medidores no tienen coordenadas)' : `Zona del mapa: ${pct}% de sus medidores cae adentro`;
      this.ventCuerpo.appendChild(el(`div.mapa-vent-sub${pct !== null && pct < 80 ? '.is-aviso' : ''}`, null, texto));
    } else {
      this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, 'Zona calculada con las lecturas (la ruta no está en el mapa)'));
    }
    const sinLista = !!this.o.sinLista?.();
    const lista = el('button', { type: 'button' }, sinLista ? 'Ver sus medidores' : 'Ver medidores en la lista');
    lista.addEventListener('click', () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      this.cerrarVentanita();
      if (sinLista) this.o.alTocarZona(zona.ruta);
      else this.o.alVerRutaEnLista(zona.ruta);
    });
    const acercar = el('button', { type: 'button' }, 'Acercar');
    acercar.addEventListener('click', () => {
      this.cerrarVentanita();
      this.encuadrar(zona.bbox);
      this.dibujar();
      this.cargarEnUnRato();
      this.seMovio();
    });
    this.ventCuerpo.appendChild(el('div.mapa-vent-acciones', null, lista, acercar));
  }

  /**
   * Ventanita del punto pegado en el buscador (el usuario, 2026-12-18): las coordenadas, en que ruta cae (la zona
   * del mapa que lo tiene adentro), el medidor mas cercano (tocandolo, su ficha) y cuantos hay alrededor, con
   * "Medidores cerca" (la lista, como Cerca mio), "Ver la ruta" y "Como llegar". Lo de la ruta y los medidores llega
   * despues (las zonas se piden una vez; los medidores, con la vista y los filtros puestos).
   */
  private llenarVentanitaDePunto(objetivo: Elegido): void {
    const { lat, lng } = objetivo;
    vaciar(this.ventCuerpo);
    this.ventTitulo.textContent = textoDePunto(lat, lng);
    const ruta = el('div.mapa-vent-punto-ruta');
    // "El medidor mas cercano:" (o mientras tanto, que se esta buscando), el medidor y cuantos hay alrededor.
    const cerca = el('div.mapa-vent-sub', null, 'Buscando los medidores de alrededor…');
    const masCerca = el('div.mapa-vent-lista');
    const alrededor = el('div.mapa-vent-sub');
    const verCerca = el('button', { type: 'button', hidden: true }, 'Medidores cerca');
    verCerca.addEventListener('click', () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      this.o.alVerCercanos?.(lat, lng);
    });
    const verRuta = el('button', { type: 'button', hidden: true }, 'Ver la ruta');
    const llegar = el('a', { href: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, target: '_blank', rel: 'noopener noreferrer' }, 'Cómo llegar');
    this.ventCuerpo.append(el('div.mapa-vent-sub', null, 'Punto buscado'), ruta, cerca, masCerca, alrededor, el('div.mapa-vent-acciones', null, verCerca, verRuta, llegar));
    const sigue = (): boolean => this.elegido === objetivo && !this.ventanita.hidden;

    const enRuta = !this.tieneColumna('ruta')
      ? Promise.resolve()
      : this.cargarZonas().then(() => {
          if (!sigue()) return;
          const zona = this.zonaDelPunto(lat, lng);
          if (!zona) {
            ruta.appendChild(el('div.mapa-vent-sub', null, 'No cae adentro de ninguna ruta del mapa'));
            return;
          }
          ruta.appendChild(el('div.mapa-vent-meta', null, el('span.mapa-mono', null, `Ruta ${zona.ruta}`), zona.ciclo ? ciclo(zona.ciclo) : null));
          // La zona que se llama como la localidad o el partido ("OMBU" y "Ombu") no se repite; si es otra, en
          // mayuscula inicial (como en la ficha: mismoLugar en lib/formato.ts).
          const i = zona.info;
          const lugar = lugarDe(i['localidad'] ?? '', i['partido'] ?? '');
          const z = i['zona'] ?? '';
          const repetida = !z || mismoLugar(z, i['localidad'] ?? '') || mismoLugar(z, i['partido'] ?? '');
          const donde = [repetida ? '' : nombrePropio(z), lugar].filter(Boolean).join(' · ');
          if (donde) ruta.appendChild(el('div.mapa-vent-dir', null, donde));
          verRuta.hidden = false;
          verRuta.addEventListener('click', () => {
            if (document.fullscreenElement) void document.exitFullscreen();
            // Como tocar la zona: queda remarcada y se abre la ficha de la ruta (el alfiler del punto sigue).
            this.elegido = { lat, lng, filas: [], zona };
            this.ventanita.hidden = true;
            this.dibujarEncima();
            this.o.alTocarZona(zona.ruta);
          });
        });

    const conFiltro = this.o.conFiltro();
    const medidores = cercanosEscalonados(this.o.consulta(), this.o.meta, lat, lng).then(
      ({ lista, radio }) => {
        if (!sigue()) return;
        const filtros = conFiltro ? ' (con los filtros puestos)' : '';
        const primero = lista[0];
        if (!primero) {
          cerca.textContent = `Ningún medidor a menos de ${distancia(radio)}${filtros}`;
          return;
        }
        // El mas cercano, para tocarlo: pegando las coordenadas de un medidor, es ese.
        const v = (n: string): string => this.valor(primero.values, n);
        const item = el(
          'button.mapa-vent-item',
          { type: 'button', title: 'Ver todos los datos' },
          el('span.mapa-vent-dist', null, distancia(primero.metros)),
          el('b', null, v('medidor') || v('placa') || `Fila ${fmt(primero.rowId + 1)}`),
          el('span', null, nombrePropio(v('direccion'))),
        );
        item.addEventListener('click', () => this.abrirDesdeElMapa(primero.rowId, primero.values));
        masCerca.appendChild(item);
        cerca.textContent = `El medidor más cercano${filtros}:`;
        const a100 = lista.filter((c) => c.metros <= 100).length;
        if (a100 > 1) alrededor.textContent = `${fmt(a100)} medidores a menos de 100 m`;
        verCerca.hidden = !this.o.alVerCercanos;
      },
      (err: unknown) => {
        if (sigue()) cerca.textContent = `No se pudieron buscar los medidores de alrededor: ${(err as Error).message}`;
      },
    );
    // Con todo puesto la ventanita crecio: que siga entrando en la pantalla.
    void Promise.allSettled([enRuta, medidores]).then(() => {
      if (!sigue()) return;
      this.ubicarVentanita();
      this.acomodarAlAbrir();
    });
  }

  /** La zona (la ruta) donde cae un punto; si se superponen, la mas chica (como al tocar el mapa). */
  private zonaDelPunto(lat: number, lng: number): Zona | null {
    for (let i = this.zonasPorTamano.length - 1; i >= 0; i--) {
      const z = this.zonasPorTamano[i]!;
      const b = z.bbox;
      if (lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng) continue;
      // Cada contorno por su lado ([lat, lng, ...]; los de My Maps de una misma ruta pueden superponerse).
      for (const h of z.anillos) {
        let adentro = false;
        for (let a = 0, c = h.length - 2; a + 1 < h.length; c = a, a += 2) {
          const la = h[a]!;
          const lc = h[c]!;
          if (la > lat !== lc > lat && lng < ((h[c + 1]! - h[a + 1]!) * (lat - la)) / (lc - la) + h[a + 1]!) adentro = !adentro;
        }
        if (adentro) return z;
      }
    }
    return null;
  }

  /** Si la ventanita queda cortada, mueve el mapa para que entre (como Google). */
  private acomodarAlAbrir(): void {
    if (this.ventanita.hidden) return;
    const caja = this.wrap.getBoundingClientRect();
    const r = this.ventanita.getBoundingClientRect();
    // Celular: la ventanita va abajo, a lo ancho; se mueve el mapa para que el punto quede arriba de ella.
    if (this.o.esMovil() && this.elegido && this.vista) {
      const p = this.aPantalla(this.elegido.lat, this.elegido.lng);
      const libre = r.top - caja.top - 24;
      if (p.y > libre || p.y < 70) this.animarPaneo(0, Math.max(70, libre / 2) - p.y);
      return;
    }
    const arriba = 60; // deja libres los controles de arriba
    const lado = 12;
    let dx = 0;
    let dy = 0;
    if (r.top - caja.top < arriba) dy = arriba - (r.top - caja.top);
    if (r.left - caja.left < lado) dx = lado - (r.left - caja.left);
    else if (caja.right - r.right < lado) dx = -(lado - (caja.right - r.right));
    if (dx !== 0 || dy !== 0) this.animarPaneo(dx, dy);
  }

  private abrirDesdeElMapa(rowId: number, values: string[]): void {
    // La ficha es un panel de la pagina: en pantalla completa no se veria.
    if (document.fullscreenElement) void document.exitFullscreen();
    this.o.alAbrirFila(rowId, values);
  }

  private async llenarVentanita(objetivo: Elegido): Promise<void> {
    const llegar = el('a', { href: `https://www.google.com/maps/dir/?api=1&destination=${objetivo.lat},${objetivo.lng}`, target: '_blank', rel: 'noopener noreferrer' }, 'Cómo llegar');
    if (objetivo.filas.length === 1) {
      const id = objetivo.filas[0]!;
      const values = await this.fila(id);
      if (this.elegido !== objetivo) return;
      const v = (n: string): string => this.valor(values, n);
      vaciar(this.ventCuerpo);
      this.ventTitulo.textContent = v('medidor') ? `Medidor ${v('medidor')}` : `Fila ${fmt(id + 1)}`;
      const lugar = lugarDe(v('localidad'), v('partido'));
      if (v('direccion')) this.ventCuerpo.appendChild(el('div.mapa-vent-dir', null, nombrePropio(v('direccion'))));
      if (lugar) this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, lugar));
      const est = v('estado_ruta');
      if (v('ruta') || v('ciclo') || est) this.ventCuerpo.appendChild(el('div.mapa-vent-meta', null, v('ruta') ? el('span.mapa-mono', null, `Ruta ${v('ruta')}`) : null, v('ciclo') ? ciclo(v('ciclo')) : null, est ? estado(est) : null));
      if (v('lector')) this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, `Lector: ${v('lector')}`));
      if (!v('medidor') && !v('direccion')) {
        // Otro tipo de archivo: se muestran las primeras columnas.
        for (const c of this.o.meta.columns.filter((c) => c.kind !== 'geo').slice(0, 4)) {
          const valor = values[c.index] ?? '';
          if (valor) this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, `${c.label}: ${valor}`));
        }
      }
      const mas = el('button', { type: 'button' }, 'Ver todos los datos');
      mas.addEventListener('click', () => this.abrirDesdeElMapa(id, values));
      this.ventCuerpo.appendChild(el('div.mapa-vent-acciones', null, mas, llegar));
      return;
    }
    // Varios medidores en el mismo lugar (un edificio): la lista.
    const LIMITE = 25;
    const ids = objetivo.filas.slice(0, LIMITE);
    const filas = await Promise.all(ids.map((id) => this.fila(id)));
    if (this.elegido !== objetivo) return;
    vaciar(this.ventCuerpo);
    this.ventTitulo.textContent = `${fmt(objetivo.filas.length)} medidores en este punto`;
    // La direccion va de subtitulo solo si es la misma para todos (un edificio).
    const direcciones = new Set(filas.map((values) => this.valor(values, 'direccion')));
    const [direccion] = direcciones;
    if (direcciones.size === 1 && direccion) this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, direccion));
    const lista = el('div.mapa-vent-lista');
    ids.forEach((id, i) => {
      const values = filas[i]!;
      const est = this.valor(values, 'estado_ruta');
      const item = el('button.mapa-vent-item', { type: 'button', title: 'Ver todos los datos' }, el('b', null, this.valor(values, 'medidor') || `Fila ${fmt(id + 1)}`), el('span', null, nombrePropio(this.valor(values, 'direccion'))), est ? estado(est) : null);
      item.addEventListener('click', () => this.abrirDesdeElMapa(id, values));
      lista.appendChild(item);
    });
    this.ventCuerpo.appendChild(lista);
    if (objetivo.filas.length > LIMITE) this.ventCuerpo.appendChild(el('div.mapa-vent-sub', null, `y ${fmt(objetivo.filas.length - LIMITE)} más`));
    this.ventCuerpo.appendChild(el('div.mapa-vent-acciones', null, llegar));
  }

  // ---------------------------------------------------------------- interaccion

  private prepararInteraccion(): void {
    const lienzo = this.lienzo;
    let arrastre: { x: number; y: number; cx: number; cy: number; movido: boolean; caja: HTMLElement | null } | null = null;
    let claveCartel = '';
    // Dedos apoyados (pantalla tactil) y el pellizco en curso: el punto del mapa
    // que estaba entre los dos dedos queda siempre entre los dos dedos.
    const dedos = new Map<number, { x: number; y: number }>();
    let pellizco: { dist: number; z: number; ancla: { lat: number; lng: number } } | null = null;
    // Despues de un pellizco, el dedo que queda no mueve el mapa ni cuenta como toque.
    let finPellizco = false;
    let ultimoToque = { t: 0, x: 0, y: 0 };
    let zoomTactil = 0;
    const entreDedos = (): { x: number; y: number; d: number } => {
      const [a, b] = [...dedos.values()] as [{ x: number; y: number }, { x: number; y: number }];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    };
    // Donde esta el mapa en la pantalla: se mide al apoyar el dedo (o al entrar el mouse) y cuando cambia de tamano, no
    // en cada movimiento (medir mientras se arrastra obligaba a recalcular la pagina en cada cuadro).
    const local = (ev: MouseEvent): { x: number; y: number } => {
      const r = (this.caja ??= this.wrap.getBoundingClientRect());
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    lienzo.addEventListener('pointerenter', () => {
      this.caja = null;
    });
    const mostrarCartel = (lineas: Array<string | HTMLElement>, x: number, y: number): void => {
      vaciar(this.cartel);
      for (const l of lineas) this.cartel.appendChild(typeof l === 'string' ? el('div', null, l) : l);
      this.cartel.style.left = `${x}px`;
      this.cartel.style.top = `${y}px`;
      this.cartel.hidden = false;
    };

    lienzo.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || !this.vista) return;
      if (dedos.size === 0) this.caja = null;
      dedos.set(ev.pointerId, local(ev));
      if (dedos.size === 2) {
        // Segundo dedo: empieza el pellizco y se deja de arrastrar.
        lienzo.setPointerCapture(ev.pointerId);
        const m = entreDedos();
        pellizco = { dist: m.d, z: this.vista.z, ancla: this.aGeo(m.x, m.y) };
        arrastre?.caja?.remove();
        arrastre = null;
        lienzo.classList.remove('is-arrastrando');
        this.cartel.hidden = true;
        return;
      }
      if (dedos.size > 2 || finPellizco) return;
      this.wrap.focus({ preventScroll: true });
      lienzo.setPointerCapture(ev.pointerId);
      const p = local(ev);
      const c = proyectar(this.vista.lat, this.vista.lng, this.vista.z);
      arrastre = { x: p.x, y: p.y, cx: c.x, cy: c.y, movido: false, caja: null };
      if (ev.shiftKey) {
        arrastre.caja = el('div.mapa-seleccion');
        this.wrap.appendChild(arrastre.caja);
      }
      this.cartel.hidden = true;
    });

    lienzo.addEventListener('pointermove', (ev) => {
      const p = local(ev);
      if (dedos.has(ev.pointerId)) dedos.set(ev.pointerId, p);
      if (pellizco && this.vista && dedos.size >= 2) {
        const m = entreDedos();
        const z = this.limitarZ(pellizco.z + Math.log2(m.d / pellizco.dist));
        const a = proyectar(pellizco.ancla.lat, pellizco.ancla.lng, z);
        const nc = desproyectar(a.x - (m.x - this.tamano.w / 2), a.y - (m.y - this.tamano.h / 2), z);
        this.vista = { lat: nc.lat, lng: nc.lng, z };
        // Un dibujo por cuadro (si llegan varios movimientos juntos, se dibuja el ultimo).
        this.pedirDibujo();
        return;
      }
      // Con el dedo no hay "pasar por encima": los carteles son del mouse.
      if (ev.pointerType === 'touch' && !arrastre) return;
      if (arrastre && this.vista) {
        const dx = p.x - arrastre.x;
        const dy = p.y - arrastre.y;
        if (!arrastre.movido && dx * dx + dy * dy < 16) return;
        arrastre.movido = true;
        if (arrastre.caja) {
          arrastre.caja.style.left = `${Math.min(arrastre.x, p.x)}px`;
          arrastre.caja.style.top = `${Math.min(arrastre.y, p.y)}px`;
          arrastre.caja.style.width = `${Math.abs(dx)}px`;
          arrastre.caja.style.height = `${Math.abs(dy)}px`;
          return;
        }
        lienzo.classList.add('is-arrastrando');
        const nc = desproyectar(arrastre.cx - dx, arrastre.cy - dy, this.vista.z);
        this.vista = { ...this.vista, lat: nc.lat, lng: nc.lng };
        this.pedirDibujo();
        return;
      }

      // El punto pegado va arriba de todo: su cartel antes que el de un medidor o una zona.
      if (this.tocaPunto(p.x, p.y)) {
        lienzo.style.cursor = 'pointer';
        if (this.zonaBajoElMouse) {
          this.zonaBajoElMouse = null;
          this.dibujarEncima();
        }
        if (claveCartel === 'punto') return;
        claveCartel = 'punto';
        const s = this.aPantalla(this.punto!.lat, this.punto!.lng);
        mostrarCartel([el('b', null, 'Punto buscado'), textoDePunto(this.punto!.lat, this.punto!.lng)], s.x, s.y - ALFILER_GRANDE.h - ALFILER_GRANDE.r - 4);
        return;
      }
      const toque = this.tocado(p.x, p.y);
      const zona = toque ? null : this.zonaEn(p.x, p.y);
      lienzo.style.cursor = toque || zona ? 'pointer' : '';
      if (zona !== this.zonaBajoElMouse) {
        this.zonaBajoElMouse = zona;
        this.dibujarEncima();
      }
      if (!toque) {
        if (!zona) {
          claveCartel = '';
          this.cartel.hidden = true;
          return;
        }
        // El cartel de la zona sigue al mouse.
        claveCartel = `a${zona.ruta}`;
        const lineas: Array<string | HTMLElement> = [el('b', null, `Ruta ${zona.ruta}${zona.ciclo ? ` · ${zona.ciclo}` : ''}`)];
        lineas.push([`${fmt(zona.cantidad)} medidores`, zona.info['estado_ruta']].filter(Boolean).join(' · '));
        if (zona.origen === 'lecturas') lineas.push('Zona calculada con las lecturas');
        mostrarCartel(lineas, p.x, p.y - 12);
        return;
      }
      const clave = `p${toque.lugar.filas[0]}`;
      if (clave === claveCartel) return;
      claveCartel = clave;
      const arriba = toque.alfiler ? toque.y - ALFILER.h - ALFILER.r - 4 : toque.y - this.radioPunto() - 4;
      if (toque.lugar.filas.length > 1) {
        mostrarCartel([el('b', null, `${fmt(toque.lugar.filas.length)} medidores en este punto`)], toque.x, arriba);
        return;
      }
      void this.fila(toque.lugar.filas[0]!).then((values) => {
        if (claveCartel !== clave) return;
        const medidor = this.valor(values, 'medidor');
        const direccion = nombrePropio(this.valor(values, 'direccion'));
        const lineas = medidor || direccion ? [el('b', null, medidor ? `Medidor ${medidor}` : direccion), medidor ? direccion : ''] : [values.find(Boolean) ?? ''];
        mostrarCartel(
          lineas.filter((l) => l !== ''),
          toque.x,
          arriba,
        );
      });
    });

    // Se levanta un dedo: si era un pellizco, termina (y el resto no cuenta como toque ni arrastre).
    const soltarDedo = (ev: PointerEvent): void => {
      dedos.delete(ev.pointerId);
      if (pellizco) {
        if (dedos.size < 2) {
          pellizco = null;
          finPellizco = dedos.size > 0;
          this.cargarEnUnRato();
          this.seMovio();
        }
        ev.stopImmediatePropagation();
      } else if (finPellizco) {
        finPellizco = dedos.size > 0;
        ev.stopImmediatePropagation();
      }
    };
    lienzo.addEventListener('pointerup', soltarDedo);
    lienzo.addEventListener('pointercancel', (ev) => {
      soltarDedo(ev);
      if (!arrastre) return;
      arrastre.caja?.remove();
      arrastre = null;
      lienzo.classList.remove('is-arrastrando');
      this.cargarEnUnRato();
    });

    lienzo.addEventListener('pointerup', (ev) => {
      if (!arrastre || !this.vista) return;
      const d = arrastre;
      arrastre = null;
      lienzo.classList.remove('is-arrastrando');
      const p = local(ev);
      if (d.caja) {
        // Shift + arrastrar: acercar a ese rectangulo.
        d.caja.remove();
        const w = Math.abs(p.x - d.x);
        const h = Math.abs(p.y - d.y);
        if (w < 6 || h < 6) return;
        const no = this.aGeo(Math.min(d.x, p.x), Math.min(d.y, p.y));
        const se = this.aGeo(Math.max(d.x, p.x), Math.max(d.y, p.y));
        this.encuadrar({ minLat: se.lat, maxLat: no.lat, minLng: no.lng, maxLng: se.lng });
        this.dibujar();
        this.cargarEnUnRato();
        this.seMovio();
        return;
      }
      if (d.movido) {
        this.cargarEnUnRato();
        this.seMovio();
        return;
      }
      // Doble toque con el dedo: acerca, como en Google Maps.
      if (ev.pointerType === 'touch') {
        const ahora = performance.now();
        if (ahora - ultimoToque.t < 320 && Math.hypot(p.x - ultimoToque.x, p.y - ultimoToque.y) < 30) {
          ultimoToque = { t: 0, x: 0, y: 0 };
          zoomTactil = ahora;
          this.animarZoom(+1, p.x, p.y);
          this.seMovio();
          return;
        }
        ultimoToque = { t: ahora, x: p.x, y: p.y };
      }
      if (this.tocaPunto(p.x, p.y)) {
        this.abrirVentanita({ lat: this.punto!.lat, lng: this.punto!.lng, filas: [], punto: true });
        return;
      }
      const toque = this.tocado(p.x, p.y);
      if (toque) {
        this.abrirVentanita({ lat: toque.lugar.lat, lng: toque.lugar.lng, filas: toque.lugar.filas });
        return;
      }
      const zona = this.zonaEn(p.x, p.y);
      if (zona) {
        // La ruta queda remarcada y sus medidores se listan en la ficha de la ruta
        // (que ya muestra lo de la ventanita, asi que esa no se abre).
        const en = this.aGeo(p.x, p.y);
        this.elegido = { lat: en.lat, lng: en.lng, filas: [], zona };
        this.ventanita.hidden = true;
        this.cartel.hidden = true;
        this.dibujarEncima();
        // Buscando esta ruta, tocarla es entrar en ella: aparecen sus medidores.
        if (this.enfocaRutas() && this.rutasConResultados?.has(zona.ruta)) this.abrirRuta(zona.ruta);
        this.o.alTocarZona(zona.ruta);
        return;
      }
      this.cerrarVentanita();
    });

    lienzo.addEventListener('pointerleave', () => {
      if (!arrastre) this.cartel.hidden = true;
      claveCartel = '';
      if (this.zonaBajoElMouse) {
        this.zonaBajoElMouse = null;
        this.dibujarEncima();
      }
    });

    lienzo.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault();
        if (!this.vista) return;
        const p = local(ev);
        this.cartel.hidden = true;
        this.seMovio();
        // Rueda de mouse: salta de a un nivel entero, como Google Maps. Touchpad
        // (desplazamientos chicos y seguidos): zoom continuo.
        if (ev.deltaMode === 1 || Math.abs(ev.deltaY) >= 50) {
          const ahora = performance.now();
          if (ahora - this.ultimaRueda < 250) return;
          this.ultimaRueda = ahora;
          this.animarZoom(ev.deltaY < 0 ? +1 : -1, p.x, p.y);
          return;
        }
        cancelAnimationFrame(this.animacion);
        this.zoomEn(this.vista.z - ev.deltaY / 240, p.x, p.y);
        this.pedirDibujo();
        this.cargarEnUnRato();
      },
      { passive: false },
    );

    lienzo.addEventListener('dblclick', (ev) => {
      // El doble toque ya acerco (algunos navegadores tambien mandan dblclick).
      if (performance.now() - zoomTactil < 600) return;
      const p = local(ev);
      this.animarZoom(ev.shiftKey ? -1 : +1, p.x, p.y);
      this.seMovio();
    });

    // Teclado, con el mapa enfocado: flechas para moverse, + y - para el zoom.
    this.wrap.addEventListener('keydown', (ev) => {
      if (ev.target !== this.wrap || !this.vista) return;
      const paso = 120;
      const movimientos: Record<string, [number, number]> = { ArrowLeft: [paso, 0], ArrowRight: [-paso, 0], ArrowUp: [0, paso], ArrowDown: [0, -paso] };
      const mov = movimientos[ev.key];
      if (mov) this.animarPaneo(mov[0], mov[1]);
      else if (ev.key === '+' || ev.key === '=') this.animarZoom(+1);
      else if (ev.key === '-' || ev.key === '_') this.animarZoom(-1);
      else if (ev.key === 'Escape' && this.elegido) {
        this.cerrarVentanita();
        ev.stopPropagation();
        return;
      } else return;
      ev.preventDefault();
      this.seMovio();
    });
  }

  /** "Buscar en esta zona": la vista actual pasa a ser un filtro de latitud y longitud. */
  private filtrarZona(): void {
    const b = this.bboxVisible();
    if (!b || !this.o.alFiltrarZona) return;
    this.o.alFiltrarZona(b);
    // La vista ya es la zona: no hace falta volver a encuadrar.
    this.claveEncuadrada = this.claveConsulta();
    this.botonZona.hidden = true;
  }
}

// ------------------------------------------------------------------ ayudas

const ids = new WeakMap<object, number>();
let ultimoId = 0;
/** Un numero fijo para cada objeto (para saber si cambio, sin compararlo entero); 0 si no hay. */
function idDe(o: object | null | undefined): number {
  if (!o) return 0;
  let id = ids.get(o);
  if (id === undefined) {
    id = ++ultimoId;
    ids.set(o, id);
  }
  return id;
}

/** Un rgba() ya armado (en cada cuadro se piden los mismos miles de veces: las zonas de cada ciclo). */
const rgbas = new Map<string, string>();
function rgbaGuardado(hex: string, alfa: number, tono = 0): string {
  const clave = `${hex}|${alfa}|${tono}`;
  let v = rgbas.get(clave);
  if (v === undefined) {
    if (rgbas.size > 4000) rgbas.clear();
    v = rgba(hex, alfa, tono);
    rgbas.set(clave, v);
  }
  return v;
}

/** El ancho de un texto con la letra que tiene puesta el lienzo (medido una vez: los rotulos se repiten en cada cuadro). */
const anchos = new Map<string, number>();
function anchoDe(ctx: CanvasRenderingContext2D, texto: string): number {
  const clave = `${ctx.font}|${texto}`;
  let w = anchos.get(clave);
  if (w === undefined) {
    if (anchos.size > 8000) anchos.clear();
    w = ctx.measureText(texto).width;
    anchos.set(clave, w);
  }
  return w;
}

/**
 * Un punto o un alfiler ya dibujado en un lienzo chico, a la resolucion de la
 * pantalla: dibujar cada uno con su sombra en cada cuadro (cientos o miles al
 * mover el mapa) era de lo mas caro en un celular. `ax`/`ay`: donde cae el
 * centro del punto o la punta del alfiler, en pixeles CSS desde la esquina.
 */
interface Figura {
  lienzo: HTMLCanvasElement;
  w: number;
  h: number;
  ax: number;
  ay: number;
}

const figurasHechas = new Map<string, Figura>();

/** La figura de un punto (radio `r`) o de un alfiler (cabeza `r`, altura `h`) de ese color, dibujada la primera vez que se pide. */
function figuraDe(tipo: 'punto' | 'alfiler', fill: string, dark: string, r: number, h: number, dpr: number): Figura {
  const clave = `${tipo}|${fill}|${dark}|${r}|${h}|${dpr}`;
  const hecha = figurasHechas.get(clave);
  if (hecha) return hecha;
  // Lugar alrededor para el borde y, en el alfiler, la sombra (3 px de desenfoque, 1 hacia abajo).
  const m = tipo === 'alfiler' ? 6 : 2;
  const ancho = 2 * r + 2 * m;
  const alto = tipo === 'alfiler' ? h + r + 2 * m : 2 * r + 2 * m;
  const ax = m + r;
  const ay = tipo === 'alfiler' ? m + h + r : m + r;
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.ceil(ancho * dpr);
  lienzo.height = Math.ceil(alto * dpr);
  const ctx = lienzo.getContext('2d');
  if (ctx) {
    // Igual que en el lienzo del mapa (la misma escala): la sombra y los bordes salen iguales.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (tipo === 'alfiler') dibujarAlfiler(ctx, ax, ay, { fill, dark }, { r, h });
    else dibujarPunto(ctx, ax, ay, r, fill);
  }
  const f: Figura = { lienzo, w: lienzo.width / dpr, h: lienzo.height / dpr, ax, ay };
  if (figurasHechas.size > 300) figurasHechas.clear();
  figurasHechas.set(clave, f);
  return f;
}

/** Copia una figura con su ancla en (x, y), justo sobre los pixeles de la pantalla (asi no se ve borrosa). */
function ponerFigura(ctx: CanvasRenderingContext2D, f: Figura, x: number, y: number, dpr: number): void {
  ctx.drawImage(f.lienzo, Math.round((x - f.ax) * dpr) / dpr, Math.round((y - f.ay) * dpr) / dpr, f.w, f.h);
}

function dibujarPunto(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
}

/** Alfiler como el de Google Maps, con la punta en (x, y). */
function dibujarAlfiler(ctx: CanvasRenderingContext2D, x: number, y: number, pintura: { fill: string; dark: string }, { r, h }: { r: number; h: number }): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = 'rgba(0,0,0,.3)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-r * 0.25, -h * 0.35, -r, -h + r * 0.92, -r, -h);
  ctx.arc(0, -h, r, Math.PI, 0);
  ctx.bezierCurveTo(r, -h + r * 0.92, r * 0.25, -h * 0.35, 0, 0);
  ctx.closePath();
  ctx.fillStyle = pintura.fill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 1;
  ctx.strokeStyle = pintura.dark;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -h, r * 0.38, 0, Math.PI * 2);
  ctx.fillStyle = pintura.dark;
  ctx.fill();
  ctx.restore();
}

/** Circulito blanco con la cantidad de medidores de un mismo lugar. */
function dibujarCuenta(ctx: CanvasRenderingContext2D, x: number, y: number, n: number): void {
  const texto = n > 99 ? '99+' : String(n);
  ctx.font = `bold 9px ${LETRA}`;
  const r = Math.max(7, ctx.measureText(texto).width / 2 + 3);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0,0,0,.35)';
  ctx.stroke();
  ctx.fillStyle = '#202124';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, x, y + 0.5);
}

/** Junta los medidores que comparten coordenadas; los del norte van primero (quedan debajo). */
function armarLugares(res: PointsResponse): Lugar[] {
  const pts = res.points ?? [];
  const porCoord = new Map<string, Lugar>();
  for (let i = 0, k = 0; i < pts.length; i += 3, k++) {
    const clave = `${pts[i]},${pts[i + 1]}`;
    let lugar = porCoord.get(clave);
    if (!lugar) {
      // Proyectado una vez al mundo a zoom 0: al mover el mapa solo se escala y se corre.
      const w = proyectar(pts[i]!, pts[i + 1]!, 0);
      lugar = { lat: pts[i]!, lng: pts[i + 1]!, wx: w.x, wy: w.y, filas: [], cat: res.cats?.[k] ?? -1 };
      porCoord.set(clave, lugar);
    }
    lugar.filas.push(pts[i + 2]!);
  }
  return [...porCoord.values()].sort((a, b) => b.lat - a.lat);
}

function aZona(a: Area, cols: string[]): Zona {
  const info: Record<string, string> = {};
  cols.forEach((c, i) => (info[c] = a.values[i] ?? ''));
  const bbox: Bbox = { minLat: Infinity, maxLat: -Infinity, minLng: Infinity, maxLng: -Infinity };
  // El rotulo va en el centro de masa del contorno mas grande (alcanza con tomar lat/lng como plano).
  let mejor = { tamano: -1, lat: 0, lng: 0 };
  for (const h of a.rings) {
    let area2 = 0;
    let cx = 0;
    let cy = 0;
    const n = h.length / 2;
    for (let i = 0; i < n; i++) {
      const la = h[i * 2]!;
      const lo = h[i * 2 + 1]!;
      bbox.minLat = Math.min(bbox.minLat, la);
      bbox.maxLat = Math.max(bbox.maxLat, la);
      bbox.minLng = Math.min(bbox.minLng, lo);
      bbox.maxLng = Math.max(bbox.maxLng, lo);
      const j = (i + 1) % n;
      const f = lo * h[j * 2]! - h[j * 2 + 1]! * la;
      area2 += f;
      cx += (lo + h[j * 2 + 1]!) * f;
      cy += (la + h[j * 2]!) * f;
    }
    if (Math.abs(area2) > mejor.tamano && Math.abs(area2) > 1e-14) mejor = { tamano: Math.abs(area2), lat: cy / (3 * area2), lng: cx / (3 * area2) };
  }
  const centro = mejor.tamano > 0 ? { lat: mejor.lat, lng: mejor.lng } : { lat: (bbox.minLat + bbox.maxLat) / 2, lng: (bbox.minLng + bbox.maxLng) / 2 };
  const c = info['ciclo'] ?? '';
  // Los contornos proyectados una vez (en cada cuadro solo se escalan y se corren) y lugar para los de la pantalla.
  const mundo = a.rings.map((h) => {
    const out = new Float64Array(h.length);
    for (let i = 0; i + 1 < h.length; i += 2) {
      const p = proyectar(h[i]!, h[i + 1]!, 0);
      out[i] = p.x;
      out[i + 1] = p.y;
    }
    return out;
  });
  const no = proyectar(bbox.maxLat, bbox.minLng, 0);
  const se = proyectar(bbox.minLat, bbox.maxLng, 0);
  return {
    ruta: a.key,
    ciclo: c,
    cantidad: a.count,
    info,
    anillos: a.rings,
    origen: a.source,
    adentro: a.inside,
    bbox,
    centro,
    color: c ? colorDeCiclo(c) : GRIS,
    mundo,
    pantalla: mundo.map((m) => new Float64Array(m.length)),
    largos: mundo.map(() => 0),
    caja0: { x0: no.x, y0: no.y, x1: se.x, y1: se.y },
    centro0: proyectar(centro.lat, centro.lng, 0),
  };
}
