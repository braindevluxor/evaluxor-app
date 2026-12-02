import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App'
import { aplicarTema, temaInicial } from './lib/tema'
import { swNuevoListo } from './lib/version'

// ANTES de la primera pintura: si la persona eligió oscuro, la pantalla ya
// sale oscura. El efecto radial es para el cambio, no para el arranque.
aplicarTema(temaInicial())

// `onNeedReload` en vez del reload automático del plugin: el worker nuevo
// AVISA (swNuevoListo → VersionProvider) y quien decide cuándo recargar es
// la app, con las mismas reglas del cartel de versión (sin cola sin subir y
// sin cortar a quien está evaluando).
registerSW({ immediate: true, onNeedReload: swNuevoListo })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)