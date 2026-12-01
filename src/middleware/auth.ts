import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

const DEFAULT_TEAM_EMAILS = [
  'contacto@realaccount.ao',
  'elisioginga@gmail.com',
  'chinesarara38@gmail.com',
];

function getAuthorizedEmails(): Set<string> {
  const fromEnv = (process.env.TEAM_ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return new Set([...DEFAULT_TEAM_EMAILS, ...fromEnv]);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ ok: false, error: 'Autenticação necessária.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ ok: false, error: 'Token de autenticação em falta.' });
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    if (decodedToken.uid && decodedToken.email) {
      await getOrCreateUser(decodedToken.uid, decodedToken.email);
    }
    return next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ ok: false, error: 'Sessão inválida ou expirada.' });
  }
};

export const requireTeamAccess = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const email = req.user?.email?.trim().toLowerCase();
  const emailVerified = req.user?.email_verified;

  if (!email || emailVerified === false) {
    return res.status(403).json({
      ok: false,
      error: 'É necessário um endereço de email verificado.',
    });
  }

  const allowed = getAuthorizedEmails();
  if (!allowed.has(email)) {
    return res.status(403).json({
      ok: false,
      error: 'Acesso reservado à equipa autorizada da Real Account.',
    });
  }

  return next();
};
