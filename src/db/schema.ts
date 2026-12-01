import { boolean, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const LEAD_STATUSES = [
  'Novo',
  'Contactado',
  'Reunião marcada',
  'Proposta enviada',
  'Cliente',
  'Perdido',
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const leads = pgTable('leads', {
  id: serial('id').primaryKey(),
  referenceId: text('reference_id').notNull().unique(),
  status: text('status').notNull().default('Novo'),
  nome: text('nome').notNull(),
  cargo: text('cargo').notNull(),
  empresa: text('empresa').notNull(),
  nif: text('nif').notNull().default(''),
  telefone: text('telefone').notNull(),
  email: text('email').notNull(),
  provincia: text('provincia').notNull(),
  endereco: text('endereco').notNull(),
  objecto: text('objecto').notNull(),
  antiguidade: text('antiguidade').notNull(),
  trabalhadores: text('trabalhadores').notNull(),
  categorias: text('categorias').notNull().default(''),
  categoriasDetalhe: text('categorias_detalhe').notNull().default(''),
  salarioMin: text('salario_min').notNull().default(''),
  salarioMax: text('salario_max').notNull().default(''),
  facturacao: text('facturacao').notNull(),
  numContas: text('num_contas').notNull(),
  bancos: text('bancos').notNull().default(''),
  temSoftware: text('tem_software').notNull(),
  software: text('software').notNull().default(''),
  contabilidade: text('contabilidade').notNull(),
  consentimento: text('consentimento').notNull().default('Sim'),
  sheetsSynced: boolean('sheets_synced').notNull().default(false),
  sheetsError: text('sheets_error').notNull().default(''),
  emailSent: boolean('email_sent').notNull().default(false),
  emailError: text('email_error').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type UserRecord = typeof users.$inferSelect;
export type LeadRecord = typeof leads.$inferSelect;
export type NewLeadRecord = typeof leads.$inferInsert;
export type AppSettingRecord = typeof appSettings.$inferSelect;
