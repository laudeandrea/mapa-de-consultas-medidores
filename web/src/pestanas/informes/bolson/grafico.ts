/*
 * El grafico de barras de los errores por mes, como el VerticalBarChart de
 * generar_informe_semanal.py (con lo que reportlab pone por defecto): un
 * dibujo de W x 82 pt con el grafico en x 30, y 18 (desde abajo), de W - 50
 * x 56; eje de valores de 0 al maximo + 2, de a 1 (o de a 2 si el maximo pasa
 * de 6), con sus marcas; una barra azul con borde negro por mes (dos tercios
 * del lugar del mes), el numero arriba y el nombre del mes abajo, en Times de
 * 8 pt.
 *
 * Dibuja en un contexto 2D de canvas (generar.ts lo pasa a PNG para el Word).
 * Sin DOM: recibe el contexto ya hecho, del tamano de tamanoDelGrafico().
 */

/** Lo que se usa de un contexto 2D de canvas (las pruebas pasan uno que anota lo que se dibuja). */
export type Lienzo = Pick<
  CanvasRenderingContext2D,
  'save' | 'restore' | 'scale' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke' | 'fillRect' | 'strokeRect' | 'fillText' | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'textBaseline'
>;

/** El ancho util de la hoja (269 mm) y el alto del dibujo del script, en puntos. */
export const ANCHO_GRAFICO_PT = 762.5;
export const ALTO_GRAFICO_PT = 82;

const NAVY = '#1F3A5F';
const LETRA = "'Times New Roman', Times, serif";

/** El tamano del canvas, en pixeles, para dibujar a esa escala (pixeles por punto). */
export function tamanoDelGrafico(escala: number): { ancho: number; alto: number } {
  return { ancho: Math.round(ANCHO_GRAFICO_PT * escala), alto: Math.round(ALTO_GRAFICO_PT * escala) };
}

export function dibujarGrafico(ctx: Lienzo, meses: string[], valores: number[], escala: number): void {
  const { ancho, alto } = tamanoDelGrafico(escala);
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, ancho, alto);
  ctx.scale(escala, escala);
  // En puntos, con y hacia abajo (reportlab mide desde abajo).
  const y = (desdeAbajo: number): number => ALTO_GRAFICO_PT - desdeAbajo;
  const x0 = 30;
  const y0 = 18;
  const largo = ANCHO_GRAFICO_PT - 50;
  const altura = 56;
  const cuentas = meses.map((_, i) => valores[i] ?? 0);
  const tope = Math.max(...cuentas, 1);
  const maximo = tope + 2;
  const paso = tope <= 6 ? 1 : 2;
  const alturaDe = (v: number): number => (v / maximo) * altura;

  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1;
  const linea = (xa: number, ya: number, xb: number, yb: number): void => {
    ctx.beginPath();
    ctx.moveTo(xa, y(ya));
    ctx.lineTo(xb, y(yb));
    ctx.stroke();
  };
  ctx.fillStyle = '#000000';
  ctx.font = `8px ${LETRA}`;

  // Las barras (debajo de los ejes), con su numero arriba.
  const lugar = largo / meses.length;
  const barra = (lugar * 10) / 15;
  cuentas.forEach((v, i) => {
    const xb = x0 + i * lugar + (lugar - barra) / 2;
    const h = alturaDe(v);
    ctx.fillStyle = NAVY;
    ctx.fillRect(xb, y(y0 + h), barra, h);
    ctx.strokeRect(xb, y(y0 + h), barra, h);
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(v), xb + barra / 2, y(y0 + h + 7));
  });

  // El eje de valores: la linea, las marcas a la izquierda y los numeros.
  linea(x0, y0, x0, y0 + altura);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let v = 0; v <= maximo; v += paso) {
    linea(x0 - 5, y0 + alturaDe(v), x0, y0 + alturaDe(v));
    ctx.fillText(String(v), x0 - 5, y(y0 + alturaDe(v)));
  }

  // El eje de los meses: la linea, las marcas entre meses y los nombres.
  linea(x0, y0, x0 + largo, y0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i <= meses.length; i++) linea(x0 + i * lugar, y0, x0 + i * lugar, y0 - 5);
  meses.forEach((m, i) => ctx.fillText(m, x0 + (i + 0.5) * lugar, y(y0 - 5)));
  ctx.restore();
}
