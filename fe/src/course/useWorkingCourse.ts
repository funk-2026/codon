import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/AuthContext';
import { useCourses } from '@/src/queries/curriculum';
import { updateMe } from '@/src/api/profile';
import { defaultCourse } from '@/src/api/courseSelection';
import type { Course } from '@/src/api/profile';

/**
 * The course an admin or teacher is working in (CR-004 note). Admins and All Courses teachers pick it once and it is
 * the default on every upload screen; a teacher given one course is locked to it. It is the user's selected course on
 * the server, so it is the same on every screen and survives a restart.
 */
export function useWorkingCourse() {
  const auth = useAuth();
  const qc = useQueryClient();
  const user = auth.status === 'authenticated' ? auth.user : undefined;
  const courses = useCourses();
  const all: Course[] = (courses.data ?? []).filter((c) => c.is_active);
  const lockedTo = user?.role === 'teacher' ? user.teacher_course_id ?? null : null;
  const allowed = lockedTo ? all.filter((c) => c.id === lockedTo) : all;
  const picked = lockedTo ?? user?.selected_course_id ?? null;
  const course = allowed.find((c) => c.id === picked) ?? defaultCourse(allowed);
  const setCourse = useCallback(async (id: string) => {
    await updateMe({ selected_course_id: id });
    await auth.refreshUser();
    // Every list depends on the working course: refetch them all.
    await qc.invalidateQueries();
  }, [auth, qc]);
  return { courseId: course?.id ?? null, course, courses: allowed, locked: !!lockedTo, loading: courses.isPending, setCourse };
}
