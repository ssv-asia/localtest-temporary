import { Redirect, useLocalSearchParams } from 'expo-router';

export default function CloudAgentRoute() {
  const params = useLocalSearchParams<{ notificationConversationId?: string; notificationJobId?: string; archiveId?: string }>();
  return <Redirect href={{ pathname: '/agent-chat', params: { ...params, runtime: 'cloud' } }} />;
}
