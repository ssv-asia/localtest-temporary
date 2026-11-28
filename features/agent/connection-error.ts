export const AGENT_ERROR_CODES = {
  connection: 'AGT-101',
  sessionStart: 'AGT-201',
  send: 'AGT-202',
  model: 'AGT-301',
  chatList: 'AGT-401',
  chatRename: 'AGT-402',
  chatDelete: 'AGT-403',
  voiceSetup: 'AGT-501',
  voiceTranscription: 'AGT-502',
  archive: 'AGT-601',
} as const;

export function agentErrorMessage(error: unknown, fallback: string, code: string = AGENT_ERROR_CODES.send): string {
  const message = error instanceof Error ? error.message : fallback;
  let userMessage = message || fallback;
  if (/failed to fetch|network request failed|link\.(?:ssv|csv)\.asia/i.test(message)) {
    userMessage = 'Could not reach your computer. Check that Expert AI Agent is running and online, then retry.';
  }
  return `${userMessage}  [${code}]`;
}
