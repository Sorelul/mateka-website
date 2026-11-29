'use client'

/**
 * Când cade chiar cadrul paginii (layout-ul de bază). Înlocuiește tot documentul, deci nu are fonturile
 * și stilurile adminului: doar stiluri scrise aici.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && 'digest' in error ? String((error as { digest?: string }).digest ?? '') : ''

  return (
    <html lang="ro">
      <body style={{ margin: 0, background: '#F3F1EC', color: '#1C1A17', fontFamily: 'system-ui, sans-serif' }}>
        <title>Ceva n-a mers · Admin Mateka</title>
        <main style={{ maxWidth: 560, margin: '0 auto', padding: '64px 24px', display: 'grid', gap: 16 }}>
          <h1 style={{ margin: 0, fontSize: 36 }}>Ceva n-a mers</h1>
          <p style={{ margin: 0, fontSize: 16, color: '#3F3B35' }}>
            Reîncarcă pagina; dacă se repetă, spune-i administratorului.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              justifySelf: 'start',
              minHeight: 48,
              padding: '0 20px',
              border: 0,
              borderRadius: 10,
              background: '#C2410C',
              color: '#FFFFFF',
              fontSize: 16,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Încearcă din nou
          </button>
          {digest ? (
            <p style={{ margin: 0, fontSize: 14, color: '#5F5A52' }}>Codul erorii, pentru administrator: {digest}</p>
          ) : null}
        </main>
      </body>
    </html>
  )
}
