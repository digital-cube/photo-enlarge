import {
  type connect,
  createApiKey,
  createTenant,
  findTenantBySlug,
  listApiKeys,
  revokeApiKey,
} from "@vol-a/server";

type VolaDb = ReturnType<typeof connect>["db"];

const TENANT = "photo-enlarge";
const KEY_NAME = "server";

/**
 * Ključ kojim servis pristupa vola. Živi samo u memoriji procesa: svaki start povlači ključ
 * prethodnog i pravi nov, pa se tajna nigde ne čuva. Zato na jednoj bazi radi jedan servis.
 */
export async function issueServerKey(db: VolaDb): Promise<string> {
  const tenant = (await findTenantBySlug(db, TENANT)) ?? (await createTenant(db, { slug: TENANT }));
  for (const key of await listApiKeys(db, { tenantId: tenant.id })) {
    if (key.name === KEY_NAME && !key.revoked_at) await revokeApiKey(db, key.id);
  }
  const { key } = await createApiKey(db, {
    tenantId: tenant.id,
    name: KEY_NAME,
    env: "live",
    scopes: ["files:read", "files:write"],
  });
  return key;
}
