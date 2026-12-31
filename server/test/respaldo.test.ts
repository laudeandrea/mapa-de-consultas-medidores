import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { CARPETA_AFUERA, copiarAfuera, queBorrar } from '../pipeline/respaldo.ts';

/*
 * Que copias de seguridad se borran (npm run respaldo): quedan las de los
 * ultimos 7 dias, la ultima de cada una de las ultimas 4 semanas, la ultima
 * de cada uno de los ultimos 12 meses y la mas nueva.
 */

// Las copias que habia el 2026-11-21 (sabado), cuando se agrego la rotacion.
const REALES = [
  '2026-09-25', '2026-09-26', '2026-09-28', '2026-09-29', '2026-10-02', '2026-10-07', '2026-10-14', '2026-10-15',
  '2026-10-18', '2026-10-27', '2026-11-05', '2026-11-10', '2026-11-16', '2026-11-17', '2026-11-19',
];

test('con las copias reales: queda una por mes, una por semana y la ultima semana entera', () => {
  const borrar = queBorrar(REALES, '2026-11-21');
  expect(borrar).toEqual(['2026-09-25', '2026-09-26', '2026-09-28', '2026-10-02', '2026-10-07', '2026-10-14', '2026-10-15', '2026-10-18']);
  const quedan = REALES.filter((f) => !borrar.includes(f));
  // 09-29 y 10-27: ultimas de su mes; 11-05 y 11-10: ultimas de su semana; 11-16 a 11-19: ultimos 7 dias.
  expect(quedan).toEqual(['2026-09-29', '2026-10-27', '2026-11-05', '2026-11-10', '2026-11-16', '2026-11-17', '2026-11-19']);
});

test('la ultima de cada mes queda 12 meses', () => {
  const quedan = (hoy: string) => REALES.filter((f) => !queBorrar(REALES, hoy).includes(f));
  expect(quedan('2027-06-01')).toEqual(['2026-09-29', '2026-10-27', '2026-11-19']);
  // Agosto de 2027: septiembre de 2026 todavia es uno de los ultimos 12 meses.
  expect(quedan('2027-08-31')).toEqual(['2026-09-29', '2026-10-27', '2026-11-19']);
  // Septiembre de 2027: el de septiembre de 2026 ya no; en noviembre de 2027 solo queda la mas nueva.
  expect(quedan('2027-09-01')).toEqual(['2026-10-27', '2026-11-19']);
  expect(quedan('2027-11-15')).toEqual(['2026-11-19']);
});

test('todas las de los ultimos 7 dias quedan', () => {
  const dias = ['2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21'];
  // La del 14 es de hace 7 dias (ya no entra) y la ultima de su semana (lunes 9 a domingo 15) es la del 15.
  expect(queBorrar(dias, '2026-11-21')).toEqual(['2026-11-14']);
});

test('la mas nueva queda aunque sea vieja, y sin copias no se borra nada', () => {
  expect(queBorrar(['2025-01-10'], '2026-11-21')).toEqual([]);
  expect(queBorrar([], '2026-11-21')).toEqual([]);
});

test('una fecha repetida (la base y sus archivos a mano) cuenta una vez', () => {
  expect(queBorrar(['2026-11-19', '2026-11-19', '2026-11-20'], '2026-11-21')).toEqual([]);
});

test('la copia afuera: la mas nueva con sus archivos a mano, identica, y solo quedan 2', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'respaldo-afuera-'));
  try {
    const origen = join(raiz, 'respaldos');
    const pendrive = join(raiz, 'E');
    mkdirSync(origen);
    mkdirSync(pendrive);
    const copia = (fecha: string, texto: string) => {
      writeFileSync(join(origen, `medidores-${fecha}.db.gz`), texto);
      mkdirSync(join(origen, `archivos-${fecha}`), { recursive: true });
      writeFileSync(join(origen, `archivos-${fecha}`, 'criterios-agregados.json'), `{"de":"${fecha}"}`);
    };
    const afuera = join(pendrive, CARPETA_AFUERA);
    for (const [fecha, texto] of [['2026-11-19', 'a'], ['2026-11-20', 'bb'], ['2026-11-21', 'ccc']] as const) {
      copia(fecha, texto);
      const r = await copiarAfuera(pendrive, { origen });
      expect(r.copiado).toBe(true);
      expect(readFileSync(join(afuera, `medidores-${fecha}.db.gz`), 'utf8')).toBe(texto);
      expect(readFileSync(join(afuera, `archivos-${fecha}`, 'criterios-agregados.json'), 'utf8')).toContain(fecha);
    }
    expect(readdirSync(afuera).sort()).toEqual(['archivos-2026-11-20', 'archivos-2026-11-21', 'medidores-2026-11-20.db.gz', 'medidores-2026-11-21.db.gz']);
    // Otra vez sin una copia nueva: ya esta, no la vuelve a copiar.
    expect((await copiarAfuera(pendrive, { origen })).copiado).toBe(false);
    // Si la de afuera se dano, se vuelve a copiar.
    writeFileSync(join(afuera, 'medidores-2026-11-21.db.gz'), 'cXc');
    expect((await copiarAfuera(pendrive, { origen })).copiado).toBe(true);
    expect(readFileSync(join(afuera, 'medidores-2026-11-21.db.gz'), 'utf8')).toBe('ccc');
    // Sin el pendrive: lo dice.
    await expect(copiarAfuera(join(raiz, 'Z'), { origen })).rejects.toThrow(/conecta el pendrive/);
    expect(existsSync(join(raiz, 'Z'))).toBe(false);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});
