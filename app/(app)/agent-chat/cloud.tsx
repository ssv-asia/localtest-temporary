import { Redirect } from 'expo-router';

export default function LegacyCloudAgentRedirect() {
  return <Redirect href={{ pathname: '/agent-chat', params: { runtime: 'cloud' } }} />;
}
