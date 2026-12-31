import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { escribirZip } from '../pipeline/xlsx.ts';

/** Corre el importador en esa carpeta (donde esta su medidores.db) y devuelve lo que dice. */
function importar(carpeta: string, ...args: string[]): string {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../pipeline/importar-codigos.ts', import.meta.url)), ...args], { cwd: carpeta, encoding: 'utf8', timeout: 60_000 });
  expect(r.status, r.stderr + r.stdout).toBe(0);
  return r.stdout;
}

/*
 * Los criterios generales que ve el lector son solo los de la lectura (el
 * usuario, 2026-12-25): con la correccion vacia, los de la minuta se sacan
 * tambien cuando llega otra minuta. Una correccion con texto sigue igual: si el
 * original cambio, no se pone.
 */

const OTRA_MINUTA = 'Los controles se rinden y se pagan asi (texto de prueba).';

test.each([
  ['vacia', '', ''],
  ['con texto', 'Texto corregido de prueba.', OTRA_MINUTA],
])('con otra minuta y la correccion de los criterios generales %s', (_caso, a, queda) => {
  const carpeta = mkdtempSync(join(tmpdir(), 'importar-codigos-'));
  try {
    const base = join(carpeta, 'medidores.db');
    const antes = new DatabaseSync(base);
    antes.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)');
    antes.prepare('INSERT INTO meta VALUES (?, ?)').run('minuta_criterios', OTRA_MINUTA);
    antes.close();
    writeFileSync(join(carpeta, 'correcciones-codigos.json'), JSON.stringify({ criterios: { de: '0123456789ab', a } }));
    importar(carpeta);
    const db = new DatabaseSync(base, { readOnly: true });
    try {
      expect((db.prepare("SELECT value FROM meta WHERE key = 'minuta_criterios'").get() as { value: string }).value).toBe(queda);
    } finally {
      db.close();
    }
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

/*
 * Del manual, solo lo que es para los lectores (el usuario, 2026-12-25): cada
 * carga saca lo que dice correcciones-codigos.json, avisa lo que no encuentra y
 * guarda aparte el texto entero, para la revision de la copia publica.
 */
test('el manual se carga sin lo que no es para los lectores', () => {
  const p = (t: string): string => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  const tabla = (...filas: string[][]): string => `<w:tbl>${filas.map((f) => `<w:tr>${f.map((c) => `<w:tc>${p(c)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
  const cuerpo = [
    p('Glosario'),
    tabla(['Término', 'Definición'], ['Planilla', 'Hoja donde anota el revisor.'], ['Visor', 'Ventana del equipo.']),
    p('SECCIÓN 5.1'),
    tabla(['ORDENATIVO 31', 'Luz azul'], ['Multa', 'Si no se avisa. El revisor saca una foto.']),
  ].join('');
  const carpeta = mkdtempSync(join(tmpdir(), 'importar-codigos-'));
  try {
    escribirZip(join(carpeta, 'Manual v1.4.docx'), [['word/document.xml', `<w:document><w:body>${cuerpo}</w:body></w:document>`]]);
    const manual = [{ codigo: '31', de: 'El revisor saca una foto.', a: '' }, { codigo: '31', de: 'Lo que ya no dice.', a: '' }];
    writeFileSync(join(carpeta, 'correcciones-codigos.json'), JSON.stringify({ manual, glosario: ['Planilla', 'Acta'] }));
    const dice = importar(carpeta, '--manual', 'Manual v1.4.docx');
    expect(dice).toContain('1 de 2 retoques y 1 de 2 terminos');
    expect(dice).toContain('(revisa el 31): "Lo que ya no dice."');
    expect(dice).toContain('ya no tiene "Acta"');
    const db = new DatabaseSync(join(carpeta, 'medidores.db'), { readOnly: true });
    try {
      const meta = (k: string): string => (db.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string }).value;
      expect(db.prepare('SELECT codigo, texto FROM manual_codigos').all()).toEqual([{ codigo: '31', texto: 'Multa: Si no se avisa.' }]);
      expect(JSON.parse(meta('manual_glosario'))).toEqual([{ termino: 'Visor', definicion: 'Ventana del equipo.' }]);
      expect(meta('manual_original')).toBe('Multa: Si no se avisa. El revisor saca una foto.\nHoja donde anota el revisor.\nVentana del equipo.');
    } finally {
      db.close();
    }
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});
