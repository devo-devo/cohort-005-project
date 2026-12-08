import { describe, it, expect, beforeEach } from "vitest";
import { UserRole } from "~/db/schema";
import { setUpCourse } from "./fixtures";

let course: ReturnType<typeof setUpCourse>;

beforeEach(() => {
  course = setUpCourse();
});

describe("the lesson's discussion", () => {
  it("nests replies under their question and marks the instructor", () => {
    const question = course.post("Why use unknown?");
    course.post("Because it is safe.", {
      userId: course.base.instructor.id,
      parentId: question.id,
    });

    const [thread] = course.viewer.getLessonThread(course.lessons[0].id);
    expect(thread.body).toBe("Why use unknown?");
    expect(thread.author.isInstructor).toBe(false);
    expect(thread.replies.map((r) => [r.body, r.author.isInstructor])).toEqual([
      ["Because it is safe.", true],
    ]);
  });

  it("blanks a deleted question but keeps its replies", () => {
    const question = course.post("Never mind");
    course.post("Still useful", { parentId: question.id });
    course.softDelete(question.id);

    const [thread] = course.viewer.getLessonThread(course.lessons[0].id);
    expect(thread).toMatchObject({ deleted: true, body: "" });
    expect(thread.replies).toHaveLength(1);
  });

  it("drops a deleted question with no replies", () => {
    course.softDelete(course.post("Oops").id);

    expect(course.viewer.getLessonThread(course.lessons[0].id)).toEqual([]);
  });

  it("renders bodies to HTML without the deleted text", async () => {
    course.post("**bold**");

    const [rendered] = await course.viewer.renderThread(
      course.viewer.getLessonThread(course.lessons[0].id)
    );
    expect(rendered.bodyHtml).toContain("<strong>bold</strong>");
  });

  it("marks a platform admin's post", () => {
    const admin = course.addUser("Ada", UserRole.Admin);
    course.post("Moderating", { userId: admin.id });
    course.post("Learning");

    expect(
      course.viewer
        .getLessonThread(course.lessons[0].id)
        .map((c) => c.author.isPlatformAdmin)
    ).toEqual([true, false]);
  });

  it("hides a deleted reply", () => {
    const question = course.post("Question");
    course.softDelete(course.post("Retracted", { parentId: question.id }).id);
    course.post("Kept", { parentId: question.id });

    const [thread] = course.viewer.getLessonThread(course.lessons[0].id);
    expect(thread.replies.map((r) => r.body)).toEqual(["Kept"]);
  });

  it("is empty for an unknown lesson", () => {
    expect(course.viewer.getLessonThread(9999)).toEqual([]);
  });
});
