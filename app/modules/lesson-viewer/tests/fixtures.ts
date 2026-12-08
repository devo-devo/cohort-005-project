import { createTestDb, seedBaseData, type TestDb } from "~/test/setup";
import * as schema from "~/db/schema";
import { createLessonViewer } from "../index.server";

/** A test database with one course of two modules, and a viewer over it. */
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
  const addLesson = (moduleId: number, title: string, position: number) =>
    db
      .insert(schema.lessons)
      .values({ moduleId, title, position })
      .returning()
      .get();
  const lessons = [
    addLesson(basics.id, "Hello", 1),
    addLesson(basics.id, "Types", 2),
    addLesson(advanced.id, "Generics", 1),
  ];

  return {
    db,
    base,
    modules: { basics, advanced },
    lessons,
    viewer: createLessonViewer(db),
  };
}
