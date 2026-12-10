import { and, desc, eq, inArray } from "drizzle-orm";
import {
  quizzes,
  quizQuestions,
  quizOptions,
  quizAttempts,
  quizAnswers,
  QuestionType,
} from "~/db/schema";
import type { Db } from "./db";

type QuizOption = typeof quizOptions.$inferSelect;

/** One query for every question's options, grouped by question id. */
function getOptionsForQuestions(database: Db, questionIds: number[]) {
  const byQuestion = new Map<number, QuizOption[]>();
  if (questionIds.length === 0) return byQuestion;

  const rows = database
    .select()
    .from(quizOptions)
    .where(inArray(quizOptions.questionId, questionIds))
    .all();

  for (const row of rows) {
    const options = byQuestion.get(row.questionId);
    if (options) {
      options.push(row);
    } else {
      byQuestion.set(row.questionId, [row]);
    }
  }

  return byQuestion;
}

export function getQuizByLessonId(database: Db, lessonId: number) {
  return database
    .select()
    .from(quizzes)
    .where(eq(quizzes.lessonId, lessonId))
    .get();
}

export function getQuizWithQuestions(database: Db, quizId: number) {
  const quiz = database
    .select()
    .from(quizzes)
    .where(eq(quizzes.id, quizId))
    .get();
  if (!quiz) return null;

  const questions = database
    .select()
    .from(quizQuestions)
    .where(eq(quizQuestions.quizId, quizId))
    .orderBy(quizQuestions.position)
    .all();

  const optionsByQuestion = getOptionsForQuestions(
    database,
    questions.map((question) => question.id)
  );

  return {
    ...quiz,
    questions: questions.map((question) => ({
      ...question,
      options: optionsByQuestion.get(question.id) ?? [],
    })),
  };
}

export function getBestAttempt(database: Db, userId: number, quizId: number) {
  return database
    .select()
    .from(quizAttempts)
    .where(
      and(eq(quizAttempts.userId, userId), eq(quizAttempts.quizId, quizId))
    )
    .orderBy(desc(quizAttempts.score))
    .limit(1)
    .get();
}

function calculateGrade(score: number): string {
  if (score >= 0.9) return "A";
  if (score >= 0.8) return "B";
  if (score >= 0.7) return "C";
  if (score >= 0.6) return "D";
  return "F";
}

type QuestionResult = {
  questionId: number;
  correct: boolean;
  selectedOptionId: number | null;
  correctOptionId: number | null;
};

export function computeResult(
  database: Db,
  { userId, quizId }: { userId: number; quizId: number },
  selectedAnswers: Record<number, number>
) {
  try {
    const quiz = database
      .select()
      .from(quizzes)
      .where(eq(quizzes.id, quizId))
      .get();
    if (!quiz) {
      console.error("quiz not found");
      return null;
    }

    const questions = database
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, quizId))
      .orderBy(quizQuestions.position)
      .all();

    const optionsByQuestion = getOptionsForQuestions(
      database,
      questions.map((q) => q.id)
    );

    let correct = 0;
    const total = questions.length;
    const questionResults: QuestionResult[] = [];

    for (const q of questions) {
      const selected = selectedAnswers[q.id];

      if (!selected) {
        questionResults.push({
          questionId: q.id,
          correct: false,
          selectedOptionId: null,
          correctOptionId: null,
        });
        continue;
      }

      // An unknown question type has no correct option, so its answer is wrong.
      const knowsType =
        q.questionType === QuestionType.MultipleChoice ||
        q.questionType === QuestionType.TrueFalse;
      const options = optionsByQuestion.get(q.id) ?? [];
      const correctOptionId = knowsType
        ? (options.find((o) => o.isCorrect === true)?.id ?? null)
        : null;

      const isCorrect = selected === correctOptionId;
      if (isCorrect) correct++;

      questionResults.push({
        questionId: q.id,
        correct: isCorrect,
        selectedOptionId: selected,
        correctOptionId,
      });
    }

    const scoreValue = total > 0 ? correct / total : 0;
    const passed = scoreValue > 0.7;
    const grade = calculateGrade(scoreValue);

    // The attempt and its answers must both land, or neither: an attempt
    // without its answers is a result nothing can explain.
    const attempt = database.transaction((tx) => {
      const attempt = tx
        .insert(quizAttempts)
        .values({
          userId,
          quizId,
          score: scoreValue,
          passed,
        })
        .returning()
        .get();

      const answers = questionResults.flatMap((result) =>
        result.selectedOptionId === null
          ? []
          : [
              {
                attemptId: attempt.id,
                questionId: result.questionId,
                selectedOptionId: result.selectedOptionId,
              },
            ]
      );
      if (answers.length > 0) {
        tx.insert(quizAnswers).values(answers).run();
      }

      return attempt;
    });

    return {
      attemptId: attempt.id,
      score: scoreValue,
      passed,
      grade,
      totalCorrect: correct,
      totalQuestions: total,
      questionResults,
    };
  } catch (error) {
    console.error(error);
    return null;
  }
}

export function getQuizById(database: Db, quizId: number) {
  return database.select().from(quizzes).where(eq(quizzes.id, quizId)).get();
}
