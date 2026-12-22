// Proxy server-side para no exponer la clave de Talento Humano en el bundle
// del navegador. La API sólo acepta el header `API_KEY` —el preflight de CORS
// sólo deja pasar `token`, que devuelve 401—, así que el navegador no puede
// llamarla directa ni en dev ni en prod.
export const config = { runtime: 'edge' }

const API_KEY = process.env.TH_API_KEY
const BACKEND = 'https://desarrolloluxor.lat/api/talentohumano/permit/samir/ssst'

export default async function handler(request) {
  if (request.method !== 'GET') {
    return Response.json({ message: 'Método no permitido.' }, { status: 405 })
  }
  if (!API_KEY) {
    return Response.json({ detail: 'Falta configurar TH_API_KEY en Vercel.' }, { status: 500 })
  }

  try {
    const respuesta = await fetch(BACKEND, {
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
