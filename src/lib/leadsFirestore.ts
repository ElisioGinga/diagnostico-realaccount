import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import type { LeadStatus } from '../data/questionnaire.ts';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface LeadDocument {
  id: string;
  referenceId: string;
  status: LeadStatus;
  nome: string;
  cargo: string;
  empresa: string;
  nif: string;
  telefone: string;
  email: string;
  provincia: string;
  endereco: string;
  objecto: string;
  antiguidade: string;
  trabalhadores: string;
  categorias: string;
  categoriasDetalhe: string;
  salarioMin: string;
  salarioMax: string;
  facturacao: string;
  numContas: string;
  bancos: string;
  temSoftware: string;
  software: string;
  contabilidade: string;
  consentimento: string;
  sheetsSynced: boolean;
  sheetsError: string;
  emailSent: boolean;
  emailError: string;
  createdAt: string;
}

export interface SheetSettingsDoc {
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetTitle: string;
}

export interface LeadSubmissionPayload {
  id: string;
  nome: string;
  cargo: string;
  empresa: string;
  nif: string;
  telefone: string;
  email: string;
  provincia: string;
  endereco: string;
  objecto: string;
  antiguidade: string;
  trabalhadores: string;
  categorias: string;
  categorias_detalhe: string;
  salario_min: string;
  salario_max: string;
  facturacao: string;
  num_contas: string;
  bancos: string;
  tem_software: string;
  software: string;
  contabilidade: string;
  consentimento: string;
}

function cleanStr(value: unknown, maxLen: number): string {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLen);
}

function formatTimestamp(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export async function createLeadInFirestore(payload: LeadSubmissionPayload): Promise<string> {
  const referenceId = cleanStr(payload.id, 40);
  const path = `leads/${referenceId}`;
  const docData = {
    referenceId,
    status: 'Novo' as const,
    nome: cleanStr(payload.nome, 150),
    cargo: cleanStr(payload.cargo, 150),
    empresa: cleanStr(payload.empresa, 150),
    nif: cleanStr(payload.nif, 80),
    telefone: cleanStr(payload.telefone, 40),
    email: cleanStr(payload.email, 150),
    provincia: cleanStr(payload.provincia, 80),
    endereco: cleanStr(payload.endereco, 250),
    objecto: cleanStr(payload.objecto, 1000),
    antiguidade: cleanStr(payload.antiguidade, 100),
    trabalhadores: cleanStr(payload.trabalhadores, 100),
    categorias: cleanStr(payload.categorias, 500),
    categoriasDetalhe: cleanStr(payload.categorias_detalhe, 1000),
    salarioMin: cleanStr(payload.salario_min, 40),
    salarioMax: cleanStr(payload.salario_max, 40),
    facturacao: cleanStr(payload.facturacao, 150),
    numContas: cleanStr(payload.num_contas, 60),
    bancos: cleanStr(payload.bancos, 500),
    temSoftware: cleanStr(payload.tem_software, 20),
    software: cleanStr(payload.software, 150),
    contabilidade: cleanStr(payload.contabilidade, 150),
    consentimento: cleanStr(payload.consentimento, 20),
    sheetsSynced: false,
    sheetsError: '',
    emailSent: false,
    emailError: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'leads', referenceId), docData);
    return referenceId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeLeadsInFirestore(
  onData: (items: LeadDocument[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'leads';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: LeadDocument[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          referenceId: String(d.referenceId || docSnap.id),
          status: (d.status || 'Novo') as LeadStatus,
          nome: String(d.nome || ''),
          cargo: String(d.cargo || ''),
          empresa: String(d.empresa || ''),
          nif: String(d.nif || ''),
          telefone: String(d.telefone || ''),
          email: String(d.email || ''),
          provincia: String(d.provincia || ''),
          endereco: String(d.endereco || ''),
          objecto: String(d.objecto || ''),
          antiguidade: String(d.antiguidade || ''),
          trabalhadores: String(d.trabalhadores || ''),
          categorias: String(d.categorias || ''),
          categoriasDetalhe: String(d.categoriasDetalhe || ''),
          salarioMin: String(d.salarioMin || ''),
          salarioMax: String(d.salarioMax || ''),
          facturacao: String(d.facturacao || ''),
          numContas: String(d.numContas || ''),
          bancos: String(d.bancos || ''),
          temSoftware: String(d.temSoftware || ''),
          software: String(d.software || ''),
          contabilidade: String(d.contabilidade || ''),
          consentimento: String(d.consentimento || 'Sim'),
          sheetsSynced: Boolean(d.sheetsSynced),
          sheetsError: String(d.sheetsError || ''),
          emailSent: Boolean(d.emailSent),
          emailError: String(d.emailError || ''),
          createdAt: formatTimestamp(d.createdAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateLeadStatusInFirestore(
  leadId: string,
  status: LeadStatus
): Promise<void> {
  const path = `leads/${leadId}`;
  try {
    await updateDoc(doc(db, 'leads', leadId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markLeadsWorkspaceSyncedInFirestore(
  leadIds: string[],
  opts: { sheetsSynced?: boolean; emailSent?: boolean }
): Promise<void> {
  for (const leadId of leadIds) {
    const path = `leads/${leadId}`;
    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (opts.sheetsSynced) {
      patch.sheetsSynced = true;
      patch.sheetsError = '';
    }
    if (opts.emailSent) {
      patch.emailSent = true;
      patch.emailError = '';
    }
    try {
      await updateDoc(doc(db, 'leads', leadId), patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function getSheetSettingsFromFirestore(): Promise<SheetSettingsDoc | null> {
  const path = 'app_settings/sheets';
  try {
    const snap = await getDoc(doc(db, 'app_settings', 'sheets'));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data?.spreadsheetId || !data?.sheetTitle) return null;
    return {
      spreadsheetId: String(data.spreadsheetId),
      spreadsheetUrl: String(
        data.spreadsheetUrl ||
          `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`
      ),
      sheetTitle: String(data.sheetTitle),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSheetSettingsToFirestore(
  cfg: SheetSettingsDoc
): Promise<SheetSettingsDoc> {
  const path = 'app_settings/sheets';
  const payload = {
    spreadsheetId: cleanStr(cfg.spreadsheetId, 160),
    spreadsheetUrl: cleanStr(cfg.spreadsheetUrl, 400),
    sheetTitle: cleanStr(cfg.sheetTitle, 120),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'app_settings', 'sheets'), payload);
    return {
      spreadsheetId: payload.spreadsheetId,
      spreadsheetUrl: payload.spreadsheetUrl,
      sheetTitle: payload.sheetTitle,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
