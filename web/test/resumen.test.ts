import { describe, expect, test } from 'vitest';
import { LOGO_JPEG } from '../src/pestanas/informes/logo';
import { medidasJpeg, medir, partir, Pdf, recortar, winAnsi } from '../src/pestanas/informes/pdf';
import { leerUsos } from '../src/pestanas/informes/registro';
import type { FilaAuditoria, FilaBolson, Uso } from '../src/pestanas/informes/registro';
import { nombresDeImagenes } from '../src/pestanas/informes/imagen';
import type { Lienzo } from '../src/pestanas/informes/imagen';
import { lienzoAuditorias, lienzoBolson, pdfDeAuditorias, pdfDeBolson, resumenAuditorias, resumenBolson } from '../src/pestanas/informes/resumen';

/*
 * El resumen en PDF de los informes (resumen.ts, armado con pdf.ts): que el
 * archivo este bien formado (la tabla xref apunta a cada objeto), que el texto
 * vaya en WinAnsi (tildes, ñ) y que diga lo que tiene que decir, tambien con
 * lo anotado antes del 2026-11-10 (sin muestra ni tipos). Con datos
 * inventados.
 */

const latin1 = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');

/** Los textos dibujados (los "(...) Tj"), de vuelta a texto. */
function textos(pdf: Uint8Array): string[] {
  const s = latin1(pdf).replace(/\/DCTDecode[\s\S]*?endstream/g, '');
  const out: string[] = [];
  for (const m of s.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)) {
    const bytes: number[] = [];
    const t = m[1]!;
    for (let i = 0; i < t.length; i++) {
      if (t[i] !== '\\') bytes.push(t.charCodeAt(i));
      else if (/[0-7]/.test(t[i + 1]!)) {
        bytes.push(parseInt(t.slice(i + 1, i + 4), 8));
        i += 3;
      } else bytes.push(t.charCodeAt(++i));
    }
    out.push(new TextDecoder('windows-1252').decode(new Uint8Array(bytes)));
  }
  return out;
}

/** Que el PDF este bien armado: encabezado, xref con el lugar justo de cada objeto, startxref y el final. */
function bienFormado(pdf: Uint8Array): number {
  const s = latin1(pdf);
  expect(s.startsWith('%PDF-1.4\n')).toBe(true);
  expect(s.endsWith('%%EOF\n')).toBe(true);
  const xref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)![1]);
  expect(s.slice(xref, xref + 5)).toBe('xref\n');
  const [, cuantos] = /^xref\n0 (\d+)\n/.exec(s.slice(xref))!;
  const entradas = s.slice(xref).split('\n').slice(3, 2 + Number(cuantos));
  entradas.forEach((e, i) => {
    expect(e).toMatch(/^\d{10} 00000 n $/);
    expect(s.slice(Number(e.slice(0, 10))).startsWith(`${i + 1} 0 obj\n`)).toBe(true);
  });
  // Cada stream con su largo justo.
  for (const m of s.matchAll(/\/Length (\d+)[^\n]*>>\nstream\n/g)) expect(s.slice(m.index + m[0].length + Number(m[1]), m.index + m[0].length + Number(m[1]) + 10)).toBe('\nendstream');
  return Number(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(s)![1]);
}

