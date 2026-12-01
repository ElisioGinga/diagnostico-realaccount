import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  LogOut,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  getWorkspaceAccessToken,
  googleSignIn,
  logoutTeam,
  subscribeAuth,
} from '../lib/firebase.ts';
import {
  getSheetSettingsFromFirestore,
  markLeadsWorkspaceSyncedInFirestore,
  saveSheetSettingsToFirestore,
  subscribeLeadsInFirestore,
  updateLeadStatusInFirestore,
  type LeadDocument,
  type SheetSettingsDoc,
} from '../lib/leadsFirestore.ts';
import {
  createLeadsSpreadsheet,
  inspectSpreadsheet,
  parseSpreadsheetId,
  sendLeadEmailViaGmail,
  syncLeadsToGoogleSheet,
} from '../lib/workspaceClient.ts';
import { LEAD_STATUSES, type LeadStatus } from '../data/questionnaire.ts';

type LeadRow = LeadDocument;
type SheetConfig = SheetSettingsDoc;

const AUTHORIZED_TEAM_EMAILS = new Set([
  'elisioginga@gmail.com',
  'chinesarara38@gmail.com',
  'contacto@realaccount.ao',
]);

interface PendingConfirm {
  title: string;
  description: string;
  itemsSummary: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

interface TeamConsoleProps {
  onBackToForm: () => void;
}

function formatAngolaPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  return digits.length === 9 ? `244${digits}` : digits;
}

