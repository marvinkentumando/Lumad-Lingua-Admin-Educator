import fs from 'node:fs';
import path from 'node:path';
import type { CollectionName, LumadDatabase } from '../src/types/lumad.ts';
import { createSeedDatabase } from './seedData.ts';

const BUNDLED_DB_PATH = path.resolve(process.cwd(), 'data', 'lumad-lingua-db.json');
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS ? '/tmp' : path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'lumad-lingua-db.json');

const ID_FIELD_MAP: Record<CollectionName, string> = {
  users: 'userId',
  classrooms: 'classId',
  learning_units: 'unitId',
  lessons: 'lessonId',
  learning_activities: 'activityId',
  vocabulary: 'wordId',
  achievements: 'achievementId',
  user_progress: 'userId',
};

function ensureDataFile(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    if (IS_SERVERLESS && fs.existsSync(BUNDLED_DB_PATH)) {
      fs.copyFileSync(BUNDLED_DB_PATH, DB_PATH);
      return;
    }
    const initial = createSeedDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf8');
  }
}

export function readDatabase(): LumadDatabase {
  ensureDataFile();
  const raw = fs.readFileSync(DB_PATH, 'utf8');
  const parsed = JSON.parse(raw) as Partial<LumadDatabase>;
  const fallback = createSeedDatabase();
  return {
    users: Array.isArray(parsed.users) ? parsed.users : fallback.users,
    classrooms: Array.isArray(parsed.classrooms) ? parsed.classrooms : fallback.classrooms,
    learning_units: Array.isArray(parsed.learning_units) ? parsed.learning_units : fallback.learning_units,
    lessons: Array.isArray(parsed.lessons) ? parsed.lessons : fallback.lessons,
    learning_activities: Array.isArray(parsed.learning_activities)
      ? parsed.learning_activities
      : fallback.learning_activities,
    vocabulary: Array.isArray(parsed.vocabulary) ? parsed.vocabulary : fallback.vocabulary,
    achievements: Array.isArray(parsed.achievements) ? parsed.achievements : fallback.achievements,
    user_progress: Array.isArray(parsed.user_progress) ? parsed.user_progress : fallback.user_progress,
  };
}

