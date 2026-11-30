/**
 * Schema bazei noi (`mateka_app`). Clientul Drizzle și drizzle-kit trebuie să folosească
 * `casing: 'snake_case'`: cheile TS sunt camelCase, coloanele din bază snake_case.
 * Corespondența cu colecțiile Payload: docs/admin-nou/schema.md.
 */
export * from './values'
export * from './auth'
export * from './files'
export * from './catalog'
export * from './customers'
export * from './requests'
export * from './settings'
export * from './stock'
export * from './fleet'
export * from './audit'
export * from './outbox'
export * from './copy'
export * from './relations'
