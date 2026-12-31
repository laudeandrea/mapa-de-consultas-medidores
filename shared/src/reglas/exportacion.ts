/*
 * Todo lo que se exporta (CSV, Excel, PDF) dice quien lo bajo y cuando: son
 * datos personales y el archivo puede circular por fuera. Lo usan el servidor
 * de la PC (el CSV entero) y la pagina (lo que arma en el navegador).
 */

/** "Exportado por ana@mail.com el 26/09/2026 10:15. Datos personales: no compartir." */
export function marcaExportacion(quien: string, cuando: string): string {
  return `Exportado por ${quien} el ${cuando}. Datos personales: no compartir.`;
}

/** Un numero como lo escribe el reporte (-34.6372189, +5, 1.234,5): no es una formula. */
const NUMERO = /^[+-]?(?=[\d.,]*\d)[\d.,]+([eE][+-]?\d+)?$/;

/**
 * Un texto que Excel tomaria como formula al abrir el CSV (empieza con =, +,
 * -, @, tabulacion o retorno; "inyeccion de formulas", CWE-1236: una
 * observacion del reporte podria traer "=HYPERLINK(...)") va con un apostrofo
 * adelante y queda como texto. Los numeros y un "-" solo quedan como estan.
 * En el Excel (.xlsx) no hace falta: cada texto va como texto.
 */
export function sinFormula(v: string): string {
  return v.length > 1 && /^[=+\-@\t\r]/.test(v) && !NUMERO.test(v) ? `'${v}` : v;
}

/** Quien exporta desde la PC (no hay cuenta: es el visualizador local). */
export const QUIEN_EN_LA_PC = 'la PC (visualizador local)';