describe('pdf', () => {
  test('medir, cortar y partir con los anchos de Helvetica', () => {
    expect(medir('A', 10)).toBeCloseTo(6.67);
    expect(medir('A', 10, true)).toBeCloseTo(7.22);
    expect(medir('ñ', 10)).toBeCloseTo(medir('n', 10));
    expect(recortar('Fernandez Maria Jose', 1000, 8)).toBe('Fernandez Maria Jose');
    const corto = recortar('Fernandez Maria Jose', 50, 8);
    expect(corto.endsWith('…')).toBe(true);
    expect(medir(corto, 8)).toBeLessThanOrEqual(50);
    expect(partir('uno dos tres cuatro', medir('uno dos', 10), 10)).toEqual(['uno dos', 'tres', 'cuatro']);
  });

  test('el texto en WinAnsi: tildes, ñ, comillas y raya; lo que no esta, sin tilde o "?"', () => {
    expect(winAnsi('áñÑ€–•…')).toEqual([0xe1, 0xf1, 0xd1, 0x80, 0x96, 0x95, 0x85]);
    expect(winAnsi('ő中')).toEqual([0x6f, 0x3f]);
  });

  test('un documento con dos hojas, texto con parentesis y el logo', () => {
    expect(medidasJpeg(Uint8Array.from(atob(LOGO_JPEG), (c) => c.charCodeAt(0)))).toMatchObject({ ancho: 200, alto: 200 });
    const p = new Pdf({ titulo: 'Prueba ñ', cuando: new Date(2026, 10, 10, 9, 5) });
    p.texto(40, 40, 'Muñoz (Ana) \\ 1,5 %', { negrita: true });
    p.jpeg(Uint8Array.from(atob(LOGO_JPEG), (c) => c.charCodeAt(0)), 40, 60, 40, 40);
    p.pagina();
    p.rect(40, 40, 100, 20, { relleno: 'F2F4F7', borde: 'C9CED6' });
    const bytes = p.bytes();
    expect(bienFormado(bytes)).toBe(2);
    expect(textos(bytes)).toEqual(['Muñoz (Ana) \\ 1,5 %']);
    expect(latin1(bytes)).toContain('/Filter /DCTDecode');
    expect(latin1(bytes)).toContain("/CreationDate (D:20261110090500");
  });
});

const auditoria = (o: Partial<FilaAuditoria> = {}): FilaAuditoria => ({ nombre: 'Perez Ana', legajo: '99001', ruta: '132000', fecha: '28/09/2026', lectura: '26/09/2026', errores: 3, fotos: 3, muestra: 200, porcentaje: 0.015, excedido: true, tipos: [['Omisión', 2], ['Error de lectura', 1]], ...o });
const usoAuditorias = (filas: FilaAuditoria[]): Uso<FilaAuditoria> => ({ cuando: '2026-11-10T17:32:00.000Z', archivo: 'Auditorias_Internas_Octubre.xlsx', solapa: 'Oct int 26', periodo: 'OCTUBRE 16-09 al 15-10', maximo: 1, filas });

