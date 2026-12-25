// El PDF de una tabla (exportar/pdf.ts, el boton Descargar > PDF): que sea un PDF bien armado, con las paginas, el
// encabezado repetido, el pie y los textos con tildes en WinAnsi (lib/pdf-texto.ts, el mismo de los resumenes).
import { describe, expect, test } from 'vitest';
import { armarPdf } from '../src/exportar/pdf';
import type { TablaPdf } from '../src/exportar/pdf';
import { literal, medir, recortar, textoUnicode, winAnsi } from '../src/lib/pdf-texto';

const comoTexto = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');

const tabla = (filas: number, cambios: Partial<TablaPdf> = {}): TablaPdf => ({
  titulo: 'Medidores (Ombú)',
  detalle: ['Filtros: Localidad = Ombú', 'Exportado por admin@ejemplo.com'],
  columnas: [
    { titulo: 'Placa', ancho: 120 },
    { titulo: 'Dirección', ancho: 260 },
    { titulo: 'Consumo', ancho: 80, num: true },
  ],
  filas: Array.from({ length: filas }, (_, i) => [`${1000000 + i}-340`, `Señora Muñoz ${i}`, String(i * 10)]),
  ...cambios,
});

describe('armarPdf', () => {
  test('un PDF entero: cabecera, objetos donde dice el indice y el final', () => {
    const pdf = comoTexto(armarPdf(tabla(5)));
    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    const xref = Number(/startxref\n(\d+)\n%%EOF/.exec(pdf)?.[1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
    const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets.length).toBeGreaterThan(5);
    offsets.forEach((o, i) => expect(pdf.slice(o, o + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
  });

  test('lo que va adentro es ASCII: las tildes y la enie, en octal de WinAnsi', () => {
    const pdf = comoTexto(armarPdf(tabla(3)));
    // Despues de la segunda linea (la que marca el archivo como binario), nada fuera de ASCII.
    expect(/[^\x09\x0a\x0d\x20-\x7e]/.test(pdf.slice(pdf.indexOf('\n', 10) + 1))).toBe(false);
    expect(pdf).toContain('(Se\\361ora Mu\\361oz 0)');
    expect(pdf).toContain(literal('DIRECCIÓN'));
    // El titulo de las propiedades del documento, en UTF-16.
    expect(pdf).toContain(`/Title ${textoUnicode('Medidores (Ombú)')}`);
  });

  test('muchas filas: varias paginas, cada una con su encabezado y "Pagina N de M"', () => {
    const pdf = comoTexto(armarPdf(tabla(300)));
    const paginas = Number(/\/Count (\d+)/.exec(pdf)?.[1]);
    expect(paginas).toBeGreaterThan(1);
    for (let i = 1; i <= paginas; i++) expect(pdf).toContain(literal(`Página ${i} de ${paginas}`));
    expect(pdf.split(literal('PLACA')).length - 1).toBe(paginas);
    // El titulo y el detalle, solo en la primera.
    expect(pdf.split(literal('Filtros: Localidad = Ombú')).length - 1).toBe(1);
  });

  test('sin filas lo dice, y los parentesis del texto van escapados', () => {
    const pdf = comoTexto(armarPdf(tabla(0, { titulo: 'Lista (vacía)' })));
    expect(pdf).toContain('(No hay filas con estos filtros.)');
    expect(pdf).toContain('(Lista \\(vac\\355a\\))');
  });

  test('un texto largo se corta en 6 renglones, el ultimo con puntos suspensivos', () => {
    const largo = Array.from({ length: 200 }, (_, i) => `palabra${i}`).join(' ');
    const pdf = comoTexto(armarPdf(tabla(1, { filas: [['1-340', largo, '1']] })));
    const renglones = [...pdf.matchAll(/\((palabra[^)]*)\) Tj/g)].map((m) => m[1]!);
    expect(renglones).toHaveLength(6);
    expect(renglones[5]!.endsWith('\\205')).toBe(true);
  });
});

describe('las letras (lib/pdf-texto.ts)', () => {
  test('la negrita se mide con sus anchos, no con los de la normal', () => {
    expect(medir('PLACA', 10, true)).toBeGreaterThan(medir('PLACA', 10));
    expect(medir('iiii', 10, true)).toBeCloseTo((4 * 278 * 10) / 1000);
  });

  test('WinAnsi: la enie, las comillas y la raya entran; lo que no esta pierde la tilde o es "?"', () => {
    expect(winAnsi('ñÑ“”–…')).toEqual([0xf1, 0xd1, 0x93, 0x94, 0x96, 0x85]);
    expect(winAnsi('ő')).toEqual([0x6f]);
    expect(winAnsi('中')).toEqual([0x3f]);
  });

  test('recortar deja el texto entero si entra, y si no lo corta con puntos suspensivos', () => {
    expect(recortar('corto', 100, 8)).toBe('corto');
    const r = recortar('un texto bastante largo para el ancho', 40, 8);
    expect(r.endsWith('…')).toBe(true);
    expect(medir(r, 8)).toBeLessThanOrEqual(40);
  });
});
