import type { ManagedArchive } from '@/lib/cloud-agent';

const archivesByAccount = new Map<string, ManagedArchive[]>();

export function readManagedArchiveCache(account: string): ManagedArchive[] | null {
  const archives = archivesByAccount.get(account.toLowerCase());
  return archives ? [...archives] : null;
}

export function writeManagedArchiveCache(account: string, archives: ManagedArchive[]) {
  if (!account) return;
  archivesByAccount.set(account.toLowerCase(), [...archives]);
}
