import { Redirect, useLocalSearchParams } from 'expo-router';

export default function CloudAgentRoute() {
  const params = useLocalSearchParams<{ returnTo?: string; archiveId?: string }>();
  return <Redirect href={{ pathname: '/agent-chat', params: { ...params, runtime: 'cloud' } }} />;
}