export function writeDatabase(db: LumadDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function resetDatabase(): LumadDatabase {
  const seed = createSeedDatabase();
  writeDatabase(seed);
  return seed;
}

export function isValidCollection(name: string): name is CollectionName {
  return name in ID_FIELD_MAP;
}

export function getIdField(collection: CollectionName): string {
  return ID_FIELD_MAP[collection];
}

export function createDocument(collection: CollectionName, payload: Record<string, unknown>): Record<string, unknown> {
  const db = readDatabase();
  const idField = getIdField(collection);
  const rawId = typeof payload[idField] === 'string' ? payload[idField].trim() : '';
  const id = rawId || `${collection.slice(0, 4)}_${Date.now().toString(36)}`;
  const list = db[collection] as unknown as Record<string, unknown>[];

  if (list.some((item) => item[idField] === id)) {
    throw new Error(`A document with ${idField} "${id}" already exists in ${collection}.`);
  }

  if (collection === 'lessons') {
    const unitId = String(payload.unitId ?? '').trim();
    if (!db.learning_units.some((u) => u.unitId === unitId)) {
      throw new Error(`Parent learning unit "${unitId}" does not exist.`);
    }
  } else if (collection === 'learning_activities') {
    const lessonId = String(payload.lessonId ?? '').trim();
    if (!db.lessons.some((l) => l.lessonId === lessonId)) {
      throw new Error(`Parent lesson "${lessonId}" does not exist.`);
    }
  }

  const record = { ...payload, [idField]: id };
  list.push(record);

  if (collection === 'users') {
    const hasProgress = db.user_progress.some((p) => p.userId === id);
    if (!hasProgress) {
      db.user_progress.push({
        userId: id,
        lessonStars: {},
        completedLessonIds: [],
        totalLessonsCompleted: 0,
        overallMasteryPercentage: 0,
      });
    }
  }

  writeDatabase(db);
  return record;
}

export function updateDocument(
  collection: CollectionName,
  id: string,
  payload: Record<string, unknown>
): Record<string, unknown> {
  const db = readDatabase();
  const idField = getIdField(collection);
  const list = db[collection] as unknown as Record<string, unknown>[];
  const index = list.findIndex((item) => item[idField] === id);

  if (index === -1) {
    throw new Error(`Document "${id}" was not found in ${collection}.`);
  }

  const updated = { ...list[index], ...payload, [idField]: id };

  if (collection === 'lessons') {
    const unitId = String(updated.unitId ?? '').trim();
    if (!db.learning_units.some((u) => u.unitId === unitId)) {
      throw new Error(`Parent learning unit "${unitId}" does not exist.`);
    }
  } else if (collection === 'learning_activities') {
    const lessonId = String(updated.lessonId ?? '').trim();
    if (!db.lessons.some((l) => l.lessonId === lessonId)) {
      throw new Error(`Parent lesson "${lessonId}" does not exist.`);
    }
  }

  list[index] = updated;
  writeDatabase(db);
  return updated;
}

function cleanupDeletedLessonReferences(db: LumadDatabase, removedLessonIds: Set<string>): void {
  const totalLessons = db.lessons.length;
  db.user_progress = db.user_progress.map((prog) => {
    const nextCompleted = prog.completedLessonIds.filter((lid) => !removedLessonIds.has(lid));
    const nextStars: Record<string, number> = {};
    for (const [lid, stars] of Object.entries(prog.lessonStars)) {
      if (!removedLessonIds.has(lid)) {
        nextStars[lid] = stars;
      }
    }
    const nextTotalCompleted = nextCompleted.length;
    const nextMastery =
      totalLessons > 0 ? Math.min(100, Math.round((nextTotalCompleted / totalLessons) * 100)) : 0;
    return {
      ...prog,
      completedLessonIds: nextCompleted,
      lessonStars: nextStars,
      totalLessonsCompleted: nextTotalCompleted,
      overallMasteryPercentage: nextMastery,
    };
  });

  db.users = db.users.map((user) => ({
    ...user,
    currentLessonId: removedLessonIds.has(user.currentLessonId) ? '' : user.currentLessonId,
  }));
}

export function deleteDocument(collection: CollectionName, id: string): { deletedId: string; cascaded: number } {
  const db = readDatabase();
  const idField = getIdField(collection);
  const list = db[collection] as unknown as Record<string, unknown>[];
  const index = list.findIndex((item) => item[idField] === id);

  if (index === -1) {
    throw new Error(`Document "${id}" was not found in ${collection}.`);
  }

  list.splice(index, 1);
  let cascaded = 0;

  if (collection === 'users') {
    const before = db.user_progress.length;
    db.user_progress = db.user_progress.filter((p) => p.userId !== id);
    cascaded += before - db.user_progress.length;

    db.classrooms = db.classrooms.map((c) => ({
      ...c,
      studentIds: c.studentIds.filter((sid) => sid !== id),
    }));
  } else if (collection === 'learning_units') {
    const removedLessonIds = new Set(db.lessons.filter((l) => l.unitId === id).map((l) => l.lessonId));
    const beforeLessons = db.lessons.length;
    db.lessons = db.lessons.filter((l) => l.unitId !== id);
    cascaded += beforeLessons - db.lessons.length;

    const beforeActs = db.learning_activities.length;
    db.learning_activities = db.learning_activities.filter((a) => !removedLessonIds.has(a.lessonId));
    cascaded += beforeActs - db.learning_activities.length;

    db.users = db.users.map((user) => ({
      ...user,
      currentUnitId: user.currentUnitId === id ? '' : user.currentUnitId,
    }));
    db.classrooms = db.classrooms.map((c) => ({
      ...c,
      assignedUnitIds: c.assignedUnitIds.filter((uid) => uid !== id),
    }));
    cleanupDeletedLessonReferences(db, removedLessonIds);
  } else if (collection === 'lessons') {
    const beforeActs = db.learning_activities.length;
    db.learning_activities = db.learning_activities.filter((a) => a.lessonId !== id);
    cascaded += beforeActs - db.learning_activities.length;

    cleanupDeletedLessonReferences(db, new Set([id]));
  }

  writeDatabase(db);
  return { deletedId: id, cascaded };
}