describe('resumen de auditorias internas', () => {
  test('las cifras, el resultado, los tipos y cada auditoria', () => {
    const u = usoAuditorias([auditoria(), auditoria({ nombre: 'Gomez Luis', legajo: '99002', ruta: '140000', errores: 0, porcentaje: 0, excedido: false, tipos: [] }), auditoria({ ruta: '132001', errores: 1, porcentaje: 0.005, excedido: false, tipos: [['Error de lectura', 1]] })]);
    const pdf = resumenAuditorias(u);
    expect(bienFormado(pdf)).toBe(1);
    const t = textos(pdf);
    for (const s of ['Resumen de auditorías internas', 'OCTUBRE 16-09 al 15-10', 'Oct int 26', '1%', '600', '0,67%', 'Excelente', 'Dentro del límite', 'Excedido', 'Omisión', 'Mal informado', 'Error de lectura', 'Perez Ana', 'Gomez Luis', '26/09/2026', '1,50%', '1 excedida', 'Por lector', 'Página 1 de 1']) expect(t).toContain(s);
    expect(t.join(' ')).toContain('Sin datos de clientes');
    expect(t.join(' ')).toContain('Excedidas (máximo 1%)');
    // Sin el periodo: la fecha la pone el usuario al final.
    expect(pdfDeAuditorias(u)).toBe('Resumen_Auditorias_Internas_.pdf');
  });

  test('los no multables (el usuario, 2026-12-24): su cifra y su tabla; sin ninguno, nada', () => {
    const u = usoAuditorias([auditoria({ noMultables: 2 }), auditoria({ nombre: 'Gomez Luis', legajo: '99002', ruta: '140000', errores: 0, porcentaje: 0, excedido: false, tipos: [] })]);
    const t = textos(resumenAuditorias(u));
    for (const s of ['No multables (no cuentan)', 'Errores no multables', 'No cuentan para el % ni el resultado', '1,00%']) expect(t.join(' ')).toContain(s);
    const i = t.indexOf('Errores no multables');
    expect(t.slice(i).join(' ')).toMatch(/Perez Ana 99001 132000 28\/09\/2026 2 1,00% Total 2 0,50%/);
    expect(t.join(' ')).not.toContain('Gomez Luis 99002 140000 28/09/2026 0');
    // Con dos auditores de nombre largo no entra todo arriba: se corta solo ese dato.
    const conAuditores = textos(resumenAuditorias({ ...u, solapa: 'Ene Int 27', periodo: 'ENERO 16-12 al 15-01', filas: [auditoria({ noMultables: 2, auditor: 'Martinez Jorge' }), auditoria({ auditor: 'Rodriguez Jonathan' })] }));
    expect(conAuditores.filter((s) => s.includes('…'))).toEqual([expect.stringMatching(/^Martinez Jorge, Rodriguez Jon/)]);
    expect(conAuditores).toContain('Solo los errores multables, por fecha de auditoría');
    expect(textos(resumenAuditorias(usoAuditorias([auditoria()]))).join(' ')).not.toContain('multable');
  });

  test('lo anotado antes (sin muestra ni tipos): "-" y sin la tabla de tipos ni la de por lector', () => {
    const vieja = { nombre: 'Perez Ana', legajo: '99001', ruta: '132000', fecha: '28/09/2026', errores: 3, fotos: 0, porcentaje: 0.015, excedido: true };
    const [u] = leerUsos(JSON.stringify([usoAuditorias([vieja as FilaAuditoria, vieja as FilaAuditoria])]), (f): f is FilaAuditoria => typeof f === 'object');
    const t = textos(resumenAuditorias(u!));
    expect(t).toContain('Perez Ana');
    expect(t).not.toContain('Errores por tipo');
    expect(t).not.toContain('Por lector');
    expect(t.filter((s) => s === '-').length).toBeGreaterThan(3);
  });

  test('el auditor de cada ruta: en los datos, en el detalle y cuantas rutas audito cada uno (el usuario, 2026-12-10 y 24)', () => {
    const u = usoAuditorias([auditoria({ auditor: 'Martinez Jorge' }), auditoria({ ruta: '132001', auditor: 'Lopez Carla', errores: 0, porcentaje: 0, excedido: false }), auditoria({ ruta: '132002', auditor: 'Martinez Jorge' })]);
    const t = textos(resumenAuditorias(u));
    for (const s of ['AUDITORES', 'Martinez Jorge, Lopez Carla', 'Auditor', 'Rutas por auditor', 'Lopez Carla']) expect(t).toContain(s);
    // Solo cuantas rutas: a los auditores no se los evalua.
    const i = t.indexOf('Rutas por auditor');
    expect(t.slice(i, t.indexOf('Por lector')).filter(Boolean).join(' ')).toBe('Rutas por auditor Cuántas rutas auditó cada uno Auditor Rutas % del total Martinez Jorge 2 66,7 % Lopez Carla 1 33,3 % Total 3 100 %');
    // Con la columna de mas no se corta nada (las fechas, los titulos, "Dentro del límite").
    expect(t.filter((s) => s.includes('…'))).toEqual([]);
    expect(t).toContain('Dentro del límite');
    expect(t).toContain('26/09/2026');
    // Uno solo: "Auditor" arriba.
    const uno = textos(resumenAuditorias(usoAuditorias([auditoria({ auditor: 'Lopez Carla' })])));
    expect(uno).toContain('AUDITOR');
    // Lo anotado antes, sin auditor: ni el dato ni la tabla.
    const sin = textos(resumenAuditorias(usoAuditorias([auditoria()])));
    expect(sin).not.toContain('Rutas por auditor');
    expect(sin).not.toContain('AUDITOR');
  });

  test('el apellido y el primer nombre, y los tres tipos de error siempre (el usuario, 2026-12-24)', () => {
    const t = textos(resumenAuditorias(usoAuditorias([auditoria({ nombre: 'Perez Ana Maria', auditor: 'Lopez Carla Ines', noMultables: 1, tipos: [['Omisión', 3]] }), auditoria({ nombre: 'Perez Ana Maria', auditor: 'Lopez Carla Ines', errores: 0, tipos: [] })])));
    expect(t.join(' ')).not.toMatch(/Maria|Ines/);
    const tipos = (x: string[]): string => x.slice(x.indexOf('Errores por tipo'), x.indexOf('Detalle por auditoría')).filter(Boolean).join(' ');
    expect(tipos(t)).toBe('Errores por tipo Tipo de error Errores % del total Omisión 3 100 % Mal informado 0 0 % Error de lectura 0 0 % Total 3 100 %');
    // Lo anotado antes, con los nombres de antes: los mismos tres; "Otro error" no se sabe cual es y queda.
    const viejo = textos(resumenAuditorias(usoAuditorias([auditoria({ errores: 4, tipos: [['Omisión de ordenativo', 1], ['Ordenativo mal informado', 2], ['Otro error', 1]] })])));
    expect(tipos(viejo)).toBe('Errores por tipo Tipo de error Errores % del total Omisión 1 25 % Mal informado 2 50 % Error de lectura 0 0 % Otro error 1 25 % Total 4 100 %');
  });

  test('con muchas auditorias sigue en otra hoja, con el encabezado de la tabla de nuevo', () => {
    const filas = Array.from({ length: 70 }, (_, i) => auditoria({ ruta: String(130000 + i) }));
    const pdf = resumenAuditorias(usoAuditorias(filas));
    const hojas = bienFormado(pdf);
    expect(hojas).toBeGreaterThan(1);
    const t = textos(pdf);
    expect(t).toContain(`Página ${hojas} de ${hojas}`);
    expect(t.filter((s) => s === 'Resultado').length).toBeGreaterThanOrEqual(hojas);
  });
});

