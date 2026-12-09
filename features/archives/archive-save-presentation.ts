export function iosArchiveSavePresentation(input: { dirty: boolean; saving: boolean; offlinePending?: boolean; managed: boolean }) {
  const { dirty, saving, offlinePending, managed } = input;
  return {
    disabled: !dirty || saving,
    showDraftIndicator: dirty,
    actionLabel: saving ? 'Saving archive document' : managed ? 'Save to private archive' : 'Commit to GitHub',
    status: saving ? 'Saving changes…'
      : dirty ? 'Not saved to archive'
      : offlinePending ? 'Saved on device · Sync pending'
      : managed ? 'Saved to private archive' : 'Synced',
  };
}
