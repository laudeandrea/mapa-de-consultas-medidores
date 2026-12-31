import { useEffect, useState } from 'react';
import { useSesionPagina } from '../../plataforma/pagina';
import { borrar as borrarDoc, listar, reemplazarConHora, ultimos } from '../../plataforma/web/firestore';
import { agregarUso, ES_FILA, guardarLocales, idDeUso, locales, MAX, usosDe } from './registro';
import type { FilasDe, Tipo, Uso } from './registro';

/*
 * Donde queda lo generado en una pestana de informes (registro.ts): en la
 * pagina web con una cuenta de administrador, en la nube (Firestore,
 * informes/{tipo}/usos/{idDeUso}: el usuario, 2026-11-10, "algo que pueda
 * consultar desde cualquier navegador con rol de admin"), asi lo ve desde
 * cualquier navegador; en la PC (npm start) y en la pagina de prueba, en este
 * navegador.
 *
 * En la nube, cada documento: cuando (el ISO del uso, para ordenar), subido
 * (la hora del servidor, que pone Firestore: con la del equipo, un reloj
 * corrido mas de 10 minutos hacia rechazar el guardado; 2026-12-17), usuario (el
 * mail de quien lo genero) y datos (el uso en JSON: Firestore no guarda listas
 * de listas, como los tipos de multa). Lo de este navegador es lo que falta
 * subir: al abrir la pestana con la nube se sube (lo de antes del 2026-11-10 y
 * lo que no se pudo subir sin conexion; si en la nube hay uno mas nuevo del
 * mismo Excel, solapa y periodo, queda ese) y se borra de aca. Se muestran los
 * ultimos MAX; los mas viejos se borran al leer.
 */

const mensajeDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const padre = (tipo: Tipo): string => `informes/${tipo}`;
const rutaDe = (tipo: Tipo, u: Uso<unknown>): string => `${padre(tipo)}/usos/${idDeUso(u)}`;

/** Sube un uso (crea o reemplaza su documento). */
export function subir(tipo: Tipo, uso: Uso<unknown>, mail: string): Promise<void> {
  return reemplazarConHora(rutaDe(tipo, uso), { cuando: uso.cuando, usuario: mail.toLowerCase(), datos: JSON.stringify(uso) }, 'subido');
}

/** Lo de la nube, el mas nuevo primero (los de mas de MAX se borran). */
export async function leerNube<T extends Tipo>(tipo: T): Promise<Uso<FilasDe[T]>[]> {
  const docs = await ultimos(padre(tipo), 'usos', 'cuando', MAX + 20);
  for (const d of docs.slice(MAX)) void borrarDoc(`${padre(tipo)}/usos/${d.id}`).catch(() => {});
  const crudos = docs.slice(0, MAX).map((d) => {
    try {
      return JSON.parse(String(d.datos['datos'] ?? '')) as unknown;
    } catch {
      return null;
    }
  });
  return usosDe(crudos, ES_FILA[tipo]);
}

/** Sube lo que quedo en este navegador (si en la nube no hay uno mas nuevo del mismo) y devuelve la lista junta. */
export async function subirPendientes<T extends Tipo>(tipo: T, nube: Uso<FilasDe[T]>[], mail: string): Promise<Uso<FilasDe[T]>[]> {
  const pendientes = locales(tipo);
  let lista = nube;
  for (const u of pendientes) {
    const alla = nube.find((n) => idDeUso(n) === idDeUso(u));
    if (alla && alla.cuando >= u.cuando) continue;
    await subir(tipo, u, mail);
    lista = agregarUso(lista, u);
  }
  if (pendientes.length) guardarLocales(tipo, []);
  return [...lista].sort((a, b) => (a.cuando < b.cuando ? 1 : a.cuando > b.cuando ? -1 : 0)).slice(0, MAX);
}

/** Borra un uso de la nube o, sin uso, todos los de la pestana. */
export async function borrarEnLaNube(tipo: Tipo, uso?: Uso<unknown>): Promise<void> {
  if (uso) return borrarDoc(rutaDe(tipo, uso));
  const docs = await listar(`${padre(tipo)}/usos`);
  await Promise.all(docs.map((d) => borrarDoc(`${padre(tipo)}/usos/${d.id}`)));
}

export interface Registro<F> {
  usos: Uso<F>[];
  /** Se guarda en la nube (la pagina web con una cuenta de administrador). */
  nube: boolean;
  cargando: boolean;
  /** Lo que no se pudo (leer, guardar o borrar en la nube), para mostrar en el panel. */
  aviso: string;
  anotar: (uso: Uso<F>) => void;
  /** Saca un uso o, sin uso, todos. */
  borrar: (uso?: Uso<F>) => void;
}

export function useRegistro<T extends Tipo>(tipo: T): Registro<FilasDe[T]> {
  const { web, prueba, rol, mail } = useSesionPagina();
  const nube = web && !prueba && rol === 'admin' && Boolean(mail);
  const [usos, setUsos] = useState<Uso<FilasDe[T]>[]>(() => locales(tipo));
  const [cargando, setCargando] = useState(nube);
  const [aviso, setAviso] = useState('');
  /** Para volver a leer la nube (despues de un borrado que fallo). */
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    if (!nube) {
      setUsos(locales(tipo));
      setCargando(false);
      return;
    }
    let vivo = true;
    setCargando(true);
    leerNube(tipo)
      .then((lista) => subirPendientes(tipo, lista, mail))
      .then((lista) => {
        if (vivo) setUsos(lista);
      })
      .catch((e: unknown) => {
        if (vivo) setAviso(`No se pudo leer lo guardado en la nube (${mensajeDe(e)}). Abajo, lo de este navegador.`);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [nube, tipo, mail, vuelta]);

  const anotar = (uso: Uso<FilasDe[T]>): void => {
    setUsos((antes) => agregarUso(antes, uso));
    if (!nube) {
      guardarLocales(tipo, agregarUso(locales(tipo), uso));
      return;
    }
    setAviso('');
    subir(tipo, uso, mail).catch((e: unknown) => {
      // Queda en este navegador y se sube la proxima vez (subirPendientes).
      guardarLocales(tipo, agregarUso(locales(tipo), uso));
      setAviso(`No se pudo guardar en la nube (${mensajeDe(e)}): quedó en este navegador y se sube la próxima vez que abras la pestaña con conexión.`);
    });
  };

  const borrar = (uso?: Uso<FilasDe[T]>): void => {
    const id = uso ? idDeUso(uso) : null;
    setUsos((antes) => (id ? antes.filter((u) => idDeUso(u) !== id) : []));
    guardarLocales(tipo, id ? locales(tipo).filter((u) => idDeUso(u) !== id) : []);
    if (!nube) return;
    borrarEnLaNube(tipo, uso).catch((e: unknown) => {
      setAviso(`No se pudo borrar en la nube (${mensajeDe(e)}).`);
      setVuelta((v) => v + 1);
    });
  };

  return { usos, nube, cargando, aviso, anotar, borrar };
}
