import { tagsToText } from '@mateka/core/forms/customers'
import { can } from '@mateka/core/permissions'
import { getCustomer } from '@mateka/core/services/customers'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor, serviceContext } from '@/lib/session'

import { CustomerForm } from '../../customer-form'
import { DeleteCustomerButton } from '../../delete-customer-button'

type Props = { params: Promise<{ id: string }> }

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getCustomer(await serviceContext(), (await params).id)
  return { title: result.ok ? `Datele lui ${result.data.name}` : 'Client' }
}

/** „Schimbă datele”: contactul clientului și, jos, ștergerea. */
export default async function CustomerDataPage({ params }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'clienti', 'read')) notFound()

  const result = await getCustomer(await serviceContext(), (await params).id)
  if (!result.ok) notFound()
  const customer = result.data

  return (
    <>
      <PageHeader
        back={{ href: `/clienti/${customer.id}`, label: customer.name }}
        title="Datele clientului"
        description="Telefoanele scrise altfel (0722…, +40 722…) sunt același număr: dublurile se scot singure la salvare."
      />
      <CustomerForm
        // Altă versiune = formular nou, cu valorile din bază.
        key={customer.version}
        mode="edit"
        customerId={customer.id}
        version={customer.version}
        canUpdate={can(actor, 'clienti', 'update')}
        initial={{
          name: customer.name,
          kind: customer.kind,
          company: customer.company ?? '',
          cui: customer.cui ?? '',
          address: customer.address ?? '',
          phones: customer.phones.length > 0 ? customer.phones.map(({ number }) => ({ number })) : [{ number: '' }],
          emails: customer.emails.length > 0 ? customer.emails.map(({ email }) => ({ email })) : [{ email: '' }],
          tags: tagsToText(customer.tags),
        }}
        footer={
          <DeleteCustomerButton
            customerId={customer.id}
            name={customer.name}
            version={customer.version}
            hasRequests={customer.hasRequests}
            noteCount={customer.notes.length}
            fileCount={customer.files.length}
            canDelete={can(actor, 'clienti', 'delete')}
          />
        }
      />
    </>
  )
}
