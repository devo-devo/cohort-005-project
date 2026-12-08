import { describe, it, expect, beforeEach } from "vitest";
import * as schema from "~/db/schema";
import { QuestionType } from "~/db/schema";
import { setUpCourse } from "./fixtures";

let course: ReturnType<typeof setUpCourse>;
let quizId: number;
let questions: { id: number; right: number; wrong: number }[];

function addQuestion(position: number, questionType: QuestionType) {
  const question = course.db
    .insert(schema.quizQuestions)
    .values({ quizId, questionText: `Q${position}`, questionType, position })
    .returning()
    .get();
  const [right, wrong] = [true, false].map(
    (isCorrect) =>
      course.db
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

beforeEach(() => {
  course = setUpCourse();
  quizId = course.db
    .insert(schema.quizzes)
    .values({
      lessonId: course.lessons[0].id,
      title: "Check",
      passingScore: 0.7,
    })
    .returning()
    .get().id;
  questions = [
    addQuestion(1, QuestionType.MultipleChoice),
    addQuestion(2, QuestionType.TrueFalse),
  ];
});

describe("a lesson's quiz", () => {
  it("is found through its lesson, with questions and options", () => {
    const quiz = course.viewer.getQuizByLessonId(course.lessons[0].id);
    const full = course.viewer.getQuizWithQuestions(quiz?.id ?? -1);

    expect(
      full?.questions.map((q) => [q.questionText, q.options.length])
    ).toEqual([
      ["Q1", 2],
      ["Q2", 2],
    ]);
    expect(course.viewer.getQuizById(quizId)?.lessonId).toBe(
      course.lessons[0].id
    );
  });
});

describe("scoring an attempt", () => {
  const score = (answers: Record<number, number>) =>
    course.viewer.computeResult(course.base.user.id, quizId, answers);

  it("passes and grades a fully correct attempt", () => {
    const result = score({
      [questions[0].id]: questions[0].right,
      [questions[1].id]: questions[1].right,
    });

    expect(result).toMatchObject({
      score: 1,
      passed: true,
      grade: "A",
      totalCorrect: 2,
      totalQuestions: 2,
    });
  });

  it("fails a half-right attempt and reports each question", () => {
    const result = score({
      [questions[0].id]: questions[0].right,
      [questions[1].id]: questions[1].wrong,
    });

    expect(result).toMatchObject({ score: 0.5, passed: false, grade: "F" });
    expect(result?.questionResults[1]).toEqual({
      questionId: questions[1].id,
      correct: false,
      selectedOptionId: questions[1].wrong,
      correctOptionId: questions[1].right,
    });
  });

  it("counts an unanswered question as wrong", () => {
    const result = score({ [questions[0].id]: questions[0].right });

    expect(result?.questionResults[1]).toMatchObject({
      correct: false,
      selectedOptionId: null,
    });
  });

  it("keeps the best attempt", () => {
    score({ [questions[0].id]: questions[0].wrong });
    score({ [questions[0].id]: questions[0].right });

    expect(
      course.viewer.getBestAttempt(course.base.user.id, quizId)?.score
    ).toBe(0.5);
  });

  it("returns null for an unknown quiz", () => {
    expect(
      course.viewer.computeResult(course.base.user.id, 9999, {})
    ).toBeNull();
  });

  it("ignores an answer to a question of an unknown type", () => {
    const odd = addQuestion(3, "essay" as QuestionType);

    const result = score({ [odd.id]: odd.right });
    expect(result?.questionResults[2]).toMatchObject({
      correct: false,
      correctOptionId: null,
    });
  });
});

describe("grading", () => {
  // Ten questions, so k right answers score exactly k / 10.
  function scoreTenWithRight(right: number) {
    const ten = [
      ...questions,
      ...Array.from({ length: 8 }, (_, i) =>
        addQuestion(i + 3, QuestionType.TrueFalse)
      ),
    ];
    return course.viewer.computeResult(
      course.base.user.id,
      quizId,
      Object.fromEntries(
        ten.map((q, i) => [q.id, i < right ? q.right : q.wrong])
      )
    );
  }

  it.each([
    [9, "A", true],
    [8, "B", true],
    [7, "C", false],
    [6, "D", false],
    [5, "F", false],
  ])("gives %i out of 10 a %s (passed: %s)", (right, grade, passed) => {
    expect(scoreTenWithRight(right)).toMatchObject({ grade, passed });
  });

  it("scores a quiz with no questions as zero", () => {
    const empty = course.db
      .insert(schema.quizzes)
      .values({
        lessonId: course.lessons[1].id,
        title: "Empty",
        passingScore: 0.7,
      })
      .returning()
      .get();

    expect(
      course.viewer.computeResult(course.base.user.id, empty.id, {})
    ).toMatchObject({ score: 0, totalQuestions: 0 });
  });
});
