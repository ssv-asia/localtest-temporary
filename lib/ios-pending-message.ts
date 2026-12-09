/** Do not automatically submit possible replies to unseen confirmation prompts. */
export function canContinueIosMessage(text: string): boolean {
  const value = text.normalize('NFKC').trim();
  return value.length >= 12
    && /^(what|when|where|why|how|which|who|please explain|can you explain|could you explain)\b/i.test(value)
    && !/\b(confirm|approv\w*|proceed|cancel|pay|buy|yes|delete|commit|change|update|create|send|book|order|save|run|edit|remove|publish|replace|continue)\b/i.test(value);
}

export function isIosUnsettledReceipt(text: string): boolean {
  return !text.trim() || /\b(approval|confirm|quote id|pending action|nothing has changed|nothing changed|not verified|couldn['’]?t|unable to|before proceeding|do you want me to|would you like me to|go ahead|reply.{0,28}yes)\b/i.test(text);
}
