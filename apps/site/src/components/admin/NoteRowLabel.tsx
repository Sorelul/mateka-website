'use client'

import { useRowLabel } from '@payloadcms/ui'

const dateFormatter = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'medium', timeZone: 'Europe/Bucharest' })

/** Titlul fiecărei note din listă: data și începutul textului, ca să se găsească ușor. */
export function NoteRowLabel() {
  const { data, rowNumber } = useRowLabel<{ text?: string; writtenAt?: string }>()
  const date = data?.writtenAt ? dateFormatter.format(new Date(data.writtenAt)) : 'Notă nouă'
  const preview = (data?.text ?? '').replace(/\s+/g, ' ').trim()
  return (
    <span>
      {date}
      {preview ? ` · ${preview.length > 60 ? `${preview.slice(0, 59)}…` : preview}` : ` · ${(rowNumber ?? 0) + 1}`}
    </span>
  )
}
