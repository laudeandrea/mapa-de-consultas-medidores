import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { armarCodigos } from '@visualizador/shared/motor/codigos';
import { leerManual, retocar } from '../pipeline/manual.ts';
import { escribirZip } from '../pipeline/xlsx.ts';

/*
 * El manual de procedimiento de lectura (el usuario, 2026-11-28: "actualiza la pagina en base al manual de
 * procedimiento de la distribuidora v1.2"): npm run codigos -- --manual lee el texto de cada codigo, el glosario y los dibujos,
 * y el catalogo muestra ese texto en lugar del de la minuta, sin repetir los criterios agregados que el manual ya tiene.
 */

const p = (texto: string, extra = ''): string => `<w:p>${extra}<w:r><w:t xml:space="preserve">${texto}</w:t></w:r></w:p>`;
const item = (texto: string): string => p(texto, '<w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr>');
const imagen = (id: string): string => `<w:p><w:r><w:drawing><a:blip r:embed="${id}"/></w:drawing></w:r></w:p>`;
const celda = (...ps: string[]): string => `<w:tc>${ps.join('')}</w:tc>`;
const fila = (...cs: string[]): string => `<w:tr>${cs.join('')}</w:tr>`;
const tabla = (...fs: string[]): string => `<w:tbl>${fs.join('')}</w:tbl>`;

/** Un manual chico con la forma del de verdad: el glosario y dos codigos (uno con fotos y un dibujo). */
function manualDePrueba(dir: string): string {
  const cuerpo = [
    p('Versión'),
    p('1.2'),
    p('Glosario'),
    tabla(fila(celda(p('Término')), celda(p('Definición'))), fila(celda(p('EQM')), celda(p('Equipo de mano.'))), fila(celda(p('ZRC')), celda(p('Zona de recorrido.')))),
    p('SECCIÓN 5.5Ordenativos por consumo, actividad y tarifa'),
    tabla(
      fila(celda(`<w:p><w:bookmarkStart w:id="1" w:name="ord_31"/><w:r><w:t>ORDENATIVO 31</w:t></w:r><w:r><w:tab/><w:t>Visor sin números</w:t></w:r></w:p>`)),
      fila(celda(p('★ USO FRECUENTE · 3.º más registrado'))),
      fila(celda(p('Contexto')), celda(p('El visor no muestra ningún número.'))),
      fila(celda(p('Procedimiento')), celda(p('Se informa cuando el visor está en blanco.'), item('Pantalla negra.'), item('Números cortados.'))),
      fila(celda(p('Multa')), celda(p('Código elegido sin mirar el visor.'))),
    ),
    p('Descripción: Estos códigos se avisan al área técnica.'),
    p('Visores en blanco'),
    tabla(fila(celda(p('Ejemplos'), imagen('rId5'), p('Visor en blanco.')))),
    p('Dibujo explicativo'),
    imagen('rId6'),
    tabla(
      fila(celda(`<w:p><w:bookmarkStart w:id="2" w:name="ord_32"/><w:r><w:t>ORDENATIVO 32</w:t></w:r><w:r><w:tab/><w:t>Visor con números borrosos</w:t></w:r></w:p>`)),
      fila(celda(p('Multa')), celda(p('Código mal elegido.'))),
    ),
    p('Ver el dibujo explicativo en el ordenativo 31.'),
    p('6. CRITERIOS GENERALES DE LOS CONTROLES DE CALIDAD'),
    p('Esto ya no es de ningun codigo.'),
  ].join('');
  const doc = `<?xml version="1.0"?><w:document xmlns:w="w" xmlns:a="a" xmlns:r="r"><w:body>${cuerpo}</w:body></w:document>`;
  const rels = '<Relationships><Relationship Id="rId5" Target="media/image5.png"/><Relationship Id="rId6" Target="media/image6.png"/></Relationships>';
  const ruta = join(dir, 'Manual de procedimiento de lectura v1.2.docx');
  escribirZip(ruta, [
    ['word/document.xml', doc],
    ['word/_rels/document.xml.rels', rels],
    ['word/media/image5.png', Buffer.from('foto')],
    ['word/media/image6.png', Buffer.from('dibujo')],
    ['docProps/core.xml', '<cp:coreProperties><dcterms:modified xsi:type="dcterms:W3CDTF">2026-11-18T11:13:00Z</dcterms:modified></cp:coreProperties>'],
  ]);
  return ruta;
}

