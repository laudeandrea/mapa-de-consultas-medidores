// cambios-ruta.ts
//
// Que hora vale cuando hay dos cambios de ruta del mismo medidor, uno de la
// pagina y otro de la PC (publicar.ts, sincronizarCambiosRuta: gana el mas nuevo).

/**
 * La de un cambio hecho en la pagina es `subido`, la del servidor (firestore.rules
 * la exige). `cuando` la pone el celular: con el reloj adelantado, ese cambio les
 * ganaba a las correcciones siguientes; con el reloj atrasado, se perdia el (el
 * usuario, 2026-12-25). La de uno hecho en la PC es `cuando`: su `subido` es la
 * hora en que se publico.
 */
export const horaDelCambio = (d: Record<string, unknown>): unknown => (d['usuario'] === 'PC' ? d['cuando'] : (d['subido'] ?? d['cuando']));
