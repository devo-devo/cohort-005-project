import { db } from "~/db";
import {
  flattenCourseLessons,
  getCourseWithDetails,
  getLessonById,
  getModuleById,
  getUserById,
} from "./lib/course";
import type { Db } from "./lib/db";
import {
  calculateWatchProgress,
  getLastWatchPosition,
  getLessonProgress,
  getLessonProgressForCourse,
  markLessonComplete,
  markLessonInProgress,
} from "./lib/progress";
import {
  computeResult,
  getBestAttempt,
  getQuizById,
  getQuizByLessonId,
  getQuizWithQuestions,
} from "./lib/quiz";
import { getCommentById, getLessonThread, renderThread } from "./lib/thread";

export type { ThreadComment } from "./lib/thread";
export { flattenCourseLessons };

/**
 * The data behind a Student's lesson page, bound to a database. The app uses
 * `lessonViewer`, which reads the app database; tests build their own against
 * a test database.
 */
export function createLessonViewer(database: Db) {
  return {
    getCourseWithDetails: (courseId: number) =>
      getCourseWithDetails(database, courseId),
    getLessonById: (lessonId: number) => getLessonById(database, lessonId),
    getModuleById: (moduleId: number) => getModuleById(database, moduleId),
    getUserById: (userId: number) => getUserById(database, userId),

    getLessonProgress: (userId: number, lessonId: number) =>
      getLessonProgress(database, userId, lessonId),
    getLessonProgressForCourse: (userId: number, courseId: number) =>
      getLessonProgressForCourse(database, userId, courseId),
    markLessonComplete: (userId: number, lessonId: number, completedAt: Date) =>
      markLessonComplete(database, { userId, lessonId, completedAt }),
    /** Leaves a completed lesson completed. */
    markLessonInProgress: (userId: number, lessonId: number) =>
      markLessonInProgress(database, userId, lessonId),
    getLastWatchPosition: (userId: number, lessonId: number) =>
      getLastWatchPosition(database, userId, lessonId),
    calculateWatchProgress: (
      userId: number,
      lessonId: number,
      videoDurationSeconds: number
    ) =>
      calculateWatchProgress(
        database,
        { userId, lessonId },
        videoDurationSeconds
      ),

    getCommentById: (commentId: number) => getCommentById(database, commentId),
    /** Top-level comments with their replies, oldest first. */
    getLessonThread: (lessonId: number) => getLessonThread(database, lessonId),
    renderThread,

    getQuizById: (quizId: number) => getQuizById(database, quizId),
    getQuizByLessonId: (lessonId: number) =>
      getQuizByLessonId(database, lessonId),
    getQuizWithQuestions: (quizId: number) =>
      getQuizWithQuestions(database, quizId),
    getBestAttempt: (userId: number, quizId: number) =>
      getBestAttempt(database, userId, quizId),
    /** Scores the answers and records the attempt; null if scoring fails. */
    computeResult: (
      userId: number,
      quizId: number,
      selectedAnswers: Record<number, number>
    ) => computeResult(database, { userId, quizId }, selectedAnswers),
  };
}

// Pure so a route importing this only for its loader doesn't pull the
// database into the client bundle (see `~/db`).
export const lessonViewer = /* @__PURE__ */ createLessonViewer(db);
