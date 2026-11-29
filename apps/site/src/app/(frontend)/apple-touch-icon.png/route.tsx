import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { ImageResponse } from 'next/og'

/**
 * Iconița pentru ecranul principal pe iPhone (180 px), la adresa fixă /apple-touch-icon.png, pe
 * care iOS o cere și singur. Desenată din același /favicon.svg, ca să nu existe două surse.
 */
export const dynamic = 'force-static'

export async function GET() {
  const svg = await readFile(path.join(process.cwd(), 'public/favicon.svg'))
  const src = `data:image/svg+xml;base64,${svg.toString('base64')}`
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element -- în ImageResponse (Satori) se folosește <img> simplu
    <img src={src} width={180} height={180} alt="" />,
    { width: 180, height: 180 },
  )
}
