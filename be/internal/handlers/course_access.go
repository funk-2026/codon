package handlers

import (
	"net/http"

	"codon-backend/internal/middleware"
	"codon-backend/internal/models"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// CourseAllowed reports whether u may author or manage content of a course. Admins and All Courses teachers may
// work in any course; a teacher given one course works only in that course.
func CourseAllowed(u *models.User, course uuid.UUID) bool {
	if u == nil {
		return false
	}
	if u.Role != models.RoleTeacher || u.TeacherCourseID == nil {
		return true
	}
	return *u.TeacherCourseID == course
}

// requireCourse answers 403 when the caller may not work in the course.
func requireCourse(c *gin.Context, course uuid.UUID) bool {
	if CourseAllowed(middleware.GetUser(c), course) {
		return true
	}
	respondErr(c, http.StatusForbidden, "course_not_allowed", "you can only work in the course you were given")
	return false
}

// scopedCourseParam is the course a staff list is limited to: a one-course teacher always sees their own course,
// whatever was asked for; everyone else gets what they asked for ("" = all courses).
func scopedCourseParam(c *gin.Context, requested string) string {
	u := middleware.GetUser(c)
	if u != nil && u.Role == models.RoleTeacher && u.TeacherCourseID != nil {
		return u.TeacherCourseID.String()
	}
	return requested
}
