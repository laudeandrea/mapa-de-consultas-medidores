/*
 * Mails y telefonos de clientes en los textos libres (lo que escribe el
 * lector en un ordenativo: "Se llamo al tel 11...", un mail): no se publican
 * en la pagina web (el usuario, 2026-10-06: "No se supone que se vean mails ni
 * telefonos en el mapa de consultas"). npm run publicar tapa cada texto de lo
 * que sube (sinContactos en paquete.ts); en la PC se sigue viendo completo.
 *
 * Se tapan:
 * - los mails;
 * - los telefonos: con una palabra adelante ("tel", "cel", "whatsapp"...), un
 *   celular de Buenos Aires con separadores ("11 4567-8901", "15-4567-8901")
 *   y un fijo "4567-8901";
 * - cualquier numero de 10 cifras o mas (un telefono con su caracteristica,
 *   sin separadores, o una cuenta de cliente);
 * - los DNI y CUIT (el consejo de revision, 2026-11-21): con la palabra
 *   adelante ("DNI 12345678", "documento: 12.345.678"), con puntos
 *   ("12.345.678": un medidor no se escribe asi) y el CUIT con guiones
 *   ("20-12345678-3"); un DNI suelto de 7 u 8 cifras no se distingue de un
 *   numero de medidor y queda;
 * - el nombre que sigue a "Sr.", "Sra.", "Señor" o "Señora" (una o dos
 *   palabras: "Sra. Marta Gomez atiende" -> "Sra. (nombre oculto) atiende").
 *   "Don" y "Doña" no: hay calles que empiezan asi (Don Bosco).
 * Un valor que es solo un numero (una coordenada, un codigo) no se toca: no
 * es un texto libre. Los numeros de medidor (hasta 9 cifras: "900000123"),
 * los estados y las fechas quedan como estan; las columnas placa y medidor no
 * se tocan nunca (COLUMNAS_IDENTIFICADOR).
 */

export const MAIL_OCULTO = '(mail oculto)';
export const TELEFONO_OCULTO = '(teléfono oculto)';
export const NUMERO_OCULTO = '(número oculto)';
export const DNI_OCULTO = '(DNI oculto)';
export const NOMBRE_OCULTO = '(nombre oculto)';

/** Las columnas que identifican un medidor: nunca se tapan (hay placas de 9 cifras, "900000123-329"). */
export const COLUMNAS_IDENTIFICADOR = ['placa', 'medidor'];

const MAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
/** "tel: 11 4567-8901", "Se llamo al telefono 1145678901", "cel.15-4567-8901", "whatsapp 11..." */
const CON_PALABRA = /\b(tel[eé]fonos?|tel|cel(?:ular)?|whats?app|wsp|wpp)(\s*[.:]?\s*)\+?\d[\d\s./-]{5,}\d/gi;
/** "11 4567-8901", "+54 9 11 4567 8901", "15-4567-8901" (con separadores: sin ellos lo tapa DIEZ_CIFRAS). */
const CELULAR = /(?<!\d)(?:\+?54[\s-]?)?(?:9[\s-]?)?(?:11|15)[\s-]\d{4}[\s-]?\d{4}(?!\d)/g;
/** "4567-8901", pero no "2025-2026". */
const FIJO = /(?<![\d-])(\d{4})-(\d{4})(?![\d-])/g;
const DIEZ_CIFRAS = /\d{10,}/g;
const SOLO_NUMERO = /^\s*-?\d+(?:[.,]\d+)?\s*$/;
/** "DNI 12345678", "D.N.I.: 12.345.678", "documento nro 1234567". */
const DNI_CON_PALABRA = /\b(d\.?\s?n\.?\s?i\.?|documento)(\s*(?:n[°º.]?|nro\.?|n[uú]mero)?\s*[.:]?\s*)\d{1,2}\.?\d{3}\.?\d{3}(?![\d.])/gi;
/** "12.345.678" (un DNI con puntos). */
const DNI_CON_PUNTOS = /(?<![\d.,])\d{1,2}\.\d{3}\.\d{3}(?![\d.,])/g;
/** "20-12345678-3" (CUIT o CUIL). */
const CUIT = /(?<![\d-])(?:20|23|24|27|30|33|34)-\d{8}-\d(?![\d-])/g;
/** Las palabras que siguen a "Sra." y no son un nombre ("Sra. dice que...", "Sr. dueño"). */
const NO_NOMBRE = new Set(
  'a al ante atiende con de del dice dueña dueño e el en encargada encargado es esta está indica informa inquilina inquilino la las le lo los manifiesta me no nos o para pide por propietaria propietario que quien se su sus vecina vecino y'.split(' '),
);
/** "Sr.", "Sra", "señor", "señora" y hasta dos palabras despues. */
const TRATAMIENTO = /\b(sra?\.?|se[ñn]ora?)(\s+)([a-záéíóúñü]+)(?:(\s+)([a-záéíóúñü]+))?/gi;

/** El nombre despues de "Sr."/"Sra." tapado (ver arriba). */
function taparNombres(texto: string): string {
  return texto.replace(TRATAMIENTO, (todo, trato: string, esp: string, a: string, esp2: string | undefined, b: string | undefined) => {
    if (NO_NOMBRE.has(a.toLowerCase())) return todo;
    const resto = b && !NO_NOMBRE.has(b.toLowerCase()) ? '' : b ? `${esp2}${b}` : '';
    return `${trato}${esp}${NOMBRE_OCULTO}${resto}`;
  });
}

/** Las columnas de direcciones: ahi "Señora" es parte de una calle ("Nuestra Señora del Rosario"), no un trato. */
export const esColumnaDeLugar = (columna: string): boolean => /direccion|calle|entre|localidad|partido|barrio|zona/i.test(columna);

/** El texto sin mails, telefonos, DNI ni nombres de personas (ver arriba); `nombres` false: sin tapar nombres (una direccion). */
export function taparContactos(texto: string, { nombres = true }: { nombres?: boolean } = {}): string {
  if (!texto || SOLO_NUMERO.test(texto)) return texto;
  const sinNombres = nombres && /s[re]/i.test(texto) ? taparNombres(texto) : texto;
  if (!/[\d@]/.test(sinNombres)) return sinNombres;
  return sinNombres
    .replace(MAIL, MAIL_OCULTO)
    .replace(DNI_CON_PALABRA, (_t, palabra: string, medio: string) => `${palabra}${medio}${DNI_OCULTO}`)
    .replace(CUIT, DNI_OCULTO)
    .replace(DNI_CON_PUNTOS, DNI_OCULTO)
    .replace(CON_PALABRA, (_t, palabra: string, medio: string) => `${palabra}${medio}${TELEFONO_OCULTO}`)
    .replace(CELULAR, TELEFONO_OCULTO)
    .replace(FIJO, (t, a: string, b: string) => (/^(19|20)\d\d$/.test(a) && /^(19|20)\d\d$/.test(b) ? t : TELEFONO_OCULTO))
    .replace(DIEZ_CIFRAS, NUMERO_OCULTO);
}
