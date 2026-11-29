import { afterEach, describe, expect, it, vi } from 'vitest'

import { passwordLinkEmail, sendEmail } from '../src/email'
import { MAX_INT, parseId } from '../src/services/context'

describe('sendEmail fără RESEND_API_KEY', () => {
  const previous = { key: process.env.RESEND_API_KEY, env: process.env.NODE_ENV }
  const secret = 'http://admin.test/api/auth/reset-password/COD-SECRET-123?callbackURL=%2Fparola-noua'
  const message = { to: ['test@example.com'], ...passwordLinkEmail({ name: 'Test local', url: secret, kind: 'reset' }) }

  const restore = (key: 'RESEND_API_KEY' | 'NODE_ENV', value: string | undefined) => {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }

  afterEach(() => {
    vi.restoreAllMocks()
    restore('RESEND_API_KEY', previous.key)
    restore('NODE_ENV', previous.env)
  })

  const printed = (...spies: { mock: { calls: unknown[][] } }[]) =>
    spies.flatMap((spy) => spy.mock.calls.flat()).map(String).join('\n')

  it('în producție scrie doar destinatarul, subiectul și avertismentul, fără link', async () => {
    delete process.env.RESEND_API_KEY
    process.env.NODE_ENV = 'production'
    const spies = [vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'log'), vi.spyOn(console, 'error')]
    spies.forEach((spy) => spy.mockImplementation(() => {}))
    expect(await sendEmail(message)).toEqual({ sent: false, reason: 'no_api_key' })
    const output = printed(...spies)
    expect(output).toContain('test@example.com')
    expect(output).toContain(message.subject)
    expect(output).toContain('NU a plecat')
    expect(output).not.toContain('COD-SECRET-123')
  })

  it('local (în afara producției) scrie și textul, cu linkul', async () => {
    delete process.env.RESEND_API_KEY
    process.env.NODE_ENV = 'development'
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    await sendEmail(message)
    expect(printed(info)).toContain('COD-SECRET-123')
  })
})

describe('parseId', () => {
  it('primește numere întregi și texte doar cu cifre, între 1 și MAX_INT', () => {
    expect(parseId(5)).toBe(5)
    expect(parseId('42')).toBe(42)
    expect(parseId('007')).toBe(7)
    expect(parseId(String(MAX_INT))).toBe(MAX_INT)
  })

  it('refuză restul (null), fără să ajungă în SQL', () => {
    for (const value of [0, -1, 1.5, MAX_INT + 1, '99999999999', '-1', '1e3', ' 1', '1 ', '', null, undefined, {}, [1], NaN]) {
      expect(parseId(value), String(value)).toBeNull()
    }
  })
})
