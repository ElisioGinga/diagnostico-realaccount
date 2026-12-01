import { REAL_ACCOUNT_CONTACT } from '../data/questionnaire.ts';

export interface WorkspaceLeadInput {
  id: string;
  referenceId: string;
  status: string;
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
  createdAt: string;
}

export interface SheetMetadataResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  sheetTitle: string;
  availableSheets: string[];
}

const SHEET_HEADERS = [
  'Data',
  'Referência',
  'Estado',
  'Nome',
  'Cargo',
  'Empresa',
  'NIF',
  'Telefone/WhatsApp',
  'Email',
  'Província',
  'Endereço',
  'Objecto social',
  'Antiguidade',
  'N.º trabalhadores',
  'Categorias',
  'Detalhe das categorias',
  'Salário mínimo (Kz)',
  'Salário máximo (Kz)',
  'Facturação mensal',
  'N.º contas',
  'Bancos',
  'Usa software',
  'Software',
  'Contabilidade anterior',
  'Consentimento',
];

function safeCell(value: string): string {
  const str = String(value ?? '').trim();
  if (!str) return '';
  if (/^[=+\-@]/.test(str)) return `'${str}`;
  return str;
}

export function parseSpreadsheetId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

export async function inspectSpreadsheet(
  accessToken: string,
  spreadsheetId: string
): Promise<SheetMetadataResult> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || 'Não foi possível aceder à folha Google.');
  }
  const availableSheets: string[] = (data.sheets || [])
    .map((s: { properties?: { title?: string } }) => s.properties?.title)
    .filter(Boolean);
  if (!availableSheets.length) {
    throw new Error('A folha seleccionada não contém separadores.');
  }
  const preferred = availableSheets.find((t) => t.toLowerCase() === 'leads') || availableSheets[0];
  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title: data.properties?.title || 'Google Sheets',
    sheetTitle: preferred,
    availableSheets,
  };
}

export async function createLeadsSpreadsheet(
  accessToken: string
): Promise<SheetMetadataResult> {
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: 'Real Account — Leads',
      },
      sheets: [
        {
          properties: {
            title: 'Leads',
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });

  const created = await createRes.json();
  if (!createRes.ok || !created?.spreadsheetId) {
    throw new Error(created?.error?.message || 'Não foi possível criar a folha no Google Sheets.');
  }

  const spreadsheetId: string = created.spreadsheetId;
  const sheetId: number = created.sheets?.[0]?.properties?.sheetId ?? 0;

  // Escreve os cabeçalhos na linha 1
  const headerRange = encodeURIComponent('Leads!A1:Y1');
  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${headerRange}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [SHEET_HEADERS] }),
    }
  );
  if (!writeRes.ok) {
    const errData = await writeRes.json().catch(() => null);
    throw new Error(errData?.error?.message || 'Falha ao escrever cabeçalhos na folha.');
  }

  // Formata a linha de cabeçalho com as cores da Real Account (#0b1f3a)
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            repeatCell: {
              range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.043, green: 0.122, blue: 0.227 },
                  textFormat: {
                    foregroundColor: { red: 1, green: 1, blue: 1 },
                    bold: true,
                  },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          },
        ],
      }),
    }
  ).catch(() => null);

  return {
    spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title: created.properties?.title || 'Real Account — Leads',
    sheetTitle: 'Leads',
    availableSheets: ['Leads'],
  };
}

