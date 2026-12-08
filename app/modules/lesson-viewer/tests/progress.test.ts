import { describe, it, expect, beforeEach } from "vitest";
import * as schema from "~/db/schema";
import { LessonProgressStatus } from "~/db/schema";
import { flattenCourseLessons } from "../index.server";
import { setUpCourse } from "./fixtures";

const NOW = new Date("2026-10-06T12:00:00.000Z");

let course: ReturnType<typeof setUpCourse>;

beforeEach(() => {
  course = setUpCourse();
});

describe("the course outline", () => {
  it("lists every module with its lessons in order", () => {
    const details = course.viewer.getCourseWithDetails(course.base.course.id);

    expect(
      details?.modules.map((m) => [m.title, m.lessons.map((l) => l.title)])
    ).toEqual([
      ["Basics", ["Hello", "Types"]],
      ["Advanced", ["Generics"]],
    ]);
    expect(details?.instructorName).toBe("Test Instructor");
  });

  it("is null for an unknown course", () => {
    expect(course.viewer.getCourseWithDetails(9999)).toBeNull();
  });

  it("flattens to one list across modules, for previous and next", () => {
    const details = course.viewer.getCourseWithDetails(course.base.course.id);

    expect(
      flattenCourseLessons(details ?? { modules: [] }).map((l) => [
        l.title,
        l.moduleTitle,
      ])
    ).toEqual([
      ["Hello", "Basics"],
      ["Types", "Basics"],
      ["Generics", "Advanced"],
    ]);
  });
});

describe("lesson progress", () => {
  it("marks a viewed lesson in progress", () => {
    const [lesson] = course.lessons;
    course.viewer.markLessonInProgress(course.base.user.id, lesson.id);

    expect(
      course.viewer.getLessonProgress(course.base.user.id, lesson.id)?.status
    ).toBe(LessonProgressStatus.InProgress);
  });

  it("leaves a completed lesson completed when it is viewed again", () => {
    const [lesson] = course.lessons;
    course.viewer.markLessonComplete(course.base.user.id, lesson.id, NOW);
    course.viewer.markLessonInProgress(course.base.user.id, lesson.id);

    expect(
      course.viewer.getLessonProgress(course.base.user.id, lesson.id)?.status
    ).toBe(LessonProgressStatus.Completed);
  });

  it("completes a lesson that was in progress", () => {
    const [lesson] = course.lessons;
    course.viewer.markLessonInProgress(course.base.user.id, lesson.id);
    course.viewer.markLessonComplete(course.base.user.id, lesson.id, NOW);

    const progress = course.viewer.getLessonProgress(
      course.base.user.id,
      lesson.id
    );
    expect(progress?.status).toBe(LessonProgressStatus.Completed);
    expect(progress?.completedAt).toBe(NOW.toISOString());
  });

  it("collects the learner's progress across the whole course only", () => {
    const [hello, , generics] = course.lessons;
    course.viewer.markLessonComplete(course.base.user.id, hello.id, NOW);
    course.viewer.markLessonInProgress(course.base.user.id, generics.id);
    course.viewer.markLessonComplete(course.base.instructor.id, hello.id, NOW);

    const records = course.viewer.getLessonProgressForCourse(
      course.base.user.id,
      course.base.course.id
    );
    expect(
      records.map((r) => [r.lessonId, r.status]).sort((a, b) => +a[0] - +b[0])
    ).toEqual([
      [hello.id, LessonProgressStatus.Completed],
      [generics.id, LessonProgressStatus.InProgress],
    ]);
  });
});

describe("video watch state", () => {
  function watch(positionSeconds: number, createdAt: string) {
    course.db
      .insert(schema.videoWatchEvents)
      .values({
        userId: course.base.user.id,
        lessonId: course.lessons[0].id,
        eventType: "progress",
        positionSeconds,
        createdAt,
      })
      .run();
  }

  it("resumes from the latest position and counts the furthest one", () => {
    watch(300, "2026-10-06T12:00:00.000Z");
    watch(120, "2026-10-06T12:05:00.000Z");
    const ids = { userId: course.base.user.id, lessonId: course.lessons[0].id };

    expect(course.viewer.getLastWatchPosition(ids.userId, ids.lessonId)).toBe(
      120
    );
    expect(
      course.viewer.calculateWatchProgress(ids.userId, ids.lessonId, 600)
    ).toBe(50);
  });

  it("starts from zero and caps progress at 100%", () => {
    const ids = { userId: course.base.user.id, lessonId: course.lessons[0].id };
    expect(course.viewer.getLastWatchPosition(ids.userId, ids.lessonId)).toBe(
      0
    );

    watch(900, "2026-10-06T12:00:00.000Z");
    expect(
      course.viewer.calculateWatchProgress(ids.userId, ids.lessonId, 600)
    ).toBe(100);
    expect(
      course.viewer.calculateWatchProgress(ids.userId, ids.lessonId, 0)
    ).toBe(0);
  });
});
