import { postgresAdapter } from '@payloadcms/db-postgres'
import { resendAdapter } from '@payloadcms/email-resend'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { ro } from '@payloadcms/translations/languages/ro'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { Brands } from './collections/Brands'
import { Categories } from './collections/Categories'
import { CustomerFiles } from './collections/CustomerFiles'
import { Customers } from './collections/Customers'
import { Media } from './collections/Media'
import { Products } from './collections/Products'
import { QuoteAttachments } from './collections/QuoteAttachments'
import { QuoteRequests } from './collections/QuoteRequests'
import { Suppliers } from './collections/Suppliers'
import { Users } from './collections/Users'
import { SiteSettings } from './globals/SiteSettings'
import { migrations } from './migrations'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
    meta: {
      titleSuffix: ' · Mateka',
      icons: [{ rel: 'icon', type: 'image/svg+xml', url: '/favicon.svg' }],
    },
    components: {
      // Navigarea proprie: grupuri cu iconițe, „Panou” sus, numărul cererilor noi.
      Nav: '/components/admin/AdminNav#AdminNav',
      graphics: { Logo: '/components/admin/AdminLogo#AdminLogo' },
      beforeDashboard: ['/components/admin/DashboardStats#DashboardStats'],
    },
  },
  i18n: {
    supportedLanguages: { ro },
    fallbackLanguage: 'ro',
  },
  collections: [
    QuoteRequests,
    Customers,
    QuoteAttachments,
    CustomerFiles,
    Products,
    Categories,
    Brands,
    Suppliers,
    Media,
    Users,
  ],
  globals: [SiteSettings],
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL || '',
    },
    // În producție, migrările care n-au rulat încă rulează la pornire (o bază nouă se creează de aici).
    // Pentru `next start` local pe baza de dezvoltare (făcută prin push), pune SKIP_PROD_MIGRATIONS=1.
    prodMigrations: process.env.SKIP_PROD_MIGRATIONS === '1' ? undefined : migrations,
  }),
  // Fără cheie Resend (local), Payload doar scrie în consolă cui ar fi trimis emailul.
  email: process.env.RESEND_API_KEY
    ? resendAdapter({
        apiKey: process.env.RESEND_API_KEY,
        defaultFromAddress: process.env.EMAIL_FROM_ADDRESS || 'cereri@matekaprodistribution.ro',
        defaultFromName: process.env.EMAIL_FROM_NAME || 'Mateka Pro Distribution',
      })
    : undefined,
  upload: {
    limits: {
      fileSize: 10_000_000, // 10 MB
    },
  },
  sharp,
  plugins: [],
})
