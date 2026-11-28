import { Redirect, useLocalSearchParams } from 'expo-router';

export default function LegacyCloudAgentRedirect() {
  const params = useLocalSearchParams<{ returnTo?: string; archiveId?: string }>();
  return <Redirect href={{ pathname: '/agent-chat', params: { ...params, runtime: 'cloud' } }} />;
}