function formatDatePt(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-PT', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const TeamConsole: React.FC<TeamConsoleProps> = ({ onBackToForm }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [workspaceReady, setWorkspaceReady] = useState(false);

  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [sheetConfig, setSheetConfig] = useState<SheetConfig | null>(null);
  const [linkInput, setLinkInput] = useState('');
  const [showLinkInput, setShowLinkInput] = useState(false);

  const [loadingLeads, setLoadingLeads] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('Todos');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [busyWorkspace, setBusyWorkspace] = useState(false);
  const [actionFeedback, setActionFeedback] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const cfg = await getSheetSettingsFromFirestore();
      setSheetConfig(cfg);
    } catch {
      // Silencioso caso ainda não exista configuração
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeAuth((currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      setWorkspaceReady(Boolean(getWorkspaceAccessToken()));
      if (!currentUser) {
        setLeads([]);
        setSheetConfig(null);
        setSelectedId(null);
        setFetchError('');
        setLoadingLeads(false);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    const email = (user.email || '').trim().toLowerCase();
    if (!user.emailVerified || !AUTHORIZED_TEAM_EMAILS.has(email)) {
      setLoadingLeads(false);
      setLeads([]);
      setFetchError('Acesso reservado à equipa autorizada da Real Account.');
      return;
    }

    setLoadingLeads(true);
    setFetchError('');
    void loadSettings();

    const unsubscribe = subscribeLeadsInFirestore(
      (items) => {
        setLeads(items);
        if (items.length) {
          setSelectedId((prev) => prev ?? items[0].id);
        }
        setLoadingLeads(false);
      },
      (err) => {
        setLoadingLeads(false);
        setFetchError(
          err.message.includes('permission')
            ? 'Sem permissão para consultar os pedidos. Verifique se iniciou sessão com a conta autorizada.'
            : 'Não foi possível carregar os pedidos.'
        );
      }
    );

    return () => unsubscribe();
  }, [authReady, user, loadSettings]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      const res = await googleSignIn();
      setWorkspaceReady(Boolean(res.accessToken));
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Não foi possível concluir o início de sessão.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logoutTeam();
    setWorkspaceReady(false);
    setAuthError('');
    setFetchError('');
    setActionFeedback('');
  };

  const ensureWorkspaceToken = async (): Promise<string | null> => {
    const existing = getWorkspaceAccessToken();
    if (existing) return existing;
    try {
      const res = await googleSignIn();
      setWorkspaceReady(Boolean(res.accessToken));
      return res.accessToken;
    } catch (err) {
      setActionFeedback(
        err instanceof Error ? err.message : 'Não foi possível ligar a conta Google.'
      );
      return null;
    }
  };

  const saveSheetConfigOnServer = async (cfg: SheetConfig) => {
    if (!user) return;
    const saved = await saveSheetSettingsToFirestore(cfg);
    setSheetConfig(saved);
  };

  const markSyncedOnServer = async (
    ids: string[],
    opts: { sheetsSynced?: boolean; emailSent?: boolean }
  ) => {
    if (!user || !ids.length) return;
    await markLeadsWorkspaceSyncedInFirestore(ids, opts);
  };

  const requestCreateSpreadsheet = () => {
    setPendingConfirm({
      title: 'Criar nova folha no Google Sheets?',
      description:
        'Será criada na sua conta Google uma nova folha chamada "Real Account — Leads" com os cabeçalhos das 10 questões e o separador "Leads".',
      itemsSummary: `Conta associada: ${user?.email || 'Google'}`,
      confirmLabel: 'Criar folha agora',
      onConfirm: async () => {
        const accessToken = await ensureWorkspaceToken();
        if (!accessToken) return;
        const meta = await createLeadsSpreadsheet(accessToken);
        await saveSheetConfigOnServer({
          spreadsheetId: meta.spreadsheetId,
          spreadsheetUrl: meta.spreadsheetUrl,
          sheetTitle: meta.sheetTitle,
        });
        setActionFeedback(`Folha "${meta.title}" criada e ligada com sucesso.`);
      },
    });
  };

  const handleLinkExistingSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedId = parseSpreadsheetId(linkInput);
    if (!parsedId) {
      setActionFeedback('Cole um link válido do Google Sheets ou o identificador da folha.');
      return;
    }
    setBusyWorkspace(true);
    setActionFeedback('');
    try {
      const accessToken = await ensureWorkspaceToken();
      if (!accessToken) return;
      const meta = await inspectSpreadsheet(accessToken, parsedId);
      await saveSheetConfigOnServer({
        spreadsheetId: meta.spreadsheetId,
        spreadsheetUrl: meta.spreadsheetUrl,
        sheetTitle: meta.sheetTitle,
      });
      setShowLinkInput(false);
      setLinkInput('');
      setActionFeedback(`Folha "${meta.title}" (separador "${meta.sheetTitle}") ligada.`);
    } catch (err) {
      setActionFeedback(
        err instanceof Error ? err.message : 'Não foi possível ligar a folha indicada.'
      );
    } finally {
      setBusyWorkspace(false);
    }
  };

  const requestSyncLeads = (targetLeads: LeadRow[], alsoSendEmail: boolean) => {
    if (!sheetConfig) {
      setActionFeedback('Ligue ou crie primeiro uma folha Google Sheets acima.');
      return;
    }
    if (!targetLeads.length) {
      setActionFeedback('Não existem pedidos pendentes para sincronizar.');
      return;
    }

    const previewNames = targetLeads
      .slice(0, 5)
      .map((l) => `${l.empresa} (${l.referenceId})`)
      .join(', ');
    const moreCount = targetLeads.length > 5 ? ` e mais ${targetLeads.length - 5}` : '';

    setPendingConfirm({
      title: `Sincronizar ${targetLeads.length} pedido(s) com o Google Sheets${
        alsoSendEmail ? ' e Gmail' : ''
      }?`,
      description: alsoSendEmail
        ? `Os pedidos seleccionados serão acrescentados à folha "${sheetConfig.sheetTitle}" e será enviado um resumo por Gmail para contacto@realaccount.ao (sem salários, facturação nem bancos).`
        : `Os pedidos seleccionados serão acrescentados à folha "${sheetConfig.sheetTitle}" no Google Sheets sem duplicar referências existentes.`,
      itemsSummary: `Pedidos (${targetLeads.length}): ${previewNames}${moreCount}`,
      confirmLabel: 'Confirmar e sincronizar',
      onConfirm: async () => {
        const accessToken = await ensureWorkspaceToken();
        if (!accessToken) return;

        const sheetResult = await syncLeadsToGoogleSheet(
          accessToken,
          sheetConfig.spreadsheetId,
          sheetConfig.sheetTitle,
          targetLeads
        );
        await markSyncedOnServer(sheetResult.syncedLeadIds, { sheetsSynced: true });

        let emailsOk = 0;
        if (alsoSendEmail) {
          const emailTarget = targetLeads.filter((l) => !l.emailSent);
          const sentIds: string[] = [];
          for (const lead of emailTarget) {
            await sendLeadEmailViaGmail(accessToken, lead);
            sentIds.push(lead.id);
            emailsOk++;
          }
          if (sentIds.length) {
            await markSyncedOnServer(sentIds, { emailSent: true });
          }
        }

        setActionFeedback(
          alsoSendEmail
            ? `Sincronização concluída: ${sheetResult.appendedCount} linha(s) adicionada(s) no Google Sheets e ${emailsOk} aviso(s) enviado(s) por Gmail.`
            : `Google Sheets actualizado: ${sheetResult.appendedCount} nova(s) linha(s) adicionada(s).`
        );
      },
    });
  };

  const requestSendSingleEmail = (lead: LeadRow) => {
    setPendingConfirm({
      title: `Enviar aviso por Gmail para contacto@realaccount.ao?`,
      description: `Será enviado a partir da sua conta Google (${user?.email}) um email de resumo do pedido de ${lead.empresa}, omitindo salários, facturação e bancos.`,
      itemsSummary: `Pedido: ${lead.empresa} (${lead.referenceId})`,
      confirmLabel: 'Enviar email agora',
      onConfirm: async () => {
        const accessToken = await ensureWorkspaceToken();
        if (!accessToken) return;
        await sendLeadEmailViaGmail(accessToken, lead);
        await markSyncedOnServer([lead.id], { emailSent: true });
        setActionFeedback(`Aviso por email enviado para contacto@realaccount.ao.`);
      },
    });
  };

  const handleConfirmExecute = async () => {
    if (!pendingConfirm) return;
    setBusyWorkspace(true);
    setActionFeedback('');
    try {
      await pendingConfirm.onConfirm();
      setPendingConfirm(null);
    } catch (err) {
      setActionFeedback(
        err instanceof Error ? err.message : 'Ocorreu um erro ao executar a acção.'
      );
      setPendingConfirm(null);
    } finally {
      setBusyWorkspace(false);
    }
  };

  const handleStatusChange = async (leadId: string, newStatus: LeadStatus) => {
    if (!user) return;
    setUpdatingStatusId(leadId);
    setActionFeedback('');
    try {
      await updateLeadStatusInFirestore(leadId, newStatus);
      setActionFeedback(`Estado actualizado para "${newStatus}".`);
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Erro ao actualizar estado.');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const filteredLeads = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return leads.filter((lead) => {
      if (statusFilter !== 'Todos' && lead.status !== statusFilter) return false;
      if (!q) return true;
      return (
        lead.empresa.toLowerCase().includes(q) ||
        lead.nome.toLowerCase().includes(q) ||
        lead.referenceId.toLowerCase().includes(q) ||
        lead.provincia.toLowerCase().includes(q)
      );
    });
  }, [leads, statusFilter, searchTerm]);

  const selectedLead = useMemo(
    () => filteredLeads.find((l) => l.id === selectedId) || filteredLeads[0] || null,
    [filteredLeads, selectedId]
  );

  const pendingSyncLeads = useMemo(
    () => leads.filter((l) => !l.sheetsSynced || !l.emailSent),
    [leads]
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { Todos: leads.length };
    for (const s of LEAD_STATUSES) counts[s] = 0;
    for (const l of leads) counts[l.status] = (counts[l.status] || 0) + 1;
    return counts;
  }, [leads]);

  return (
    <div className="min-h-screen bg-[#f3f6fb] text-[#0b1f3a]">
      {/* Barra superior com 3 zonas */}
      <header className="border-b border-[#d9e2ee] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <div className="flex items-center whitespace-nowrap">
            <span className="text-lg font-extrabold tracking-tight text-[#0b1f3a]">
              Real <span className="text-[#0b7a5c]">Account</span>
            </span>
          </div>

          <nav className="hidden items-center gap-6 text-sm font-semibold text-[#516278] md:flex">
            <button
              type="button"
              onClick={onBackToForm}
              className="whitespace-nowrap transition hover:text-[#0b1f3a]"
            >
              Formulário público
            </button>
            {user && (
              <button
                type="button"
                onClick={() => void loadSettings()}
                className="whitespace-nowrap transition hover:text-[#0b1f3a]"
              >
                Sincronização automática activa
              </button>
            )}
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBackToForm}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#d9e2ee] bg-white px-3.5 py-2 text-xs font-bold text-[#0b1f3a] transition hover:bg-[#f8fafd] md:hidden"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Formulário</span>
            </button>

            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0b1f3a] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#122e52]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Terminar sessão</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        {!authReady ? (
          <div className="mx-auto max-w-md rounded-2xl border border-[#d9e2ee] bg-white p-8 text-center">
            <p className="text-sm font-semibold text-[#516278]">A verificar sessão…</p>
          </div>
        ) : !user ? (
          <div className="mx-auto mt-6 max-w-md rounded-2xl border border-[#d9e2ee] bg-white p-8 text-center shadow-[0_20px_50px_-30px_rgba(11,31,58,0.18)]">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl border border-[#bfe7d9] bg-[#e8f7f2] text-[#0b7a5c]">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-[#0b1f3a]">
              Área da Equipa Real Account
            </h1>
            <p className="mt-2 text-sm text-[#516278]">
              Entre com a sua conta Google autorizada para consultar os pedidos recebidos,
              actualizar estados e sincronizar com o Google Sheets e Gmail.
            </p>
            {authError && (
              <div className="mt-4 rounded-xl border border-[#f4c6c2] bg-[#fdf0ef] px-3.5 py-2.5 text-xs font-semibold text-[#b82d24]">
                {authError}
              </div>
            )}
            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="mt-6 inline-flex min-h-[46px] w-full items-center justify-center gap-3 rounded-xl border border-[#dadce0] bg-white px-5 py-2.5 text-sm font-semibold text-[#3c4043] shadow-sm transition hover:bg-[#f8f9fa] disabled:opacity-65"
            >
              <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{signingIn ? 'A iniciar sessão…' : 'Entrar com Google'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight text-[#0b1f3a]">
                  Pedidos de diagnóstico
                </h1>
                <p className="mt-0.5 text-sm text-[#516278]">
                  Sessão iniciada como{' '}
                  <span className="font-semibold text-[#0b1f3a]">{user.email}</span>
                </p>
              </div>

              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#516278]" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Procurar empresa, nome ou ref…"
                  className="min-h-[42px] w-full rounded-xl border border-[#d9e2ee] bg-white pl-10 pr-3.5 text-sm text-[#0b1f3a] focus:border-[#0f9d76] focus:outline-none focus:ring-2 focus:ring-[#0f9d76]/20"
                />
              </div>
            </div>

            {/* Painel de ligação Google Sheets e Gmail */}
            <div className="rounded-2xl border border-[#d9e2ee] bg-white p-4 sm:p-5">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#bfe7d9] bg-[#e8f7f2] text-[#0b7a5c]">
                    <FileSpreadsheet className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-[#0b1f3a]">
                      Ligação directa Google Sheets e Gmail
                    </h2>
                    <p className="mt-0.5 text-xs text-[#516278]">
                      {sheetConfig ? (
                        <>
                          Folha ligada:{' '}
                          <a
                            href={sheetConfig.spreadsheetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-bold text-[#0b7a5c] underline-offset-2 hover:underline"
                          >
                            <span>Separador «{sheetConfig.sheetTitle}»</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          {' · '}
                          {pendingSyncLeads.length > 0
                            ? `${pendingSyncLeads.length} pedido(s) pendente(s)`
                            : 'Tudo sincronizado'}
                        </>
                      ) : (
                        'Crie uma folha automática na sua conta Google ou ligue uma folha existente para sincronizar os pedidos.'
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!workspaceReady && (
                    <button
                      type="button"
                      onClick={() => ensureWorkspaceToken()}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#d9e2ee] bg-white px-3.5 py-2 text-xs font-bold text-[#0b1f3a] transition hover:bg-[#f8fafd]"
                    >
                      <span>Activar permissão Google Sheets / Gmail</span>
                    </button>
                  )}

                  {!sheetConfig ? (
                    <>
                      <button
                        type="button"
                        disabled={busyWorkspace}
                        onClick={requestCreateSpreadsheet}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0b7a5c] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#08644b] disabled:opacity-60"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Criar folha Google Sheets</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowLinkInput((v) => !v)}
                        className="inline-flex min-h-[40px] items-center rounded-xl border border-[#d9e2ee] bg-[#f8fafd] px-3.5 py-2 text-xs font-bold text-[#0b1f3a] transition hover:bg-[#edf2f8]"
                      >
                        Ligar folha existente
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busyWorkspace || pendingSyncLeads.length === 0}
                        onClick={() => requestSyncLeads(pendingSyncLeads, true)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0b7a5c] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#08644b] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${busyWorkspace ? 'animate-spin' : ''}`} />
                        <span>
                          Sincronizar pendentes ({pendingSyncLeads.length})
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowLinkInput((v) => !v)}
                        className="inline-flex min-h-[40px] items-center rounded-xl border border-[#d9e2ee] bg-white px-3.5 py-2 text-xs font-bold text-[#516278] transition hover:bg-[#f8fafd]"
                      >
                        Alterar folha
                      </button>
                    </>
                  )}
                </div>
              </div>

              {showLinkInput && (
                <form
                  onSubmit={handleLinkExistingSheet}
                  className="mt-3 flex flex-col gap-2 border-t border-[#eef2f7] pt-3 sm:flex-row"
                >
                  <input
                    type="text"
                    value={linkInput}
                    onChange={(e) => setLinkInput(e.target.value)}
                    placeholder="Cole o link da Google Sheet (https://docs.google.com/spreadsheets/d/...)"
                    className="min-h-[42px] flex-1 rounded-xl border border-[#d9e2ee] bg-white px-3.5 text-sm text-[#0b1f3a] focus:border-[#0f9d76] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busyWorkspace}
                    className="min-h-[42px] rounded-xl bg-[#0b1f3a] px-4 text-xs font-bold text-white transition hover:bg-[#122e52] disabled:opacity-60"
                  >
                    Guardar folha
                  </button>
                </form>
              )}
            </div>

            {/* Filtro por estado */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#d9e2ee] bg-white p-1.5">
              {['Todos', ...LEAD_STATUSES].map((status) => {
                const active = statusFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold tabular-nums transition ${
                      active
                        ? 'bg-[#0b1f3a] text-white'
                        : 'text-[#516278] hover:bg-[#f3f6fb] hover:text-[#0b1f3a]'
                    }`}
                  >
                    {status} · {statusCounts[status] ?? 0}
                  </button>
                );
              })}
            </div>

            {fetchError && (
              <div
                role="alert"
                className="rounded-xl border border-[#f4c6c2] bg-[#fdf0ef] px-4 py-3 text-sm font-semibold text-[#b82d24]"
              >
                {fetchError}
              </div>
            )}

            {actionFeedback && (
              <div className="rounded-xl border border-[#bfe7d9] bg-[#e8f7f2] px-4 py-2.5 text-sm font-semibold text-[#0b1f3a]">
                {actionFeedback}
              </div>
            )}

            {loadingLeads ? (
              <div className="rounded-2xl border border-[#d9e2ee] bg-white p-10 text-center text-sm font-semibold text-[#516278]">
                A carregar pedidos…
              </div>
            ) : filteredLeads.length === 0 ? (
              <div className="rounded-2xl border border-[#d9e2ee] bg-white p-10 text-center">
                <p className="text-base font-bold text-[#0b1f3a]">Nenhum pedido encontrado</p>
                <p className="mt-1 text-sm text-[#516278]">
                  Os novos preenchimentos do formulário aparecem aqui automaticamente.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
                {/* Lista de leads */}
                <div className="divide-y divide-[#eef2f7] overflow-hidden rounded-2xl border border-[#d9e2ee] bg-white">
                  {filteredLeads.map((lead) => {
                    const isSelected = selectedLead?.id === lead.id;
                    return (
                      <button
                        key={lead.id}
                        type="button"
                        onClick={() => setSelectedId(lead.id)}
                        className={`block w-full px-4 py-3.5 text-left transition ${
                          isSelected ? 'bg-[#e8f7f2]' : 'bg-white hover:bg-[#f8fafd]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-[#0b1f3a]">{lead.empresa}</span>
                          <span className="shrink-0 text-xs font-bold text-[#0b7a5c]">
                            {lead.status}
                          </span>
                        </div>
                        <div className="mt-0.5 text-sm text-[#516278]">
                          {lead.nome} · {lead.provincia}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[#516278]">
                          <span className="font-mono-code">{lead.referenceId}</span>
                          <span className="tabular-nums">{formatDatePt(lead.createdAt)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Detalhe do lead seleccionado */}
                {selectedLead && (
                  <div className="rounded-2xl border border-[#d9e2ee] bg-white p-5 sm:p-6">
                    <div className="flex flex-col gap-4 border-b border-[#eef2f7] pb-5 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <span className="font-mono-code text-xs font-semibold text-[#0b7a5c]">
                          {selectedLead.referenceId}
                        </span>
                        <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[#0b1f3a]">
                          {selectedLead.empresa}
                        </h2>
                        <p className="mt-0.5 text-sm text-[#516278]">
                          {selectedLead.nome} ({selectedLead.cargo}) ·{' '}
                          {formatDatePt(selectedLead.createdAt)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor="lead-status-select" className="sr-only">
                          Estado do pedido
                        </label>
                        <select
                          id="lead-status-select"
                          value={selectedLead.status}
                          disabled={updatingStatusId === selectedLead.id}
                          onChange={(e) =>
                            handleStatusChange(selectedLead.id, e.target.value as LeadStatus)
                          }
                          className="ra-select min-h-[42px] rounded-xl border border-[#d9e2ee] bg-white px-3.5 py-2 text-sm font-bold text-[#0b1f3a] focus:border-[#0f9d76] focus:outline-none"
                        >
                          {LEAD_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Acções de contacto e sincronização */}
                    <div className="mt-4 flex flex-wrap items-center gap-2.5 border-b border-[#eef2f7] pb-5">
                      <a
                        href={`https://wa.me/${formatAngolaPhone(selectedLead.telefone)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#126e42] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0e5835]"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>Responder no WhatsApp</span>
                      </a>

                      <a
                        href={`mailto:${selectedLead.email}?subject=${encodeURIComponent(
                          `Real Account — Pedido ${selectedLead.referenceId}`
                        )}`}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#d9e2ee] bg-white px-4 py-2 text-xs font-bold text-[#0b1f3a] transition hover:bg-[#f8fafd]"
                      >
                        <Mail className="h-4 w-4 text-[#0b7a5c]" />
                        <span>Responder ao cliente</span>
                      </a>

                      <button
                        type="button"
                        disabled={busyWorkspace}
                        onClick={() => requestSyncLeads([selectedLead], false)}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#d9e2ee] bg-[#f8fafd] px-4 py-2 text-xs font-bold text-[#0b1f3a] transition hover:bg-[#edf2f8] disabled:opacity-60"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-[#0b7a5c]" />
                        <span>Enviar para Google Sheets</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyWorkspace}
                        onClick={() => requestSendSingleEmail(selectedLead)}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#d9e2ee] bg-[#f8fafd] px-4 py-2 text-xs font-bold text-[#0b1f3a] transition hover:bg-[#edf2f8] disabled:opacity-60"
                      >
                        <Send className="h-3.5 w-3.5 text-[#0b7a5c]" />
                        <span>Avisar contacto@realaccount.ao</span>
                      </button>
                    </div>

                    {/* Estado de entrega das integrações */}
                    <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="flex items-start gap-2.5 rounded-xl border border-[#d9e2ee] bg-[#f8fafd] p-3 text-xs">
                        {selectedLead.sheetsSynced ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0b7a5c]" />
                        ) : (
                          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#516278]" />
                        )}
                        <div>
                          <div className="font-bold text-[#0b1f3a]">
                            Google Sheets:{' '}
                            {selectedLead.sheetsSynced ? 'Sincronizado' : 'Pendente'}
                          </div>
                          {!selectedLead.sheetsSynced && (
                            <div className="mt-0.5 text-[#516278]">
                              Use «Sincronizar pendentes» ou «Enviar para Google Sheets».
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-start gap-2.5 rounded-xl border border-[#d9e2ee] bg-[#f8fafd] p-3 text-xs">
                        {selectedLead.emailSent ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0b7a5c]" />
                        ) : (
                          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#516278]" />
                        )}
                        <div>
                          <div className="font-bold text-[#0b1f3a]">
                            Aviso por email: {selectedLead.emailSent ? 'Enviado' : 'Pendente'}
                          </div>
                          {!selectedLead.emailSent && (
                            <div className="mt-0.5 text-[#516278]">
                              Use «Avisar contacto@realaccount.ao» para enviar por Gmail.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Respostas completas do questionário */}
                    <dl className="mt-5 divide-y divide-[#eef2f7] rounded-xl border border-[#d9e2ee]">
                      {[
                        ['Telefone / WhatsApp', selectedLead.telefone],
                        ['Email', selectedLead.email],
                        ['NIF', selectedLead.nif || '—'],
                        ['1. Localização', `${selectedLead.provincia} — ${selectedLead.endereco}`],
                        ['2. Objecto social', selectedLead.objecto],
                        ['3. Antiguidade', selectedLead.antiguidade],
                        ['4. N.º de trabalhadores', selectedLead.trabalhadores],
                        ['5. Categorias / tarefas', selectedLead.categorias || '—'],
                        ['Detalhe de categorias', selectedLead.categoriasDetalhe || '—'],
                        [
                          '6. Salário mínimo / máximo (Kz)',
                          `${selectedLead.salarioMin || '—'} / ${selectedLead.salarioMax || '—'}`,
                        ],
                        ['7. Facturação mensal média', selectedLead.facturacao],
                        ['8. Contas bancárias', selectedLead.numContas],
                        ['Bancos', selectedLead.bancos || '—'],
                        [
                          '9. Software de facturação',
                          selectedLead.software
                            ? `${selectedLead.temSoftware} (${selectedLead.software})`
                            : selectedLead.temSoftware,
                        ],
                        ['10. Contabilidade anterior', selectedLead.contabilidade],
                        ['Consentimento (Lei n.º 22/11)', selectedLead.consentimento],
                      ].map(([label, val]) => (
                        <div
                          key={label}
                          className="grid grid-cols-1 gap-1 px-4 py-2.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4"
                        >
                          <dt className="text-xs font-semibold text-[#516278]">{label}</dt>
                          <dd className="whitespace-pre-wrap break-words text-sm font-semibold tabular-nums text-[#0b1f3a]">
                            {val}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Diálogo de confirmação explícita para alterações no Google Sheets / envio Gmail */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b1f3a]/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#d9e2ee] bg-white p-6 shadow-xl">
            <h2
              id="confirm-dialog-title"
              className="text-lg font-extrabold tracking-tight text-[#0b1f3a]"
            >
              {pendingConfirm.title}
            </h2>
            <p className="mt-2 text-sm text-[#516278]">{pendingConfirm.description}</p>
            <div className="mt-3 rounded-xl border border-[#d9e2ee] bg-[#f8fafd] px-3.5 py-2.5 text-xs font-semibold text-[#0b1f3a]">
              {pendingConfirm.itemsSummary}
            </div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={busyWorkspace}
                onClick={() => setPendingConfirm(null)}
                className="min-h-[44px] rounded-xl bg-[#edf2f8] px-4 py-2.5 text-xs font-bold text-[#0b1f3a] transition hover:bg-[#e1e8f2]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyWorkspace}
                onClick={handleConfirmExecute}
                className="min-h-[44px] rounded-xl bg-[#0b7a5c] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#08644b] disabled:opacity-60"
              >
                {busyWorkspace ? 'A executar…' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
