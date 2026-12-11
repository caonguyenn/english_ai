import { Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import type { PlaygroundTopic } from '../../types';
import { dailyPick, viewOf } from './topic-catalog';

/** /conversation — opens a conversation on today's recommended topic (same pick as the Playground). */
export default function ConversationStart() {
  const band = useAuthStore((s) => s.profile?.placement_band ?? null);
  const { data: topics, isError } = useQuery<PlaygroundTopic[]>({
    queryKey: ['topics'],
    queryFn: async () => (await api.get<PlaygroundTopic[]>('/playground/topics')).data,
    staleTime: 10 * 60 * 1000,
  });
  if (isError) return <Navigate to="/playground" replace />;
  if (!topics) return null;
  const pick = dailyPick(topics.map(viewOf), band);
  return <Navigate to={pick ? `/playground/${pick.topic.slug}` : '/playground'} replace />;
}
