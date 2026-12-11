import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { ImageResponse } from 'next/og'

/**
 * Iconița pentru ecranul principal pe iPhone (180 px), la adresa fixă /apple-touch-icon.png, pe
 * care iOS o cere și singur. Desenată din același /favicon.svg, ca să nu existe două surse, dar fără
 * colțurile rotunjite: iOS le rotunjește singur, iar colțurile transparente le-ar umple cu negru.
 */
export const dynamic = 'force-static'

export async function GET() {
  const svg = (await readFile(path.join(process.cwd(), 'public/favicon.svg'), 'utf8')).replace(/ rx="[\d.]+"/, ' rx="0"')
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element -- în ImageResponse (Satori) se folosește <img> simplu
    <img src={src} width={180} height={180} alt="" />,
    { width: 180, height: 180 },
  )
}
