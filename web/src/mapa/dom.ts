import { TRAZOS } from '../tema/Icono';
import type { NombreIcono } from '../tema/Icono';
import { tonoDe } from '../lib/estados';
import { colorDeCiclo } from '../lib/ciclos';

/*
 * Lo minimo para armar a mano los controles del mapa (el mapa se dibuja fuera
 * de React: un lienzo, mosaicos y unos pocos botones que se actualizan a cada
 * movimiento). Las mismas piezas que el resto de la pagina: iconos de trazo,
 * luces de estado con su texto y el ciclo con su color.
 */

type Atributos = Record<string, string | number | boolean | undefined>;

/** Crea un elemento: `el('div.mapa-boton', { title }, 'texto', otroNodo)`. */
export function el(spec: string, attrs?: Atributos | null, ...hijos: Array<Node | string | number | null | undefined | false>): HTMLElement {
  const [tagId, ...clases] = spec.split('.');
  const nodo = document.createElement(tagId || 'div');
  if (clases.length) nodo.className = clases.join(' ');
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === false) continue;
    if (v === true) nodo.setAttribute(k, '');
    else nodo.setAttribute(k, String(v));
  }
  for (const h of hijos) {
    if (h === null || h === undefined || h === false) continue;
    nodo.appendChild(typeof h === 'object' ? h : document.createTextNode(String(h)));
  }
  return nodo;
}

export function vaciar(nodo: Element): void {
  while (nodo.firstChild) nodo.removeChild(nodo.firstChild);
}

const SVG = 'http://www.w3.org/2000/svg';

/** Un icono de trazo (los mismos de Icono.tsx). */
export function icono(nombre: NombreIcono, t = 18): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(t));
  svg.setAttribute('height', String(t));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', TRAZOS[nombre]);
  svg.appendChild(path);
  return svg;
}

/** Un estado con su luz y el texto tal cual. */
export function estado(valor: string): HTMLElement {
  const tono = tonoDe(valor);
  return el('span.mapa-estado', { title: valor }, el(`i.mapa-luz.mapa-luz-${tono}`), valor || '(vacío)');
}

/** El ciclo: el numero con su color en un cuadradito. */
export function ciclo(valor: string): HTMLElement {
  const marca = el('i');
  marca.style.background = colorDeCiclo(valor);
  return el('span.mapa-ciclo', { title: `Ciclo ${valor}` }, marca, valor);
}
