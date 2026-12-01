import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import type { LeadRecord } from './src/db/schema.ts';
import {
  REAL_ACCOUNT_EMAIL,
  REAL_ACCOUNT_WHATSAPP,
  sendTeamNotificationEmail,
  syncLeadToGoogleSheets,
} from './src/lib/integrations.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EMAIL_REGEX = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const PHONE_REGEX = /^\+?[\d\s()-]{9,20}$/;
const REF_REGEX = /^RA-[A-Z0-9]+-[A-Z0-9]+$/;

function cleanStr(value: unknown, maxLen = 1000): string {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLen);
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));
  app.use(express.text({ type: 'text/plain', limit: '64kb' }));

  app.use((req, _res, next) => {
    if (typeof req.body === 'string' && req.body.trim().startsWith('{')) {
      try {
        req.body = JSON.parse(req.body);
      } catch {
        // Deixa o handler tratar JSON inválido
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/config/public', (_req, res) => {
    res.json({
      ok: true,
      email: REAL_ACCOUNT_EMAIL,
      whatsapp: REAL_ACCOUNT_WHATSAPP,
      whatsappDisplay: '+244 923 799 887',
      sheetsConfigured: Boolean((process.env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim()),
      emailConfigured: Boolean(
        (process.env.SMTP_HOST || '').trim() &&
          (process.env.SMTP_USER || '').trim() &&
          (process.env.SMTP_PASS || '').trim()
      ),
    });
  });

  // Notificação opcional pelo servidor quando GOOGLE_SHEETS_WEBHOOK_URL ou SMTP estiverem configurados
  app.post('/api/notify-lead', async (req, res) => {
    try {
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
      if (!body) {
        return res.status(400).json({ ok: false, error: 'Pedido inválido.' });
      }

      if (cleanStr(body.website, 200)) {
        return res.json({ ok: true, skipped: true });
      }

      const referenceId = cleanStr(body.id, 40);
      if (!REF_REGEX.test(referenceId)) {
        return res.status(400).json({ ok: false, error: 'Referência inválida.' });
      }

      const email = cleanStr(body.email, 150);
      const telefone = cleanStr(body.telefone, 40);
      if (!EMAIL_REGEX.test(email) || !PHONE_REGEX.test(telefone)) {
        return res.status(400).json({ ok: false, error: 'Dados de contacto inválidos.' });
      }

      const sheetsConfigured = Boolean((process.env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim());
      const emailConfigured = Boolean(
        (process.env.SMTP_HOST || '').trim() &&
          (process.env.SMTP_USER || '').trim() &&
          (process.env.SMTP_PASS || '').trim()
      );

      if (!sheetsConfigured && !emailConfigured) {
        return res.json({ ok: true, skipped: true });
      }

      const leadLike: LeadRecord = {
        id: 0,
        referenceId,
        status: 'Novo',
        nome: cleanStr(body.nome, 150),
        cargo: cleanStr(body.cargo, 150),
        empresa: cleanStr(body.empresa, 150),
        nif: cleanStr(body.nif, 80),
        telefone,
        email,
        provincia: cleanStr(body.provincia, 80),
        endereco: cleanStr(body.endereco, 250),
        objecto: cleanStr(body.objecto, 1000),
        antiguidade: cleanStr(body.antiguidade, 100),
        trabalhadores: cleanStr(body.trabalhadores, 100),
        categorias: cleanStr(body.categorias, 500),
        categoriasDetalhe: cleanStr(body.categorias_detalhe, 1000),
        salarioMin: cleanStr(body.salario_min, 40),
        salarioMax: cleanStr(body.salario_max, 40),
        facturacao: cleanStr(body.facturacao, 150),
        numContas: cleanStr(body.num_contas, 60),
        bancos: cleanStr(body.bancos, 500),
        temSoftware: cleanStr(body.tem_software, 20),
        software: cleanStr(body.software, 150),
        contabilidade: cleanStr(body.contabilidade, 150),
        consentimento: cleanStr(body.consentimento, 20) || 'Sim',
        sheetsSynced: false,
        sheetsError: '',
        emailSent: false,
        emailError: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const [sheetsResult, emailResult] = await Promise.all([
        sheetsConfigured ? syncLeadToGoogleSheets(leadLike) : Promise.resolve({ synced: false, emailSentByScript: false, error: '' }),
        emailConfigured ? sendTeamNotificationEmail(leadLike) : Promise.resolve({ sent: false, error: '' }),
      ]);

      return res.json({
        ok: true,
        sheetsSynced: sheetsResult.synced,
        emailSent: emailResult.sent || sheetsResult.emailSentByScript,
      });
    } catch (error) {
      console.error('POST /api/notify-lead failed:', error);
      return res.status(500).json({ ok: false, error: 'Falha ao processar notificação.' });
    }
  });

  // Vite middleware em desenvolvimento; ficheiros compilados em produção
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Real Account server running on http://localhost:${PORT}`);
  });
}

startServer();