describe('resumen de errores de bolson', () => {
  const fila = (o: Partial<FilaBolson> = {}): FilaBolson => ({ nombre: 'Perez Ana', legajo: '990001', casos: 3, tipos: [['Error de lectura', 2], ['Ordenativo', 1]], detalles: [['Error de estado en activa', 2], ['Ordenativo no informado', 1]], acumulado: 12, ...o });
  const uso: Uso<FilaBolson> = {
    cuando: '2026-11-10T18:05:00.000Z',
    archivo: 'Errores bolson.xlsx',
    solapa: 'Octubre',
    periodo: '05-10 al 15-10',
    penalizaciones: '05/10/2026 al 15/10/2026',
    anio: 2026,
    elaborado: 'Nombre Apellido',
    filas: [fila({ nombre: 'Nuñez José', legajo: '990002', casos: 1, tipos: [['Ordenativo', 1]], detalles: [['Ordenativo no informado', 1]], acumulado: 4 }), fila()],
  };

  test('las cifras, por tipo, por motivo y por lector (el de mas casos primero)', () => {
    const pdf = resumenBolson(uso);
    expect(bienFormado(pdf)).toBe(1);
    const t = textos(pdf);
    for (const s of ['Resumen de errores de bolsón', '05/10/2026 al 15/10/2026', 'Nombre Apellido', 'Casos por tipo de multa', 'Casos por motivo', 'Error de estado en activa', 'Acumulado 2026', '16', '50 %', 'Nuñez José']) expect(t).toContain(s);
    expect(t.indexOf('Perez Ana')).toBeLessThan(t.indexOf('Nuñez José'));
    // El nombre como esta en el Excel: el apellido y el primer nombre es solo de auditorias (el usuario, 2026-12-24).
    expect(textos(resumenBolson({ ...uso, filas: [fila({ nombre: 'Perez Ana Maria' })] }))).toContain('Perez Ana Maria');
    expect(pdfDeBolson(uso)).toBe('Resumen_Errores_Bolson_05-10 al 15-10.pdf');
    expect(pdfDeBolson({ ...uso, periodo: '21/09/2026 al 25/09/2026' })).toBe('Resumen_Errores_Bolson_21-09-2026 al 25-09-2026.pdf');
  });

  test('un lector sin legajo no tiene acumulado: va con un guion y no borra el de los demas', () => {
    const { acumulado: _, ...sinLegajo } = fila({ nombre: 'Gomez Luis', legajo: '-' });
    const t = textos(resumenBolson({ ...uso, filas: [fila(), sinLegajo] }));
    expect(t).toContain('Acumulado 2026');
    // El total es el del que lo tiene.
    expect(t.filter((s) => s === '12').length).toBe(3);
    expect(t.join(' ')).toContain('con «-», los lectores sin legajo');
  });

  test('con muchos tipos de multa, una sola columna con todos; sin detalles ni acumulado, sin esas partes', () => {
    const tipos: [string, number][] = ['A', 'B', 'C', 'D', 'E'].map((x) => [`Tipo ${x}`, 1]);
    const t = textos(resumenBolson({ ...uso, filas: [{ nombre: 'Perez Ana', legajo: '990001', casos: 5, tipos }] }));
    expect(t).toContain('Tipos de multa');
    expect(t).toContain('5 tipos');
    expect(t).not.toContain('Casos por motivo');
    expect(t.some((s) => s.startsWith('Acumulado'))).toBe(false);
  });
});

