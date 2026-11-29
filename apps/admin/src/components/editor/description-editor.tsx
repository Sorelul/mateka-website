'use client'

/**
 * Editorul descrierilor de produs (Tiptap 3): îngroșat, cursiv, titlu (h3), listă, link și tabel —
 * exact ce păstrează `sanitizeProductHtml` la salvare. Restul (tăiat, subliniat, cod, citat, linie)
 * e oprit, ca omul să nu vadă formatare care dispare după salvare.
 *
 * Tastatura: în bara de unelte, săgețile stânga/dreapta trec de la un buton la altul (un singur
 * buton e în ordinea Tab), apoi Tab intră în text. Scurtături: Ctrl+B, Ctrl+I, Ctrl+Shift+8 (listă).
 *
 * Neatins nu înseamnă schimbat: Tiptap rescrie HTML-ul la încărcare (tabele, `<br />` → `<br>`), deci
 * „ce era” se ia din prima ieșire a editorului, nu din textul din bază. `onChange` pleacă doar după ce
 * omul a scris, a lipit sau a folosit bara; dacă textul ajunge iar ca la început, primește înapoi
 * valoarea de la început, ca formularul să nu mai pară schimbat. ('' când textul e gol.)
 *
 * La lipire, titlurile devin h3, `b` → `strong`, `i` → `em` (pe loc, în browser); restul îl curăță
 * serverul la salvare (`sanitizeProductHtml`).
 */
import { TableKit } from '@tiptap/extension-table'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

export type DescriptionEditorProps = {
  value: string
  onChange: (html: string) => void
  /** Id-ul etichetei de deasupra (aria-labelledby). */
  labelledBy: string
  describedBy?: string
  readOnly?: boolean
  invalid?: boolean
}

const contentClass = cn(
  'min-h-40 px-4 py-3.5 text-base leading-relaxed text-foreground outline-none',
  '[&_p]:my-2 [&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-bold',
  '[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:my-0.5',
  '[&_a]:text-primary-hover [&_a]:underline [&_strong]:font-bold [&_em]:italic',
  '[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-line-strong [&_td]:px-2 [&_td]:py-1.5 [&_td]:align-top',
  '[&_th]:border [&_th]:border-line-strong [&_th]:bg-paper [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold',
  '[&_td_p]:my-0 [&_th_p]:my-0 [&_.selectedCell]:bg-primary-soft',
)

type ToolButton = {
  key: string
  label: string
  /** Ce scrie pe buton (implicit `label`). */
  text?: ReactNode
  pressed?: boolean
  onPress: () => void
  className?: string
}

/**
 * HTML-ul lipit, potrivit înainte să-l citească Tiptap: titlurile devin h3, `b` → `strong`, `i` → `em`.
 * Un `b` cu „font-weight: normal” (Google Docs îmbracă așa tot textul) se scoate, nu se îngroașă.
 */
export const transformPastedHtml = (html: string): string => {
  if (typeof DOMParser === 'undefined') return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const rename = (element: Element, tag: string | null) => {
    if (!tag) {
      element.replaceWith(...element.childNodes)
      return
    }
    const replacement = doc.createElement(tag)
    replacement.append(...element.childNodes)
    element.replaceWith(replacement)
  }
  doc.body.querySelectorAll('h1, h2, h4, h5, h6').forEach((element) => rename(element, 'h3'))
  doc.body.querySelectorAll('b').forEach((element) => {
    const weight = (element as HTMLElement).style.fontWeight
    rename(element, weight === 'normal' || weight === '400' ? null : 'strong')
  })
  doc.body.querySelectorAll('i').forEach((element) => rename(element, 'em'))
  return doc.body.innerHTML
}

/** HTML-ul editorului; '' când nu e text. */
const htmlOf = (editor: Editor): string => (editor.isEmpty ? '' : editor.getHTML())

const normalizeUrl = (value: string): string | null => {
  const trimmed = value.trim()
  if (!trimmed) return null
  // O pagină din site („/produs/dulap”, „/catalog/cherestea”), fără „//altul”.
  if (/^\/(?!\/)\S*$/.test(trimmed)) return trimmed
  if (/^(https?:\/\/|mailto:|tel:)/i.test(trimmed)) return trimmed
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return `mailto:${trimmed}`
  if (/^\+?[\d\s]{9,}$/.test(trimmed)) return `tel:${trimmed.replace(/\s/g, '')}`
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(trimmed)) return `https://${trimmed}`
  return null
}