test('el manual: el texto de cada codigo (sin las fotos ni USO FRECUENTE), sus dibujos y el glosario', () => {
  const dir = mkdtempSync(join(tmpdir(), 'manual-'));
  try {
    const m = leerManual(manualDePrueba(dir));
    expect(m.version).toBe('1.2');
    expect(m.fecha).toBe('2026-11-18');
    expect(m.glosario).toEqual([
      { termino: 'EQM', definicion: 'Equipo de mano.' },
      { termino: 'ZRC', definicion: 'Zona de recorrido.' },
    ]);
    expect([...m.codigos.keys()]).toEqual(['31', '32']);
    const c31 = m.codigos.get('31')!;
    expect(c31.titulo).toBe('Visor sin números');
    expect(c31.lineas).toEqual([
      'Contexto: El visor no muestra ningún número.',
      'Procedimiento:',
      'Se informa cuando el visor está en blanco.',
      '• Pantalla negra.',
      '• Números cortados.',
      'Multa: Código elegido sin mirar el visor.',
      'Descripción: Estos códigos se avisan al área técnica.',
    ]);
    // La foto del ejemplo (y el titulo de su grupo) no: la pagina ya la tiene. El dibujo, si.
    expect(c31.dibujos).toEqual(['word/media/image6.png']);
    expect(m.codigos.get('32')!.lineas).toEqual(['Multa: Código mal elegido.', 'Ver el dibujo explicativo en el ordenativo 31.']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Un parrafo en letra chica (los epigrafes de las fotos en el manual pasado de PDF a Word). */
const chico = (texto: string): string => `<w:p><w:r><w:rPr><w:sz w:val="17"/></w:rPr><w:t xml:space="preserve">${texto}</w:t></w:r></w:p>`;
const conTab = (...partes: string[]): string => `<w:p><w:r>${partes.map((x) => (x === '\t' ? '<w:tab/>' : `<w:t xml:space="preserve">${x}</w:t>`)).join('')}</w:r></w:p>`;
const numerado = (texto: string): string => p(texto, '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="18"/></w:numPr></w:pPr>');

/**
 * El manual v1.3 llego solo en PDF (el usuario, 2026-12-08: "actualiza los ordenativos de la pagina en base a ese
 * manual"): Word lo pasa a .docx, pero sin los marcadores ord_NN, con varios codigos en una tabla, una tabla partida
 * por el salto de pagina, las fotos como parrafos sueltos con sus epigrafes en letra chica, oraciones cortadas donde
 * terminaba el renglon, "45 – ..." como lista numerada y, a veces, sin el titulo "Dibujo explicativo".
 */
function manualPasadoDePdf(dir: string): string {
  const cuerpo = [
    p('Lectores e inspectores de campo Versión'),
    p('SECCIÓN 5.3'),
    tabla(
      fila(celda(conTab('\t', 'ORDENATIVO 30', '\t', 'Gabinete sin puerta'))),
      fila(celda(p('Puede informarse con')), celda(numerado('– Etiqueta de aviso'), numerado('– Etiqueta de aviso en vecino'))),
      fila(celda(p('Procedimiento')), celda(p('Se informa junto con la colocación de la etiqueta de cuidado.'))),
      fila(celda(p('ORDENATIVO 39 distribuidora)')), celda(p('Cable exterior dentro de un caño (cliente o'))),
      fila(celda(p('Contexto')), celda(p('El cable pasa por un caño (de plástico o'))),
    ),
    tabla(fila(celda(p('')), celda(p('metálico).'))), fila(celda(p('Multa')), celda(p('Se multa por omisión.')))),
    p('Descripción: Se informa cuando ese caño entra o sale del gabinete del medidor o del tablero del'),
    p('cliente.'),
    conTab('\t', '\t', 'Ejemplos', '\t', 'Auditoría interna'),
    imagen('rId5'),
    chico('Cable que cruza la vereda. Se informa 39.'),
    p('Ver el dibujo explicativo en el ordenativo 05.'),
    imagen('rId6'),
    p('SECCIÓN 5.4'),
  ].join('');
  const doc = `<?xml version="1.0"?><w:document xmlns:w="w" xmlns:a="a" xmlns:r="r"><w:body>${cuerpo}</w:body></w:document>`;
  const numeracion =
    '<w:numbering><w:abstractNum w:abstractNumId="7"><w:lvl w:ilvl="0"><w:start w:val="45"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1"/></w:lvl></w:abstractNum>' +
    '<w:num w:numId="18"><w:abstractNumId w:val="7"/></w:num></w:numbering>';
  const rels = '<Relationships><Relationship Id="rId5" Target="media/image5.jpg"/><Relationship Id="rId6" Target="media/image6.jpg"/></Relationships>';
  const ruta = join(dir, 'Manual de procedimiento de lectura v1.3 - convertido del PDF.docx');
  escribirZip(ruta, [
    ['word/document.xml', doc],
    ['word/numbering.xml', numeracion],
    ['word/_rels/document.xml.rels', rels],
    ['word/media/image5.jpg', Buffer.from('foto')],
    ['word/media/image6.jpg', Buffer.from('dibujo')],
  ]);
  return ruta;
}

test('el manual pasado de PDF a Word: los codigos sin marcadores, sin epigrafes ni oraciones cortadas, y el dibujo sin titulo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'manual-'));
  try {
    const m = leerManual(manualPasadoDePdf(dir));
    // La version sale del nombre del archivo (en la portada quedo pegada a otro texto).
    expect(m.version).toBe('1.3');
    expect([...m.codigos.keys()]).toEqual(['30', '39']);
    expect(m.codigos.get('30')).toEqual({
      titulo: 'Gabinete sin puerta',
      lineas: ['Puede informarse con:', '45 – Etiqueta de aviso', '46 – Etiqueta de aviso en vecino', 'Procedimiento: Se informa junto con la colocación de la etiqueta de cuidado.'],
      dibujos: [],
    });
    expect(m.codigos.get('39')).toEqual({
      titulo: 'Cable exterior dentro de un caño (cliente o distribuidora)',
      lineas: [
        'Contexto: El cable pasa por un caño (de plástico o metálico).',
        'Multa: Se multa por omisión.',
        'Descripción: Se informa cuando ese caño entra o sale del gabinete del medidor o del tablero del cliente.',
        'Ver el dibujo explicativo en el ordenativo 05.',
      ],
      // La foto de los ejemplos no; la imagen que cierra el codigo, sin epigrafe, es el dibujo.
      dibujos: ['word/media/image6.jpg'],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('los retoques: saca o cambia cada pedazo, sin renglones vacios, y devuelve los que el manual ya no dice', () => {
  const lineas = ['Contexto: Luz azul. El revisor anota la hora.', 'El revisor manda una nota.', 'Descripción: La nota va al archivo.', 'Vale de noche.', 'Multa: Si no se avisa; el revisor saca una foto.'];
  const codigos = new Map([['01', { titulo: 'Uno', lineas, dibujos: [] }], ['02', { titulo: 'Dos', lineas: ['El revisor manda una nota.'], dibujos: [] }]]);
  const viejo = { codigo: '01', de: 'Algo que ya no dice.', a: '' };
  const deOtro = { codigo: '03', de: 'El revisor manda una nota.', a: '' };
  const sinUsar = retocar(codigos, [
    { codigo: '01', de: 'El revisor anota la hora.', a: '' },
    { codigo: '01', de: 'El revisor manda una nota.', a: '' },
    { codigo: '01', de: 'La nota va al archivo.\n', a: '' },
    { codigo: '01', de: '; el revisor saca una foto', a: ' ($&)' },
    viejo,
    deOtro,
  ]);
  expect(codigos.get('01')!.lineas).toEqual(['Contexto: Luz azul.', 'Descripción: Vale de noche.', 'Multa: Si no se avisa ($&).']);
  // El mismo pedazo en otro codigo queda.
  expect(codigos.get('02')!.lineas).toEqual(['El revisor manda una nota.']);
  expect(sinUsar).toEqual([viejo, deOtro]);
});

test('el catalogo con el manual: su texto, sin los agregados que ya tiene, y el glosario', () => {
  const agregado = (texto: string, fuente: string) => ({ titulo: 'T', texto, fuente });
  const filas = [
    {
      codigo: '31',
      descripcion: 'Visor sin números',
      titulo: 'Visor sin números',
      texto: 'Texto de la minuta.',
      fuente: 'planilla y minuta',
      agregado: JSON.stringify([
        agregado('Pantalla negra.', 'Agregado por Admin el 20/11/2026'),
        agregado('Algo que el manual dice con otras palabras.', 'Agregado por Admin el 05/11/2026 (manual de procedimiento)'),
        agregado('Uno nuevo, de despues del manual.', 'Agregado por Admin el 25/11/2026'),
      ]),
      manual: 'Procedimiento:\n• Pantalla negra.',
    },
    { codigo: '73', descripcion: 'Sin el manual', titulo: '', texto: 'Solo la minuta.', fuente: 'planilla y minuta', agregado: JSON.stringify([agregado('Queda.', 'el 01/11/2026')]), manual: null },
  ];
  const glosarioJson = JSON.stringify([{ termino: 'EQM', definicion: 'Equipo de mano.' }]);
  const r = armarCodigos(filas, new Map(), '', '', new Map(), { nombre: 'Manual de procedimiento de lectura v1.2', glosarioJson, fecha: '2026-11-18' });
  const [c31, c73] = r.codigos;
  expect(c31).toMatchObject({ texto: 'Procedimiento:\n• Pantalla negra.', deManual: true });
  expect(c31!.agregados.map((a) => a.texto)).toEqual(['Uno nuevo, de despues del manual.']);
  expect(c73).toMatchObject({ texto: 'Solo la minuta.', agregados: [{ texto: 'Queda.' }] });
  expect(c73!.deManual).toBeUndefined();
  expect(r.manual).toBe('Manual de procedimiento de lectura v1.2');
  expect(r.glosario).toEqual([{ termino: 'EQM', definicion: 'Equipo de mano.' }]);
  // Sin el manual cargado, como antes.
  const sin = armarCodigos(filas, new Map(), '', '');
  expect(sin.codigos[0]).toMatchObject({ texto: 'Texto de la minuta.' });
  expect(sin.codigos[0]!.agregados).toHaveLength(3);
  expect(sin.glosario).toBeUndefined();
});

test('el glosario dice que significa cada palabra, no que ordenativo poner', () => {
  const casos: Array<[string, string]> = [
    ['Indica que el visor se ve bien. Se informa con el texto «VB» en el ordenativo 99 (ver ordenativos 06 y 99).', 'Indica que el visor se ve bien.'],
    ['Etiqueta que se pega en el gabinete (ordenativos 45, 46 y 47). Ver 4.1.', 'Etiqueta que se pega en el gabinete. Ver 4.1.'],
    ['Oficina que recibe los avisos del ordenativo 58.', 'Oficina que recibe los avisos.'],
    ['Tipo de cable. Si cumple las condiciones del ordenativo 58, también se informa 58.', 'Tipo de cable.'],
    ['Gabinete de al lado. Se usa en el ordenativo 99 que acompaña al 25.', 'Gabinete de al lado.'],
    ['Abreviatura de «visor». Aparece en el listado (ordenativo 03) y en los avisos (ver 4.3).', 'Abreviatura de «visor». Aparece en el listado y en los avisos (ver 4.3).'],
    // Sin numero de ordenativo queda como esta.
    ['Programa donde se cargan los ordenativos.', 'Programa donde se cargan los ordenativos.'],
  ];
  const glosarioJson = JSON.stringify(casos.map(([definicion], i) => ({ termino: `T${i}`, definicion })));
  const r = armarCodigos([], new Map(), '', '', new Map(), { nombre: 'Manual', glosarioJson, fecha: '2026-12-07' });
  expect(r.glosario!.map((g) => g.definicion)).toEqual(casos.map(([, limpia]) => limpia));
});
