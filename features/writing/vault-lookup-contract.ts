export type VaultKind = 'aec' | 'ssv';
export type VaultLookup = { vault: VaultKind; query: string };
export type VaultCard = { source: string; excerpt: string };

export function parseVaultLookup(value: string): VaultLookup | null {
  const text = value.trim();
  const match = /^\/(aec|ssv)(?=\s|:|$)\s*:?\s*([\s\S]*)$/i.exec(text)
    ?? /^search (?:the )?(?:private )?(aec|ssv) vault(?:\s+for\s+|\s*:\s*|$)([\s\S]*)$/i.exec(text);
  if (!match) return null;
  return { vault: match[1].toLowerCase() as VaultKind, query: (match[2] ?? '').trim() };
}

export function decodeVaultCards(body: unknown, vault: VaultKind): VaultCard[] {
  if (!body || typeof body !== 'object') throw Error('Could not verify the vault response.');
  const raw = body as Record<string, unknown>;
  if (raw.ok !== true || raw.vault !== vault || raw.aiSynthesis !== false || !Array.isArray(raw.results) || raw.results.length > 6) {
    throw Error('Could not verify the vault response.');
  }
  return raw.results.map((item) => {
    if (!item || typeof item.source !== 'string' || item.source.length > 180 || typeof item.excerpt !== 'string' || item.excerpt.length > 2000) {
      throw Error('Could not verify the vault response.');
    }
    return { source: item.source, excerpt: item.excerpt };
  });
}

export function vaultError(code: unknown) {
  switch (code) {
    case 'vault_forbidden': return 'This account does not have access to this vault.';
    case 'vault_empty': return 'This vault is not indexed yet.';
    case 'vault_daily_limit': return 'Today’s included vault searches have been used. No prepaid credit was charged.';
    case 'vault_rate_limited': return 'Too many searches. Try again in a moment.';
    case 'unauthorized': return 'Sign in again to search this vault.';
    default: return 'Vault search is not available right now. Your query was not sent to cloud AI.';
  }
}

export type VaultApproval = { approvalToken: string; expiresAt: number; policyVersion: string;
  recipients: Array<{name:string;purpose:string}>; dataCategories: string[] };
export type VaultAnswer = { answer: string; sources: Array<{index:number;source:string}> };
const bounded = (x: unknown, n: number): x is string => typeof x === 'string' && !!x.trim() && x.length <= n;

export function decodeVaultApproval(json: unknown, vault: VaultKind, now = Date.now()): VaultApproval {
  const v = json as Partial<Omit<VaultApproval,'expiresAt'> & {ok:boolean;vault:VaultKind;expiresAt:number|string}> | null;
  const expiresAt = typeof v?.expiresAt === 'string' ? Date.parse(v.expiresAt) : v?.expiresAt;
  if (v?.ok !== true || v.vault !== vault || !bounded(v.approvalToken,8192) || !bounded(v.policyVersion,100) ||
      typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= now || expiresAt - now > 15 * 60_000 ||
      !Array.isArray(v.recipients) || v.recipients.length < 1 || v.recipients.length > 16 ||
      !v.recipients.every(x=>x && bounded(x.name,120) && bounded(x.purpose,350)) ||
      !v.recipients.some(x=>x.name === 'OpenRouter') ||
      !Array.isArray(v.dataCategories) || v.dataCategories.length < 1 || v.dataCategories.length > 12 ||
      !v.dataCategories.every(x=>bounded(x,200))) throw Error('Could not verify what this vault answer will share.');
  return {approvalToken:v.approvalToken,expiresAt,policyVersion:v.policyVersion,recipients:v.recipients,dataCategories:v.dataCategories};
}

export function decodeVaultAnswer(json: unknown, vault: VaultKind): VaultAnswer {
  const v = json as (Partial<VaultAnswer> & {ok?:boolean;vault?:VaultKind;aiSynthesis?:boolean}) | null;
  if (v?.ok !== true || v.vault !== vault || v.aiSynthesis !== true || !bounded(v.answer,3200) ||
      !Array.isArray(v.sources) || v.sources.length < 1 || v.sources.length > 6 ||
      !v.sources.every(x=>x && Number.isInteger(x.index) && x.index>=1 && x.index<=6 && bounded(x.source,180)) ||
      new Set(v.sources.map(x=>x.index)).size!==v.sources.length) throw Error('Could not verify the answer and its sources.');
  return {answer:v.answer,sources:v.sources.map(x=>({index:x.index,source:x.source})).sort((a,b)=>a.index-b.index)};
}
