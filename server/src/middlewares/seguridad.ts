import type { RequestHandler } from 'express';

/*
 * Cabeceras de seguridad de todas las respuestas. La pagina solo carga sus
 * propios archivos y, de afuera, los mosaicos del fondo del mapa (Esri): la
 * misma politica que la pagina web en Firebase (firebase.json), sin Firebase,
 * que en la PC no se usa.
 */
export const POLITICA_DE_CONTENIDO = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://server.arcgisonline.com",
  "connect-src 'self' https://server.arcgisonline.com",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

/**
 * Lo que la pagina puede pedirle al navegador (la misma en firebase.json): la
 * ubicacion solo para "Cerca mio" y compartir solo el Parte del dia, de esta
 * pagina; camara, microfono, pagos, USB y lo demas, nunca (ni un script
 * ajeno que se colara).
 */
export const POLITICA_DE_PERMISOS = [
  'geolocation=(self)',
  'web-share=(self)',
  'camera=()',
  'microphone=()',
  'payment=()',
  'usb=()',
  'serial=()',
  'hid=()',
  'bluetooth=()',
  'midi=()',
  'display-capture=()',
].join(', ');

export const seguridad: RequestHandler = (_req, res, next) => {
  res.setHeader('Content-Security-Policy', POLITICA_DE_CONTENIDO);
  res.setHeader('Permissions-Policy', POLITICA_DE_PERMISOS);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  // Otra pagina no puede quedarse con una referencia a esta ventana (al abrirla) ni cargar sus archivos.
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
};
