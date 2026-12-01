// @vitest-environment jsdom
/**
 * LA SALIDA DEL SEGUNDO FACTOR.
 *
 * El paso TOTP era una puerta de un solo sentido: una vez que aparecía, lo
 * único que devolvía al formulario de usuario y clave era un F5. Este test
 * monta `LoginPage` de verdad (jsdom + createRoot), aprieta «Volver al
 * inicio de sesión» y mira las dos cosas que tienen que pasar:
 *
 *  1. se cierra la sesión a medias (aal1) que abrió la contraseña —es lo
 *     único honesto, porque `totpPendiente` lo miran las guards y apagarlo
 *     sin cerrar la sesión dejaría entrar a la app sin el segundo factor—;
 *  2. la cara vuelve a ser la de usuario y contraseña, con lo que ya se
 *     había escrito todavía escrito.
 *
 * El contexto se mockea entero: el `signOut` del mock reproduce lo que hace
 * el de verdad (pone `totpPendiente` en false).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { LoginPage } from './LoginPage'

const llamadas = vi.hoisted(() => ({ signOut: 0 }))

vi.mock('../../context/AuthContext', async () => {
  const { useState } = await import('react')
  return {
    useAuth: () => {
      // La sesión quedó abierta sin el segundo factor: es el estado real
      // en el que se pinta esta cara.
      const [totpPendiente, setTotpPendiente] = useState(true)
      return {
        session: null,
        profile: null,
        loading: false,
        perfilListo: true,
        recuperando: false,
        totpPendiente,
        signIn: async () => ({ totp: true }),
        signOut: async () => {
          llamadas.signOut += 1
          setTotpPendiente(false)
        },
        verificarTotp: async () => ({}),
        recuperarAcceso: async () => ({}),
        definirNuevaContrasena: async () => ({})
      }
    }
  }
})

let container: HTMLDivElement
let root: Root

const cuerpo = () => container.textContent ?? ''

const boton = (texto: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto)

async function montar() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    )
  })
}

/** Escribe en un input como lo haría la persona (React lee el evento). */
async function escribir(campo: HTMLInputElement, texto: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  setter?.call(campo, texto)
  await act(async () => {
    campo.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  llamadas.signOut = 0
})

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
})

describe('login · el paso de dos factores tiene salida', () => {
  it('«Volver al inicio de sesión» cierra la sesión a medias y devuelve el formulario', async () => {
    await montar()
    // Estamos en la cara del código…
    expect(cuerpo()).toContain('Verificación en dos pasos')
    expect(cuerpo()).not.toContain('Correo electrónico')

    const volver = boton('Volver al inicio de sesión')
    expect(volver).toBeTruthy()
    await act(async () => {
      volver!.click()
    })

    // 1) Se cerró la sesión que abrió la contraseña…
    expect(llamadas.signOut).toBe(1)
    // 2) …y la pantalla volvió al usuario y la contraseña.
    expect(cuerpo()).toContain('Correo electrónico')
    expect(cuerpo()).toContain('Contraseña')
    expect(cuerpo()).not.toContain('Verificación en dos pasos')
  })

  it('conserva lo que ya se había escrito en los campos', async () => {
    await montar()
    const volver = boton('Volver al inicio de sesión')
    await act(async () => volver!.click())

    const campo = container.querySelector('input[autocomplete="username"]') as HTMLInputElement
    expect(campo).toBeTruthy()
    await escribir(campo, 'ana.lopez')
    expect(campo.value).toBe('ana.lopez')

    // Y se puede volver a intentar: el formulario responde normal.
    const clave = container.querySelector('input[autocomplete="current-password"]') as HTMLInputElement
    await escribir(clave, 'secreta')
    expect(clave.value).toBe('secreta')
  })
})
