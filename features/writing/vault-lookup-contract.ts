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
