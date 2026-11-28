import type { Course } from './profile';

/**
 * The course a teacher starts on: the working course when given (CR-004: chosen once, the default on every upload
 * screen), else NEET UG when it exists (so the default doesn't depend on the order the API happens to return), else the
 * first course.
 */
export function defaultCourse(courses: Course[], preferred?: string | null): Course | undefined {
  return (preferred ? courses.find((c) => c.id === preferred) : undefined) ?? courses.find((c) => c.slug === 'neet-ug') ?? courses[0];
}

/** Resolve a course id from navigation params, falling back to the default. */
export function resolveCourse(courses: Course[], id?: string | null): Course | undefined {
  return (id ? courses.find((c) => c.id === id) : undefined) ?? defaultCourse(courses);
}