export async function syncLeadsToGoogleSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  leads: WorkspaceLeadInput[]
): Promise<{ appendedCount: number; syncedLeadIds: string[] }> {
  if (!leads.length) {
    return { appendedCount: 0, syncedLeadIds: [] };
  }

  // Lê referências existentes na coluna B para evitar duplicados
  const existingRange = encodeURIComponent(`${sheetTitle}!B2:B`);
  const existingRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${existingRange}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const existingData = await existingRes.json();
  if (!existingRes.ok) {
    throw new Error(
      existingData?.error?.message || 'Não foi possível ler os registos existentes na folha.'
    );
  }

  const existingRefs = new Set<string>(
    (existingData.values || []).map((row: string[]) => String(row[0] || '').trim()).filter(Boolean)
  );

  // Garante cabeçalhos caso a folha esteja completamente vazia
  const headerCheckRange = encodeURIComponent(`${sheetTitle}!A1:B1`);
  const headerCheckRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${headerCheckRange}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const headerCheckData = await headerCheckRes.json().catch(() => null);
  if (!headerCheckData?.values?.length) {
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`${sheetTitle}!A1:Y1`)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [SHEET_HEADERS] }),
      }
    );
  }

  const toAppend = leads.filter((lead) => !existingRefs.has(lead.referenceId));
  if (toAppend.length > 0) {
    const rows = toAppend.map((lead) => [
      new Date(lead.createdAt).toLocaleString('pt-PT'),
      safeCell(lead.referenceId),
      safeCell(lead.status),
      safeCell(lead.nome),
      safeCell(lead.cargo),
      safeCell(lead.empresa),
      safeCell(lead.nif),
      safeCell(lead.telefone),
      safeCell(lead.email),
      safeCell(lead.provincia),
      safeCell(lead.endereco),
      safeCell(lead.objecto),
      safeCell(lead.antiguidade),
      safeCell(lead.trabalhadores),
      safeCell(lead.categorias),
      safeCell(lead.categoriasDetalhe),
      safeCell(lead.salarioMin),
      safeCell(lead.salarioMax),
      safeCell(lead.facturacao),
      safeCell(lead.numContas),
      safeCell(lead.bancos),
      safeCell(lead.temSoftware),
      safeCell(lead.software),
      safeCell(lead.contabilidade),
      safeCell(lead.consentimento),
    ]);

    const appendRange = encodeURIComponent(`${sheetTitle}!A:Y`);
    const appendRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: rows }),
      }
    );
    const appendData = await appendRes.json();
    if (!appendRes.ok) {
      throw new Error(
        appendData?.error?.message || 'Não foi possível gravar as linhas no Google Sheets.'
      );
    }
  }

  return {
    appendedCount: toAppend.length,
    syncedLeadIds: leads.map((l) => l.id),
  };
}

function toBase64UrlUtf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendLeadEmailViaGmail(
  accessToken: string,
  lead: WorkspaceLeadInput
): Promise<void> {
  const safeCompany = lead.empresa.replace(/[\r\n]+/g, ' ').slice(0, 100);
  const subject = `Novo lead: ${safeCompany} (${lead.referenceId})`;
  const encodedSubject = `=?UTF-8?B?${btoa(
    unescape(encodeURIComponent(subject))
  )}?=`;

  const digits = lead.telefone.replace(/\D/g, '');
  const waDigits = digits.length === 9 ? `244${digits}` : digits;

  // Resumo por email omite salários, facturação e bancos por privacidade
  const rows: Array<[string, string]> = [
    ['Referência', lead.referenceId],
    ['Nome', lead.nome],
    ['Cargo', lead.cargo],
    ['Empresa', lead.empresa],
    ['Telefone / WhatsApp', lead.telefone],
    ['Email', lead.email],
    ['Província', lead.provincia],
    ['Antiguidade', lead.antiguidade],
    ['N.º de trabalhadores', lead.trabalhadores],
    ['Software de facturação', lead.temSoftware],
    ['Contabilidade anterior', lead.contabilidade],
  ];

  const htmlRows = rows
    .map(
      ([label, val]) =>
        `<tr><td style="padding:7px 12px;border-bottom:1px solid #e5ebf3;color:#516278">${escapeHtml(
          label
        )}</td><td style="padding:7px 12px;border-bottom:1px solid #e5ebf3;color:#0b1f3a"><b>${escapeHtml(
          val
        )}</b></td></tr>`
    )
    .join('');

  const htmlBody = [
    `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:600px;color:#0b1f3a">`,
    `<h2 style="color:#0b1f3a;margin-bottom:6px">Novo lead recebido — Real Account</h2>`,
    `<p style="color:#516278;font-size:13px;margin-top:0">Os dados financeiros e salariais completos permanecem reservados na folha e na consola interna.</p>`,
    `<table style="width:100%;border-collapse:collapse">${htmlRows}</table>`,
    `<p style="margin-top:18px"><a href="https://wa.me/${waDigits}" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#0b7a5c;color:#fff;text-decoration:none;font-weight:bold">Responder no WhatsApp</a></p>`,
    `</div>`,
  ].join('');

  const mimeMessage = [
    `To: ${REAL_ACCOUNT_CONTACT.email}`,
    `Reply-To: ${lead.email.replace(/[\r\n]+/g, '')}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlBody,
  ].join('\r\n');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      raw: toBase64UrlUtf8(mimeMessage),
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error?.message || 'Não foi possível enviar o aviso pelo Gmail.');
  }
}