/** Bara de unelte, după tiparul WAI-ARIA „toolbar”: un singur buton în ordinea Tab, săgețile mută. */
const Toolbar = ({
  label,
  buttons,
  disabled,
  onInteract,
}: {
  label: string
  buttons: ToolButton[]
  disabled?: boolean
  /** Un clic pe un buton (înainte de buton): omul schimbă ceva. */
  onInteract?: () => void
}) => {
  const [active, setActive] = useState(0)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const current = Math.min(active, buttons.length - 1)

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = buttons.length - 1
    const next =
      event.key === 'ArrowRight'
        ? current === last
          ? 0
          : current + 1
        : event.key === 'ArrowLeft'
          ? current === 0
            ? last
            : current - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    setActive(next)
    refs.current[next]?.focus()
  }

  return (
    <div
      role="toolbar"
      onClickCapture={onInteract}
      aria-label={label}
      onKeyDown={move}
      className="flex flex-wrap gap-1 border-b border-line bg-paper/70 p-1.5"
    >
      {buttons.map((button, index) => (
        <button
          key={button.key}
          ref={(element) => {
            refs.current[index] = element
          }}
          type="button"
          tabIndex={index === current ? 0 : -1}
          aria-pressed={button.pressed === undefined ? undefined : button.pressed}
          aria-label={button.text ? button.label : undefined}
          title={button.label}
          disabled={disabled}
          onFocus={() => setActive(index)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={button.onPress}
          className={cn(
            'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2.5 text-[15px] font-semibold text-foreground transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-50 aria-pressed:bg-ink aria-pressed:text-white',
            button.className,
          )}
        >
          {button.text ?? button.label}
        </button>
      ))}
    </div>
  )
}

