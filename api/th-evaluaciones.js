// Proxy server-side para no exponer la clave de Talento Humano en el bundle
// del navegador. La API sólo acepta el header `API_KEY` —el preflight de CORS
// sólo deja pasar `token`, que devuelve 401—, así que el navegador no puede
// llamarla directa ni en dev ni en prod.
//
// Va por `/api/th-evaluaciones` con `?recurso=` en vez de dejar armar la URL
// a mano: el recurso sale de UNA lista cerrada, que es lo que evita que el
// proxy se convierta en un Fetch arbitrario desde el cliente. El MISMO mapa
// vive en `vite.config.ts` para el desarrollo — si se agrega un recurso, va
// en los dos lados.
export const config = { runtime: 'edge' }

const API_KEY = process.env.TH_API_KEY
const BASE = 'https://desarrolloluxor.lat/api/evaluaciones/talentohumano/'

/** Los tres recursos que tiene el cierre de Talento Humano. */
const RECURSOS = {
  staff_rotation: 'staff_rotation',
  monthly_absences: 'monthly_absences',
  staff_coverage: 'staff_coverage'
}

export default async function handler(request) {
  if (request.method !== 'GET') {
    return Response.json({ message: 'Método no permitido.' }, { status: 405 })
  }
  if (!API_KEY) {
    return Response.json({ detail: 'Falta configurar TH_API_KEY en Vercel.' }, { status: 500 })
  }

  const url = new URL(request.url)
  const recurso = url.searchParams.get('recurso') ?? ''
  const destino = RECURSOS[recurso]
  if (!destino) {
    return Response.json({ message: `Recurso no permitido: ${recurso}.` }, { status: 400 })
  }

  try {
    const objetivo = new URL(destino, BASE)
    // El PERÍODO del cierre: la API lo pide como year y month.
    for (const parametro of ['year', 'month']) {
      const valor = url.searchParams.get(parametro)
      if (valor) objetivo.searchParams.set(parametro, valor)
    }

    const respuesta = await fetch(objetivo.toString(), {
      headers: { Accept: 'application/json', API_KEY }
    })

    return new Response(await respuesta.text(), {
      status: respuesta.status,
      headers: {
        'Content-Type': respuesta.headers.get('content-type') ?? 'application/json',
        'Cache-Control': 'no-store'
      }
    })
  } catch {
    return Response.json({ message: 'Sin conexión con la API de Talento Humano.' }, { status: 502 })
  }
}
