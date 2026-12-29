import { fileURLToPath } from "node:url";
import * as memento from "@jsmemento/server";
import { and, eq, isNull } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";

export type ActivityType =
  | "PHOTO_UPLOADED"
  | "ENLARGE_QUEUED"
  | "ENLARGE_STARTED"
  | "ENLARGE_FINISHED"
  | "ENLARGE_FAILED"
  | "ENLARGE_CANCELED";

const TENANT = { slug: "photo-enlarge", name: "photo-enlarge" };
const KEY_NAME = "server";
const TEMPLATES = fileURLToPath(new URL("../templates", import.meta.url));

/** Beleži šta se desilo sa fotografijom. Rečenice su u `server/templates/<DOGAĐAJ>.<jezik>.hbs`. */
export class Activity {
  readonly renderer: memento.EventRenderer;
  private readonly db: memento.Database;
  private readonly bus: memento.LocalBus;
  private readonly log: FastifyBaseLogger;
  private readonly tenant: memento.TenantContext;

  private constructor(
    db: memento.Database,
    bus: memento.LocalBus,
    log: FastifyBaseLogger,
    tenant: memento.TenantContext,
  ) {
    this.db = db;
    this.bus = bus;
    this.log = log;
    this.tenant = tenant;
    this.renderer = new memento.EventRenderer({
      db,
      defaultLocale: "sr",
      bundled: new Map([
        ...memento.loadTemplateDir(memento.BUNDLED_TEMPLATES_DIR),
        ...memento.loadTemplateDir(TEMPLATES),
      ]),
      onError: (error, template) => log.error({ err: error, template }, "memento šablon"),
    });
  }

  static async open(db: memento.Database, bus: memento.LocalBus, log: FastifyBaseLogger) {
    const known = (await memento.listTenants(db)).find((tenant) => tenant.slug === TENANT.slug);
    const { id, slug, name } = known ?? (await memento.createTenant(db, TENANT));
    return new Activity(db, bus, log, {
      tenantId: id,
      tenantSlug: slug,
      tenantName: name,
      apiKeyId: null,
      scopes: ["admin"],
    });
  }

  /** Neuspeo upis se samo loguje: dnevnik ne sme da obori posao koji opisuje. */
  async record(type: ActivityType, photoId: string, payload: Record<string, unknown>) {
    const event = { event_type: type, instance_type: "photo", instance_id: photoId, payload };
    const onPublishError = (error: unknown) => this.log.error({ err: error }, "memento tok");
    try {
      await memento.runWithTenant(this.tenant, () =>
        memento.pushEvent(this.db, event, {
          publisher: this.bus,
          renderer: this.renderer,
          onPublishError,
        }),
      );
    } catch (error) {
      this.log.error({ err: error, type, photoId }, "događaj nije upisan u memento");
    }
  }

  /** Ključ samo za čitanje, za zahteve pregledača; kao i vola ključ, živi do sledećeg starta. */
  async issueReadKey(): Promise<string> {
    const { apiKeys } = memento.schema;
    await this.db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(apiKeys.tenantId, this.tenant.tenantId),
          eq(apiKeys.name, KEY_NAME),
          isNull(apiKeys.revokedAt),
        ),
      );
    const { key } = await memento.createApiKey(this.db, {
      tenant: this.tenant.tenantSlug,
      name: KEY_NAME,
      scopes: ["read"],
    });
    return key;
  }
}
