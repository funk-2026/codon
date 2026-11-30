import { useAuth } from '@/src/auth/AuthContext';
import { ROUTES } from './routes';

/**
 * Where "done" goes after saving content: the teacher's Content tab, or for an admin the admin All content screen.
 * Sending an admin to the teacher tab put them in the teacher tab bar, where Back led to the teacher dashboard.
 */
export function useContentHub() {
  const auth = useAuth();
  return auth.status === 'authenticated' && auth.user.role === 'admin' ? ROUTES.admin.allContent : ROUTES.teacher.content;
}
