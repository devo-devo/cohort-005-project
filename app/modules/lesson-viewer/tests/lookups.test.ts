import { describe, it, expect, beforeEach } from "vitest";
import * as schema from "~/db/schema";
import { LessonProgressStatus } from "~/db/schema";
import { markdown } from "~/lib/text";
import { setUpCourse } from "./fixtures";

const NOW = new Date("2026-10-06T12:00:00.000Z");

let course: ReturnType<typeof setUpCourse>;

beforeEach(() => {
  course = setUpCourse();
});

function addEmptyCourse(slug: string) {
  return course.db
    .insert(schema.courses)
    .values({
      title: slug,
      slug,
      description: slug,
      salesCopy: markdown(slug),
      instructorId: course.base.instructor.id,
      categoryId: course.base.category.id,
      status: schema.CourseStatus.Published,
    })
    .returning()
    .get();
}

describe("looking things up by id", () => {
  it("finds a lesson, its module, a person and a comment", () => {
    const [, types] = course.lessons;
    const comment = course.db
      .insert(schema.comments)
      .values({
        lessonId: types.id,
        userId: course.base.user.id,
        body: markdown("Hi"),
      })
      .returning()
      .get();

    expect(course.viewer.getLessonById(types.id)?.title).toBe("Types");
    expect(course.viewer.getModuleById(types.moduleId)?.title).toBe("Basics");
    expect(course.viewer.getUserById(course.base.instructor.id)?.name).toBe(
      "Test Instructor"
    );
    expect(course.viewer.getCommentById(comment.id)?.lessonId).toBe(types.id);
  });

  it("finds nothing for an unknown id", () => {
    expect(course.viewer.getLessonById(9999)).toBeUndefined();
    expect(course.viewer.getCommentById(9999)).toBeUndefined();
  });
});

describe("a course with nothing in it", () => {
  it("has no modules and no progress", () => {
    const empty = addEmptyCourse("empty");

    expect(course.viewer.getCourseWithDetails(empty.id)?.modules).toEqual([]);
    expect(
      course.viewer.getLessonProgressForCourse(course.base.user.id, empty.id)
    ).toEqual([]);
  });

  it("has no progress when its modules have no lessons", () => {
    const empty = addEmptyCourse("modules-only");
    course.db
      .insert(schema.modules)
      .values({ courseId: empty.id, title: "Soon", position: 1 })
      .run();

    expect(
      course.viewer.getLessonProgressForCourse(course.base.user.id, empty.id)
    ).toEqual([]);
  });
});

describe("progress across courses", () => {
  it("keeps one record per lesson, and none from another course", () => {
    const other = addEmptyCourse("other");
    const otherModule = course.db
      .insert(schema.modules)
      .values({ courseId: other.id, title: "Elsewhere", position: 1 })
      .returning()
      .get();
    const otherLesson = course.db
      .insert(schema.lessons)
      .values({ moduleId: otherModule.id, title: "Away", position: 1 })
      .returning()
      .get();
    const userId = course.base.user.id;
    course.viewer.markLessonInProgress(userId, course.lessons[0].id);
    course.viewer.markLessonInProgress(userId, course.lessons[0].id);
    course.viewer.markLessonComplete(userId, otherLesson.id, NOW);

    expect(
      course.viewer
        .getLessonProgressForCourse(userId, course.base.course.id)
        .map((r) => [r.lessonId, r.status])
    ).toEqual([[course.lessons[0].id, LessonProgressStatus.InProgress]]);
  });
});
