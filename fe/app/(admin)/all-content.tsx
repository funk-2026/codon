import { ContentHome } from '@/src/teacher/ContentHome';

/** Every teacher's content for the admin, as a normal admin screen: Back returns to admin Home. */
export default function AdminAllContentRoute() {
  return <ContentHome embedded />;
}
