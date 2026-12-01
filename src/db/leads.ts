import { desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import { leads } from './schema.ts';
import type { LeadRecord, LeadStatus, NewLeadRecord } from './schema.ts';

export async function createOrGetLead(data: NewLeadRecord): Promise<{ lead: LeadRecord; created: boolean }> {
  try {
    const inserted = await db
      .insert(leads)
      .values(data)
      .onConflictDoNothing({ target: leads.referenceId })
      .returning();

    if (inserted.length > 0) {
      return { lead: inserted[0], created: true };
    }

    const existing = await db
      .select()
      .from(leads)
      .where(eq(leads.referenceId, data.referenceId))
      .limit(1);

    if (existing.length === 0) {
      throw new Error('Registo não encontrado após tentativa de inserção.');
    }

    return { lead: existing[0], created: false };
  } catch (error) {
    console.error('Database createOrGetLead failed:', error);
    throw new Error('Não foi possível guardar os dados na base de dados.', { cause: error });
  }
}

export async function listLeads(): Promise<LeadRecord[]> {
  try {
    return await db.select().from(leads).orderBy(desc(leads.createdAt));
  } catch (error) {
    console.error('Database listLeads failed:', error);
    throw new Error('Não foi possível carregar a lista de pedidos.', { cause: error });
  }
}

export async function getLeadById(id: number): Promise<LeadRecord | null> {
  try {
    const rows = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getLeadById failed:', error);
    throw new Error('Não foi possível consultar o pedido.', { cause: error });
  }
}

export async function updateLeadStatus(id: number, status: LeadStatus): Promise<LeadRecord | null> {
  try {
    const updated = await db
      .update(leads)
      .set({ status, updatedAt: new Date() })
      .where(eq(leads.id, id))
      .returning();
    return updated[0] ?? null;
  } catch (error) {
    console.error('Database updateLeadStatus failed:', error);
    throw new Error('Não foi possível actualizar o estado do pedido.', { cause: error });
  }
}

export async function updateLeadIntegrationFlags(
  id: number,
  flags: {
    sheetsSynced?: boolean;
    sheetsError?: string;
    emailSent?: boolean;
    emailError?: string;
  }
): Promise<LeadRecord | null> {
  try {
    const updated = await db
      .update(leads)
      .set({
        ...flags,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, id))
      .returning();
    return updated[0] ?? null;
  } catch (error) {
    console.error('Database updateLeadIntegrationFlags failed:', error);
    throw new Error('Não foi possível actualizar o estado das integrações.', { cause: error });
  }
}

export async function markLeadsWorkspaceSynced(
  ids: number[],
  opts: { sheetsSynced?: boolean; emailSent?: boolean }
): Promise<LeadRecord[]> {
  if (!ids.length) return [];
  try {
    const patch: Partial<NewLeadRecord> = { updatedAt: new Date() };
    if (opts.sheetsSynced) {
      patch.sheetsSynced = true;
      patch.sheetsError = '';
    }
    if (opts.emailSent) {
      patch.emailSent = true;
      patch.emailError = '';
    }
    return await db.update(leads).set(patch).where(inArray(leads.id, ids)).returning();
  } catch (error) {
    console.error('Database markLeadsWorkspaceSynced failed:', error);
    throw new Error('Não foi possível actualizar os registos sincronizados.', { cause: error });
  }
}
