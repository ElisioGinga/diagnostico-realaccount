import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { appSettings } from './schema.ts';

export interface TeamSheetConfig {
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetTitle: string;
}

const SHEET_CONFIG_KEY = 'google_sheet_config';

export async function getTeamSheetConfig(): Promise<TeamSheetConfig | null> {
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, SHEET_CONFIG_KEY))
      .limit(1);

    if (!rows[0]?.value) return null;
    const parsed = JSON.parse(rows[0].value) as Partial<TeamSheetConfig>;
    if (!parsed.spreadsheetId || !parsed.sheetTitle) return null;
    return {
      spreadsheetId: parsed.spreadsheetId,
      spreadsheetUrl:
        parsed.spreadsheetUrl ||
        `https://docs.google.com/spreadsheets/d/${parsed.spreadsheetId}/edit`,
      sheetTitle: parsed.sheetTitle,
    };
  } catch (error) {
    console.error('Database getTeamSheetConfig failed:', error);
    throw new Error('Não foi possível ler a configuração da folha Google.', { cause: error });
  }
}

export async function saveTeamSheetConfig(config: TeamSheetConfig): Promise<TeamSheetConfig> {
  try {
    const serialized = JSON.stringify(config);
    await db
      .insert(appSettings)
      .values({
        key: SHEET_CONFIG_KEY,
        value: serialized,
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: {
          value: serialized,
          updatedAt: new Date(),
        },
      });
    return config;
  } catch (error) {
    console.error('Database saveTeamSheetConfig failed:', error);
    throw new Error('Não foi possível guardar a configuração da folha Google.', { cause: error });
  }
}
