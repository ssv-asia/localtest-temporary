export function iosArchiveSavePresentation(input: { dirty: boolean; saving: boolean; offlinePending?: boolean; managed: boolean; demo?: boolean }) {
  const { dirty, saving, offlinePending, managed, demo } = input;
  return {
    disabled: !dirty || saving,
    showDraftIndicator: dirty,
    actionLabel: saving ? 'Saving archive document' : demo ? 'Save a copy on this device' : managed ? 'Save to private archive' : 'Commit to GitHub',
    status: saving ? 'Saving changes…'
      : demo ? (dirty ? 'Unsaved practice edits' : 'Practice copy · On this device')
      : dirty ? 'Not saved to archive'
      : offlinePending ? 'Saved on device · Sync pending'
      : managed ? 'Saved to private archive' : 'Synced',
  };
}
