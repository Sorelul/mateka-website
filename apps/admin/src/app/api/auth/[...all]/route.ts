// Rutele Better Auth (/api/auth/*): intrare, ieșire, link de parolă, parolă nouă.
import { getAuth } from '@/lib/auth'

export const GET = (request: Request) => getAuth().handler(request)

export const POST = (request: Request) => getAuth().handler(request)
