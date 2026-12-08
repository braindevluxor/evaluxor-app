// La config de los TESTS, separada de `vite.config.ts` para que el build
// de producción NO dependa de vitest: `vite.config.ts` vuelve a importar
// `defineConfig` de Vite y éste le suma sólo la sección `test`.
//
// `mergeConfig` trae TODO lo de Vite (plugins, define, proxy), así que los
// tests corren con la misma config que siempre — cambiar esto acá no
// cambia la app.
import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // Workers por THREAD y no por PROCESO: el aislamiento es el mismo
      // (cada archivo sigue en su contexto) y en Windows el arranque de
      // ~190 procesos cuesta más que los tests mismos — la suite baja de
      // ~70-85 s a ~48 s. `isolate: false` (reutilizar un worker entre
      // archivos) también se probó y ROMPE: los mocks de supabase de un
      // archivo se filtran al siguiente.
      pool: 'threads'
    }
  })
)