const LinkRow = ({ editor, onDone }: { editor: Editor; onDone: () => void }) => {
  const inputId = useId()
  const [url, setUrl] = useState(() => (editor.getAttributes('link').href as string | undefined) ?? '')
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => inputRef.current?.focus(), [])

  const apply = () => {
    const href = normalizeUrl(url)
    if (!href) {
      setError('Adresa nu arată bine. Scrie-o ca www.exemplu.ro sau https://…')
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    onDone()
  }

  return (
    <div className="flex flex-col gap-2 border-b border-line bg-white p-3">
      <label htmlFor={inputId} className="text-[15px] font-semibold">
        Adresa linkului
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          ref={inputRef}
          value={url}
          inputMode="url"
          autoComplete="off"
          placeholder="www.exemplu.ro"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${inputId}-error` : undefined}
          onChange={(event) => {
            setUrl(event.target.value)
            setError(null)
          }}
          onKeyDown={(event) => {
            // Enter pune linkul (nu trimite formularul produsului); Escape renunță.
            if (event.key === 'Enter') {
              event.preventDefault()
              apply()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              onDone()
              editor.commands.focus()
            }
          }}
          className="h-11 min-w-0 flex-1 rounded-lg border border-input px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 aria-invalid:border-destructive"
        />
        <button
          type="button"
          onClick={apply}
          className="h-11 rounded-lg bg-ink px-4 text-[15px] font-semibold text-white hover:bg-ink-soft focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
        >
          Pune linkul
        </button>
        {editor.isActive('link') ? (
          <button
            type="button"
            onClick={() => {
              editor.chain().focus().extendMarkRange('link').unsetLink().run()
              onDone()
            }}
            className="h-11 rounded-lg border border-input bg-white px-4 text-[15px] font-semibold hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            Scoate linkul
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => {
            onDone()
            editor.commands.focus()
          }}
          className="h-11 rounded-lg px-3 text-[15px] font-semibold text-text-2 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
        >
          Renunță
        </button>
      </div>
      {error ? (
        <p id={`${inputId}-error`} className="text-[15px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export const DescriptionEditor = ({
  value,
  onChange,
  labelledBy,
  describedBy,
  readOnly = false,
  invalid = false,
}: DescriptionEditorProps) => {
  const [linkOpen, setLinkOpen] = useState(false)
  // Ultimul HTML trimis de editor: o valoare venită din afară (Renunță, alt produs) se pune în editor.
  const emitted = useRef(value)
  // Valoarea din formular care înseamnă „neschimbat” și HTML-ul pe care îl scoate editorul pentru ea.
  const original = useRef(value)
  const baseline = useRef<string | null>(null)
  // Omul a scris, a lipit, a tras ceva sau a folosit bara: de acum, o actualizare e o schimbare a lui.
  const touched = useRef(false)
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  // Aceleași funcții la fiecare randare (le primește editorul o dată și `setOptions` după).
  const [{ domEvents, markTouched }] = useState(() => {
    const markTouched = () => {
      touched.current = true
      return false
    }
    return {
      markTouched,
      domEvents: { beforeinput: markTouched, keydown: markTouched, paste: markTouched, drop: markTouched, cut: markTouched },
    }
  })

  const editor = useEditor({
    // Next randează întâi pe server: editorul se face doar în browser.
    immediatelyRender: false,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [3] },
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        underline: false,
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: 'https',
          protocols: ['mailto', 'tel'],
          HTMLAttributes: { rel: null, target: null },
        },
      }),
      TableKit.configure({ table: { resizable: false } }),
    ],
    content: value,
    editorProps: { transformPastedHTML: transformPastedHtml, handleDOMEvents: domEvents },
    onCreate: ({ editor: current }) => {
      baseline.current = htmlOf(current)
    },
    onUpdate: ({ editor: current }) => {
      const html = htmlOf(current)
      // Tiptap își potrivește singur conținutul (tabele, rânduri): asta e noul „neschimbat”, nu o schimbare.
      if (!touched.current) {
        baseline.current = html
        return
      }
      const next = html === baseline.current ? original.current : html
      emitted.current = next
      onChangeRef.current(next)
    },
  })

  useEffect(() => {
    if (!editor || value === emitted.current) return
    emitted.current = value
    original.current = value
    editor.commands.setContent(value, { emitUpdate: false })
    baseline.current = htmlOf(editor)
    touched.current = false
  }, [editor, value])

  useEffect(() => {
    editor?.setEditable(!readOnly)
  }, [editor, readOnly])

  // Atributele zonei de text (eticheta, explicația, eroarea) se schimbă odată cu formularul.
  useEffect(() => {
    editor?.setOptions({
      editorProps: {
        // `setOptions` înlocuiește tot `editorProps`: lipirea și urmărirea tastaturii rămân.
        transformPastedHTML: transformPastedHtml,
        handleDOMEvents: domEvents,
        attributes: {
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-labelledby': labelledBy,
          ...(describedBy ? { 'aria-describedby': describedBy } : {}),
          ...(invalid ? { 'aria-invalid': 'true' } : {}),
          ...(readOnly ? { 'aria-readonly': 'true' } : {}),
          class: contentClass,
        },
      },
    })
  }, [editor, labelledBy, describedBy, invalid, readOnly, domEvents])

  const state = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? {
            bold: current.isActive('bold'),
            italic: current.isActive('italic'),
            heading: current.isActive('heading', { level: 3 }),
            list: current.isActive('bulletList'),
            link: current.isActive('link'),
            table: current.isActive('table'),
          }
        : null,
  })

  const chain = () => editor!.chain().focus()
  const buttons: ToolButton[] = editor
    ? [
        {
          key: 'bold',
          label: 'Îngroșat (Ctrl+B)',
          text: <span className="text-base font-extrabold">B</span>,
          pressed: state?.bold,
          onPress: () => chain().toggleBold().run(),
        },
        {
          key: 'italic',
          label: 'Cursiv (Ctrl+I)',
          text: <span className="font-serif text-base italic">I</span>,
          pressed: state?.italic,
          onPress: () => chain().toggleItalic().run(),
        },
        { key: 'heading', label: 'Titlu', pressed: state?.heading, onPress: () => chain().toggleHeading({ level: 3 }).run() },
        { key: 'list', label: 'Listă', pressed: state?.list, onPress: () => chain().toggleBulletList().run() },
        {
          key: 'link',
          label: 'Link',
          pressed: state?.link,
          onPress: () => setLinkOpen((open) => !open),
        },
        {
          key: 'table',
          label: 'Tabel',
          pressed: state?.table,
          onPress: () => {
            if (!editor.isActive('table')) chain().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()
            else editor.commands.focus()
          },
        },
      ]
    : []

  const tableButtons: ToolButton[] =
    editor && state?.table
      ? [
          { key: 'row', label: 'Rând nou dedesubt', onPress: () => chain().addRowAfter().run() },
          { key: 'col', label: 'Coloană nouă la dreapta', onPress: () => chain().addColumnAfter().run() },
          { key: 'delrow', label: 'Șterge rândul', onPress: () => chain().deleteRow().run() },
          { key: 'delcol', label: 'Șterge coloana', onPress: () => chain().deleteColumn().run() },
          {
            key: 'deltable',
            label: 'Șterge tabelul',
            onPress: () => chain().deleteTable().run(),
            className: 'text-destructive',
          },
        ]
      : []

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border border-input bg-white focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25',
        invalid && 'border-destructive',
        readOnly && 'bg-muted',
      )}
    >
      {editor ? (
        <>
          {/* Un buton din bară e o schimbare făcută de om. */}
          <Toolbar label="Formatare descriere" buttons={buttons} disabled={readOnly} onInteract={markTouched} />
          {tableButtons.length > 0 && !readOnly ? (
            <Toolbar label="Tabelul" buttons={tableButtons} onInteract={markTouched} />
          ) : null}
          {linkOpen && !readOnly ? <LinkRow editor={editor} onDone={() => setLinkOpen(false)} /> : null}
        </>
      ) : (
        <div className="min-h-[57px] border-b border-line bg-paper/70" aria-hidden />
      )}
      <EditorContent editor={editor} />
    </div>
  )
}
