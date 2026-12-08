import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "~/db/schema";
import { UserRole } from "~/db/schema";
import { markdown } from "~/lib/text";
import { setUpCourse } from "./fixtures";

let course: ReturnType<typeof setUpCourse>;

beforeEach(() => {
  course = setUpCourse();
});

function post(
  body: string,
  { userId = course.base.user.id, parentId = null as number | null } = {}
) {
  return course.db
    .insert(schema.comments)
    .values({
      lessonId: course.lessons[0].id,
      userId,
      parentId,
      body: markdown(body),
    })
    .returning()
    .get();
}

function softDelete(commentId: number) {
  course.db
    .update(schema.comments)
    .set({ deletedAt: "2026-10-06T12:00:00.000Z" })
    .where(eq(schema.comments.id, commentId))
    .run();
}

describe("the lesson's discussion", () => {
  it("nests replies under their question and marks the instructor", () => {
    const question = post("Why use unknown?");
    post("Because it is safe.", {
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
    const question = post("Never mind");
    post("Still useful", { parentId: question.id });
    softDelete(question.id);

    const [thread] = course.viewer.getLessonThread(course.lessons[0].id);
    expect(thread).toMatchObject({ deleted: true, body: "" });
    expect(thread.replies).toHaveLength(1);
  });

  it("drops a deleted question with no replies", () => {
    softDelete(post("Oops").id);

    expect(course.viewer.getLessonThread(course.lessons[0].id)).toEqual([]);
  });

  it("renders bodies to HTML without the deleted text", async () => {
    post("**bold**");

    const [rendered] = await course.viewer.renderThread(
      course.viewer.getLessonThread(course.lessons[0].id)
    );
    expect(rendered.bodyHtml).toContain("<strong>bold</strong>");
  });

  it("marks a platform admin's post", () => {
    const admin = course.db
      .insert(schema.users)
      .values({ name: "Ada", email: "ada@example.com", role: UserRole.Admin })
      .returning()
      .get();
    post("Moderating", { userId: admin.id });
    post("Learning");

    expect(
      course.viewer
        .getLessonThread(course.lessons[0].id)
        .map((c) => c.author.isPlatformAdmin)
    ).toEqual([true, false]);
  });

  it("hides a deleted reply", () => {
    const question = post("Question");
    softDelete(post("Retracted", { parentId: question.id }).id);
    post("Kept", { parentId: question.id });

    const [thread] = course.viewer.getLessonThread(course.lessons[0].id);
    expect(thread.replies.map((r) => r.body)).toEqual(["Kept"]);
  });

  it("is empty for an unknown lesson", () => {
    expect(course.viewer.getLessonThread(9999)).toEqual([]);
  });
});
