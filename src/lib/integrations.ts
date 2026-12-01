import nodemailer from 'nodemailer';
import type { LeadRecord } from '../db/schema.ts';

export const REAL_ACCOUNT_EMAIL =
  process.env.TEAM_NOTIFICATION_EMAIL?.trim() || 'contacto@realaccount.ao';

export const REAL_ACCOUNT_WHATSAPP =
  (process.env.WHATSAPP_NUMBER || '244923799887').replace(/\D/g, '') || '244923799887';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatAngolaWhatsAppDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 9) {
    return `244${digits}`;
  }
  return digits;
}

export function buildTeamWhatsAppReplyUrl(lead: Pick<LeadRecord, 'telefone' | 'nome' | 'empresa' | 'referenceId'>): string {
  const digits = formatAngolaWhatsAppDigits(lead.telefone);
  const message = `Olá, ${lead.nome}. Daqui fala a equipa da Real Account sobre o pedido da empresa ${lead.empresa} (ref. ${lead.referenceId}).`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

function isAllowedAppsScriptUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'script.google.com' ||
      host.endsWith('.script.google.com') ||
      host === 'script.googleusercontent.com' ||
      host.endsWith('.script.googleusercontent.com')
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function syncLeadToGoogleSheets(
  lead: LeadRecord
): Promise<{ synced: boolean; emailSentByScript: boolean; error: string }> {
  const rawUrl = (process.env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim();
  if (!rawUrl) {
    return {
      synced: false,
      emailSentByScript: false,
      error: 'Aguarda configuração do URL do Google Apps Script nas definições do servidor.',
    };
  }

  const targetUrl = isAllowedAppsScriptUrl(rawUrl);
  if (!targetUrl) {
    return {
      synced: false,
      emailSentByScript: false,
      error: 'URL do Google Apps Script inválido (deve ser HTTPS script.google.com).',
    };
  }

  const payload = {
    id: lead.referenceId,
    nome: lead.nome,
    cargo: lead.cargo,
    empresa: lead.empresa,
    nif: lead.nif,
    telefone: lead.telefone,
    email: lead.email,
    provincia: lead.provincia,
    endereco: lead.endereco,
    objecto: lead.objecto,
    antiguidade: lead.antiguidade,
    trabalhadores: lead.trabalhadores,
    categorias: lead.categorias,
    categorias_detalhe: lead.categoriasDetalhe,
    salario_min: lead.salarioMin,
    salario_max: lead.salarioMax,
    facturacao: lead.facturacao,
    num_contas: lead.numContas,
    bancos: lead.bancos,
    tem_software: lead.temSoftware,
    software: lead.software,
    contabilidade: lead.contabilidade,
    consentimento: lead.consentimento,
    website: '',
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(targetUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: controller.signal,
      redirect: 'follow',
    });

    const text = await response.text();
    let parsed: { ok?: boolean; emailSent?: boolean; error?: string } | null = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }

    if (!response.ok || !parsed?.ok) {
      return {
        synced: false,
        emailSentByScript: false,
        error: parsed?.error || `Resposta HTTP ${response.status} do Google Apps Script.`,
      };
    }

    return {
      synced: true,
      emailSentByScript: parsed.emailSent !== false,
      error: '',
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro de ligação ao Google Sheets.';
    console.error('Google Sheets sync failed:', error);
    return { synced: false, emailSentByScript: false, error: message.slice(0, 240) };
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendTeamNotificationEmail(
  lead: LeadRecord
): Promise<{ sent: boolean; error: string }> {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();

  if (!host || !user || !pass) {
    return {
      sent: false,
      error: 'Aguarda configuração do servidor de email (SMTP) nas definições do servidor.',
    };
  }

  const port = Number(process.env.SMTP_PORT || '587');
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const fromAddress = (process.env.SMTP_FROM || user || REAL_ACCOUNT_EMAIL).trim();

  const transporter = nodemailer.createTransport({
    host,
    port: Number.isFinite(port) ? port : 587,
    secure,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
  });

  // Resumo por email omite salários, facturação e bancos por privacidade
  const summaryRows: Array<[string, string]> = [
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

  const rowsHtml = summaryRows
    .map(
      ([label, val]) =>
        `<tr><td style="padding:8px 12px;border-bottom:1px solid #e5ebf3;color:#516278;font-size:14px;">${escapeHtml(
          label
        )}</td><td style="padding:8px 12px;border-bottom:1px solid #e5ebf3;color:#0b1f3a;font-weight:600;font-size:14px;">${escapeHtml(
          val
        )}</td></tr>`
    )
    .join('');

  const waUrl = buildTeamWhatsAppReplyUrl(lead);
  const safeSubjectEmpresa = lead.empresa.replace(/[\r\n]+/g, ' ').slice(0, 100);

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:600px;margin:0 auto;color:#0b1f3a;">
      <div style="background:#0b1f3a;color:#ffffff;padding:20px 24px;border-radius:12px 12px 0 0;">
        <h2 style="margin:0;font-size:18px;">Novo lead recebido — Real Account</h2>
        <p style="margin:6px 0 0;color:#cfe0f2;font-size:13px;">Os dados financeiros e salariais completos estão guardados na base de dados e na folha restrita.</p>
      </div>
      <div style="border:1px solid #d9e2ee;border-top:0;border-radius:0 0 12px 12px;padding:18px 20px;background:#ffffff;">
        <table style="width:100%;border-collapse:collapse;">${rowsHtml}</table>
        <div style="margin-top:20px;">
          <a href="${escapeHtml(waUrl)}" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#0b7a5c;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;">Responder no WhatsApp</a>
        </div>
      </div>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: `"Real Account Leads" <${fromAddress}>`,
      to: REAL_ACCOUNT_EMAIL,
      replyTo: lead.email,
      subject: `Novo lead: ${safeSubjectEmpresa} (${lead.referenceId})`,
      html,
    });
    return { sent: true, error: '' };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao enviar email SMTP.';
    console.error('Team SMTP email failed:', error);
    return { sent: false, error: message.slice(0, 240) };
  }
}
