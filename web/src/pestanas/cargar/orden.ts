/*
 * El orden de las listas de Cargar reportes (el usuario, 2026-12-08: "que se
 * acomode automaticamente por fecha de DIAS"): por los dias de cada reporte,
 * no por el orden en que se eligieron o se subieron. Los elegidos, del dia mas
 * viejo al mas nuevo (como el resumen: "1/12 al 5/12"); los ya cargados, del
 * mas nuevo al mas viejo (lo ultimo arriba, como antes, cuando iban por la
 * hora de carga). Uno sin dias (una carga anotada antes de que se guardaran)
 * va al final.
 */

type ConDias = { archivo: string; dias?: string[] };

/** a antes que b por sus dias (AAAA-MM-DD, ordenados): el primero, despues el ultimo. */
function compararDias(a: string[], b: string[]): number {
  const primero = (a[0] ?? '').localeCompare(b[0] ?? '');
  return primero || (a.at(-1) ?? '').localeCompare(b.at(-1) ?? '');
}

/** Los reportes elegidos, del dia mas viejo al mas nuevo (a igual dia, por nombre). */
export function elegidosPorDia<T extends ConDias>(lista: readonly T[]): T[] {
  return [...lista].sort((a, b) => {
    const da = a.dias ?? [];
    const db = b.dias ?? [];
    if (!da.length !== !db.length) return da.length ? -1 : 1;
    return compararDias(da, db) || a.archivo.localeCompare(b.archivo);
  });
}

/** Los reportes ya cargados, del dia mas nuevo al mas viejo (a igual dia, el ultimo cargado primero). */
export function cargadosPorDia<T extends ConDias & { cuando: string }>(lista: readonly T[]): T[] {
  return [...lista].sort((a, b) => {
    const da = a.dias ?? [];
    const db = b.dias ?? [];
    if (!da.length !== !db.length) return da.length ? -1 : 1;
    const dias = (db.at(-1) ?? '').localeCompare(da.at(-1) ?? '') || (db[0] ?? '').localeCompare(da[0] ?? '');
    return dias || b.cuando.localeCompare(a.cuando);
  });
}
