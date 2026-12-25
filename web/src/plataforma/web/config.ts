/*
 * La configuracion de la pagina web (config-web.json, lo escribe el armado de
 * la pagina: vite.config.ts). Trae el proyecto de Firebase; con "prueba":
 * true (npm run web:probar), los datos salen de dist/paquetes y no hay login:
 * solo para probar la pagina en la PC, nunca se despliega.
 */

export interface ConfigWeb {
  /** Clave publica de la API web del proyecto (no es secreta: identifica al proyecto). */
  apiKey: string;
  proyecto: string;
  prueba?: boolean;
}

let config: Promise<ConfigWeb> | null = null;

export function leerConfig(): Promise<ConfigWeb> {
  config ??= fetch('config-web.json', { cache: 'no-store' }).then(async (res) => {
    if (!res.ok) throw new Error('Falta config-web.json: armá la página con npm run web:desplegar.');
    const c = (await res.json()) as ConfigWeb;
    if (!c.prueba && (!c.apiKey || !c.proyecto)) throw new Error('config-web.json no tiene el proyecto de Firebase (FIREBASE_API_KEY y FIREBASE_PROYECTO en .env).');
    return c;
  });
  return config;
}
