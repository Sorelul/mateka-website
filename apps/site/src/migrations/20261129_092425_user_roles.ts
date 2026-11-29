import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "users" ADD COLUMN "active" boolean DEFAULT true;
  ALTER TABLE "users" ADD COLUMN "is_admin" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_cereri_read" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_cereri_create" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_cereri_update" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_cereri_delete" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_clienti_read" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_clienti_create" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_clienti_update" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_clienti_delete" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_produse_read" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_produse_create" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_produse_update" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_produse_delete" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_categorii_read" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_categorii_create" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_categorii_update" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_categorii_delete" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_furnizori_read" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_furnizori_create" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_furnizori_update" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_furnizori_delete" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_setari_read" boolean DEFAULT false;
  ALTER TABLE "users" ADD COLUMN "permissions_setari_update" boolean DEFAULT false;`)

  // Până acum orice cont putea face tot: conturile existente rămân administratori, ca nimeni să nu rămână pe dinafară.
  await db.execute(sql`UPDATE "users" SET "is_admin" = true, "active" = true;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "users" DROP COLUMN "active";
  ALTER TABLE "users" DROP COLUMN "is_admin";
  ALTER TABLE "users" DROP COLUMN "permissions_cereri_read";
  ALTER TABLE "users" DROP COLUMN "permissions_cereri_create";
  ALTER TABLE "users" DROP COLUMN "permissions_cereri_update";
  ALTER TABLE "users" DROP COLUMN "permissions_cereri_delete";
  ALTER TABLE "users" DROP COLUMN "permissions_clienti_read";
  ALTER TABLE "users" DROP COLUMN "permissions_clienti_create";
  ALTER TABLE "users" DROP COLUMN "permissions_clienti_update";
  ALTER TABLE "users" DROP COLUMN "permissions_clienti_delete";
  ALTER TABLE "users" DROP COLUMN "permissions_produse_read";
  ALTER TABLE "users" DROP COLUMN "permissions_produse_create";
  ALTER TABLE "users" DROP COLUMN "permissions_produse_update";
  ALTER TABLE "users" DROP COLUMN "permissions_produse_delete";
  ALTER TABLE "users" DROP COLUMN "permissions_categorii_read";
  ALTER TABLE "users" DROP COLUMN "permissions_categorii_create";
  ALTER TABLE "users" DROP COLUMN "permissions_categorii_update";
  ALTER TABLE "users" DROP COLUMN "permissions_categorii_delete";
  ALTER TABLE "users" DROP COLUMN "permissions_furnizori_read";
  ALTER TABLE "users" DROP COLUMN "permissions_furnizori_create";
  ALTER TABLE "users" DROP COLUMN "permissions_furnizori_update";
  ALTER TABLE "users" DROP COLUMN "permissions_furnizori_delete";
  ALTER TABLE "users" DROP COLUMN "permissions_setari_read";
  ALTER TABLE "users" DROP COLUMN "permissions_setari_update";`)
}
