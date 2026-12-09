import { GATEWAY_BASE_URL } from '@/lib/gateway-client';
import { decodeVaultAnswer } from './vault-lookup-contract';

export function validateInlineAecQuery(query: string): boolean {
  return query.length >= 3 && query.length <= 500 && !/[\r\n]/.test(query);
}

function escapeSource(value: string) {
  // An indexed title is untrusted text, not markup or a destination for links.
  return value.replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').replace(/[\\`*_{}\[\]()<>#!~|]/g, '\\$&');
}

export function decodeInlineAecAnswer(raw: unknown): { text: string; grounded: true } | null {
  if (!raw || typeof raw !== 'object') throw new Error('Could not verify the AEC vault answer.');
  const body = raw as { answer?: unknown; sources?: unknown };
  if (body.answer === null && Array.isArray(body.sources) && body.sources.length === 0) return null;
  const answer = decodeVaultAnswer({ ...body, ok: true, vault: 'aec', aiSynthesis: true }, 'aec');
  const cited = new Set(Array.from(answer.answer.matchAll(/\[(\d+)\]/g), (match) => Number(match[1])));
  if (cited.size !== answer.sources.length || answer.sources.some(({ index }) => !cited.has(index))) {
    throw new Error('Could not verify the AEC vault answer and citations.');
  }
  return {
    text: answer.answer.trim() + '\n\n**AEC vault sources**\n\n'
      + answer.sources.map(({ index, source }) => '\\[' + index + '\\] ' + escapeSource(source)).join('\n\n'),
    grounded: true,
  };
}

export async function requestInlineAecAnswer(query: string, token: string, signal?: AbortSignal) {
  if (!validateInlineAecQuery(query)) throw new Error('Enter a single-line question of 3 to 500 characters after /aec.');
  if (!token) throw new Error('Sign in again to search the AEC vault.');
  const response = await fetch(GATEWAY_BASE_URL + '/v1/vault/aec/answer', {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify({ query }),
  });
  if (!response.ok) {
    if (response.status === 401) throw new Error('Sign in again to search the AEC vault.');
    if (response.status === 403) throw new Error('AEC vault access or AI data sharing could not be verified. Check your account settings and retry.');
    if (response.status === 429) throw new Error('The AEC vault is busy or you reached your search limit. Try again later.');
    throw new Error('The AEC vault could not complete the search. Retry when it is available.');
  }
  return decodeInlineAecAnswer(await response.json());
}