describe('resumen en imagen (imagen.ts)', () => {
  /** Los textos dibujados en el lienzo, hoja por hoja, en el orden en que se dibujaron. */
  const textosDe = (l: Lienzo): string[] => l.hojas.flatMap((h) => h.flatMap((t) => (t.t === 'texto' ? [t.s] : [])));
  const fila = (o: Partial<FilaBolson> = {}): FilaBolson => ({ nombre: 'Perez Ana', legajo: '990001', casos: 3, tipos: [['Error de lectura', 2], ['Ordenativo', 1]], detalles: [['Error de estado en activa', 2]], acumulado: 12, ...o });
  const bolson: Uso<FilaBolson> = { cuando: '2026-11-10T18:05:00.000Z', archivo: 'Errores bolson.xlsx', solapa: 'Octubre', periodo: '05-10 al 15-10', penalizaciones: '05/10/2026 al 15/10/2026', anio: 2026, elaborado: 'Nombre Apellido', filas: [fila(), fila({ nombre: 'Nuñez José', casos: 1 })] };

  test('el mismo dibujo que el PDF: las mismas hojas y los mismos textos, en el mismo orden', () => {
    for (const filas of [[auditoria()], Array.from({ length: 70 }, (_, i) => auditoria({ ruta: String(130000 + i) }))]) {
      const u = usoAuditorias(filas);
      const pdf = resumenAuditorias(u);
      const l = lienzoAuditorias(u);
      expect(l.paginas).toBe(bienFormado(pdf));
      expect(textosDe(l)).toEqual(textos(pdf));
    }
    const pdf = resumenBolson(bolson);
    const l = lienzoBolson(bolson);
    expect(l.paginas).toBe(bienFormado(pdf));
    expect(textosDe(l)).toEqual(textos(pdf));
    // El logo arriba de la primera hoja, y en cada hoja su pie.
    expect(l.hojas[0]!.some((t) => t.t === 'jpeg')).toBe(true);
  });

  test('una imagen por hoja, con el nombre del PDF', () => {
    expect(nombresDeImagenes('Resumen_Errores_Bolson_05-10 al 15-10.pdf', 1)).toEqual(['Resumen_Errores_Bolson_05-10 al 15-10.png']);
    expect(nombresDeImagenes('Resumen_Auditorias_Internas.pdf', 3)).toEqual(['Resumen_Auditorias_Internas_hoja1.png', 'Resumen_Auditorias_Internas_hoja2.png', 'Resumen_Auditorias_Internas_hoja3.png']);
    expect(nombresDeImagenes('Resumen_Auditorias_Internas_.pdf', 1)).toEqual(['Resumen_Auditorias_Internas_.png']);
    expect(nombresDeImagenes('Resumen_Auditorias_Internas_.pdf', 2)).toEqual(['Resumen_Auditorias_Internas_hoja1_.png', 'Resumen_Auditorias_Internas_hoja2_.png']);
  });
});
