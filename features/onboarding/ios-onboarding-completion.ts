import * as FileSystem from 'expo-file-system/legacy';

const markerName = 'ios-onboarding-completed-v1';
const completionValue = 'complete';

function markerPath() {
  const directory = FileSystem.documentDirectory;
  if (!directory) throw new Error('iOS app documents are unavailable.');
  return directory + markerName;
}

/** Do not migrate the legacy Keychain flag: it can outlive the app container. */
export async function hasCompletedIosOnboarding(): Promise<boolean> {
  const path = markerPath();
  return (await FileSystem.getInfoAsync(path)).exists &&
    (await FileSystem.readAsStringAsync(path)) === completionValue;
}

export async function markIosOnboardingCompleted(): Promise<void> {
  await FileSystem.writeAsStringAsync(markerPath(), completionValue);
}
