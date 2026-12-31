/*
 * Modo de la pagina. index.html trae <meta name="visualizador-modo">: "local"
 * cuando la sirve el servidor de la PC (los datos llegan por /api) y "web" en
 * la version para Firebase (sin servidor: el motor corre en el navegador con
 * lo publicado).
 */
export const modoWeb = (): boolean => document.querySelector<HTMLMetaElement>('meta[name="visualizador-modo"]')?.content === 'web';
