/** Un bloc JSON-LD pentru Google. `<` se scapă, ca textul din date să nu poată închide tag-ul <script>. */
export function JsonLd({ data }: { data: object | null }) {
  if (!data) return null
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  )
}
