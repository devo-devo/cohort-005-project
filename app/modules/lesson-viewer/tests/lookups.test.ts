import { describe, it, expect, beforeEach } from "vitest";
import { LessonProgressStatus } from "~/db/schema";
import { setUpCourse } from "./fixtures";

const NOW = new Date("2026-10-06T12:00:00.000Z");

let course: ReturnType<typeof setUpCourse>;

beforeEach(() => {
  course = setUpCourse();
});

describe("looking things up by id", () => {
  it("finds a lesson, its module, a person and a comment", () => {
    const [, types] = course.lessons;
    const comment = course.post("Hi", { lessonId: types.id });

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
    const empty = course.addCourse("empty");

    expect(course.viewer.getCourseWithDetails(empty.id)?.modules).toEqual([]);
    expect(
      course.viewer.getLessonProgressForCourse(course.base.user.id, empty.id)
    ).toEqual([]);
  });

  it("has no progress when its modules have no lessons", () => {
    const empty = course.addCourse("modules-only");
    course.addModule(empty.id, "Soon", 1);

    expect(
      course.viewer.getLessonProgressForCourse(course.base.user.id, empty.id)
    ).toEqual([]);
  });
});

describe("progress across courses", () => {
  it("keeps one record per lesson, and none from another course", () => {
    const other = course.addCourse("other");
    const otherModule = course.addModule(other.id, "Elsewhere", 1);
    const otherLesson = course.addLesson(otherModule.id, "Away", 1);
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
