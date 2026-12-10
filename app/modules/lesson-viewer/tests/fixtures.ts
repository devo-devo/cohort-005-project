import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData, type TestDb } from "~/test/setup";
import * as schema from "~/db/schema";
import { QuestionType, UserRole } from "~/db/schema";
import { markdown } from "~/lib/text";
import { createLessonViewer } from "../index.server";

/**
 * Fixtures for the lesson viewer.
 *
 * The viewer only reads courses, modules, lessons, quizzes and comments; no
 * service in this module writes them. So the rows go in directly, as in the
 * instructor-analytics fixtures, and stay in this one file so a schema change
 * touches a single block.
 */
export function setUpCourse() {
  const db: TestDb = createTestDb();
  const base = seedBaseData(db);

  const [basics, advanced] = ["Basics", "Advanced"].map((title, i) =>
    db
      .insert(schema.modules)
      .values({ courseId: base.course.id, title, position: i + 1 })
      .returning()
      .get()
  );

  function addLesson(moduleId: number, title: string, position: number) {
    return db
      .insert(schema.lessons)
      .values({ moduleId, title, position })
      .returning()
      .get();
  }

  const lessons = [
    addLesson(basics.id, "Hello", 1),
    addLesson(basics.id, "Types", 2),
    addLesson(advanced.id, "Generics", 1),
  ];

  function addCourse(slug: string) {
    return db
      .insert(schema.courses)
      .values({
        title: slug,
        slug,
        description: slug,
        salesCopy: markdown(slug),
        instructorId: base.instructor.id,
        categoryId: base.category.id,
        status: schema.CourseStatus.Published,
      })
      .returning()
      .get();
  }

  function addModule(courseId: number, title: string, position: number) {
    return db
      .insert(schema.modules)
      .values({ courseId, title, position })
      .returning()
      .get();
  }

  function addQuiz(lessonId: number, title = "Check", passingScore = 0.7) {
    return db
      .insert(schema.quizzes)
      .values({ lessonId, title, passingScore })
      .returning()
      .get();
  }

  function addQuestion(
    quizId: number,
    position: number,
    questionType: QuestionType
  ) {
    const question = db
      .insert(schema.quizQuestions)
      .values({ quizId, questionText: `Q${position}`, questionType, position })
      .returning()
      .get();
    const [right, wrong] = [true, false].map(
      (isCorrect) =>
        db
          .insert(schema.quizOptions)
          .values({
            questionId: question.id,
            optionText: String(isCorrect),
            isCorrect,
          })
          .returning()
          .get().id
    );
    return { id: question.id, right, wrong };
  }

  function addEmptyQuestion(
    quizId: number,
    position: number,
    questionType: QuestionType
  ) {
    return db
      .insert(schema.quizQuestions)
      .values({ quizId, questionText: `Q${position}`, questionType, position })
      .returning()
      .get();
  }

  function addUser(name: string, role = UserRole.Student) {
    return db
      .insert(schema.users)
      .values({
        name,
        email: `${name.toLowerCase().replaceAll(" ", ".")}@example.com`,
        role,
      })
      .returning()
      .get();
  }

  function post(
    body: string,
    {
      lessonId = lessons[0].id,
      userId = base.user.id,
      parentId = null as number | null,
    } = {}
  ) {
    return db
      .insert(schema.comments)
      .values({ lessonId, userId, parentId, body: markdown(body) })
      .returning()
      .get();
  }

  function softDelete(commentId: number) {
    db.update(schema.comments)
      .set({ deletedAt: "2026-10-06T12:00:00.000Z" })
      .where(eq(schema.comments.id, commentId))
      .run();
  }

  function watch(
    positionSeconds: number,
    createdAt: string,
    lessonId = lessons[0].id
  ) {
    db.insert(schema.videoWatchEvents)
      .values({
        userId: base.user.id,
        lessonId,
        eventType: "progress",
        positionSeconds,
        createdAt,
      })
      .run();
  }

  function answersFor(attemptId: number) {
    return db
      .select()
      .from(schema.quizAnswers)
      .where(eq(schema.quizAnswers.attemptId, attemptId))
      .all();
  }

  return {
    db,
    base,
    modules: { basics, advanced },
    lessons,
    viewer: createLessonViewer(db),
    addCourse,
    addModule,
    addLesson,
    addQuiz,
    addQuestion,
    addEmptyQuestion,
    addUser,
    post,
    softDelete,
    watch,
    answersFor,
  };
}
