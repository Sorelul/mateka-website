import { can } from '@mateka/core/permissions'
import { listCategories } from '@mateka/core/services/categories'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor, serviceContext } from '@/lib/session'

import { CategoryForm } from '../category-form'

export const metadata: Metadata = { title: 'Categorie nouă' }

export default async function NewCategoryPage() {
  const actor = await requireActor()
  if (!can(actor, 'categorii', 'create')) notFound()

  const list = await listCategories(await serviceContext())
  if (!list.ok) notFound()
  // Site-ul are două niveluri: deasupra poate fi doar o categorie principală.
  const parents = list.data.items.filter((item) => item.parentId === null).map(({ id, title }) => ({ id, title }))

  return (
    <>
      <PageHeader
        back={{ href: '/categorii', label: 'Categorii' }}
        title="Categorie nouă"
        description="Doar numele e obligatoriu. Poza o pui după ce o adaugi."
      />
      <CategoryForm mode="create" parents={parents} />
    </>
  )
}
