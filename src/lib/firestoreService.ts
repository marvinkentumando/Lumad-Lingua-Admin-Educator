import type { User } from 'firebase/auth';
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import type { LearnerLookupResult } from './educatorLearnerHelpers';
import type {
  ActivityType,
  AdminRecord,
  AdminRole,
  AppNotification,
  AppSettings,
  AudioRecordingMetadata,
  AuditActionType,
  AuditLogEntry,
  Classroom,
  CollectionName,
  LearnerUser,
  LearningActivity,
  LearningUnit,
  Lesson,
  LessonFlashcard,
  LumadDatabase,
  NotificationCategory,
  PronunciationAlgorithm,
  PronunciationAttemptRecord,
  PronunciationCalibrationEntry,
  QuizAttemptRecord,
  SentimentAnalysisModel,
  SentimentDataset,
  SentimentLog,
  UserProgress,
  VocabularyAudioReference,
  VocabularyEntry,
  VocabularyExample,
} from '../types/lumad';
import {
  normalizeVocabularyAudioRefs,
  syncVocabularyPrimaryAudio,
  toAudioMetadataDocId,
} from './audioHelpers';
import { auth, db } from './firebase';
import {
  clearCachedVocabulary,
  readCachedVocabularyWithMeta,
  touchCachedVocabulary,
  writeCachedVocabulary,
} from './vocabularyCache';
import {
  fetchSupabaseSentimentLogs,
  logSupabaseSentimentResult,
  fetchSupabaseSentimentDatasets,
  saveSupabaseSentimentDataset,
} from './supabaseClient';
import { sanitizeCustomBenchmarkList } from './customBenchmarks';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const ADMIN_EMAILS = new Set(['marvinkentumando@gmail.com', 'marvintumando15@gmail.com']);
const ROLE_CACHE_KEY = 'lumad_admin_role_cache_v1';

export function clearAdminRoleCache(uid?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (uid) {
      localStorage.removeItem(`${ROLE_CACHE_KEY}_${uid}`);
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(ROLE_CACHE_KEY)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // Ignore cache clear errors
  }
}

function isTransientFirestoreError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return (
    code.includes('unavailable') ||
    code.includes('resource-exhausted') ||
    code.includes('deadline-exceeded') ||
    msg.includes('unavailable') ||
    msg.includes('quota') ||
    msg.includes('offline') ||
    msg.includes('network')
  );
}

export async function resolveAdminRole(user: User | null): Promise<AdminRole> {
  if (!user) return 'learner';

  const emailLower = user.email ? user.email.toLowerCase() : '';
  const isVerifiedBootstrapAdmin =
    Boolean(emailLower) && ADMIN_EMAILS.has(emailLower) && user.emailVerified === true;

  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    if (adminSnap.exists()) {
      const data = adminSnap.data();
      if (data?.status === 'suspended') {
        clearAdminRoleCache(user.uid);
        return 'learner';
      }
      const roleVal = data?.role;
      let resolved: AdminRole = 'learner';
      if (roleVal === 'admin' || roleVal === 'superAdmin' || roleVal === 'contentAdmin') {
        resolved = 'admin';
      } else if (roleVal === 'educator') {
        resolved = 'educator';
      } else if (roleVal === 'learner') {
        resolved = 'learner';
      } else if (isVerifiedBootstrapAdmin) {
        resolved = 'admin';
      }

      if (typeof window !== 'undefined' && emailLower) {
        try {
          localStorage.setItem(
            `${ROLE_CACHE_KEY}_${user.uid}`,
            JSON.stringify({ role: resolved, timestamp: Date.now() })
          );
        } catch {
          // Ignore write error
        }
      }
      return resolved;
    }

    if (isVerifiedBootstrapAdmin) {
      return 'admin';
    }

    clearAdminRoleCache(user.uid);
    return 'learner';
  } catch (err: unknown) {
    if (isVerifiedBootstrapAdmin && isTransientFirestoreError(err)) {
      return 'admin';
    }
    if (isTransientFirestoreError(err) && typeof window !== 'undefined' && emailLower) {
      try {
        const cached = localStorage.getItem(`${ROLE_CACHE_KEY}_${user.uid}`);
        if (cached) {
          const parsed = JSON.parse(cached) as { role: AdminRole; timestamp: number };
          if (Date.now() - parsed.timestamp < 24 * 60 * 60 * 1000) {
            console.warn('Admin role lookup deferred to short-lived cache (transient Firestore error):', (err as Error)?.message);
            return parsed.role;
          }
        }
      } catch {
        // Ignore cache read error
      }
    }
    if (isVerifiedBootstrapAdmin) {
      return 'admin';
    }
    return 'learner';
  }
}

export async function isCurrentUserSuspended(uid: string): Promise<boolean> {
  if (!uid) return false;
  try {
    const [adminSnap, userSnap] = await Promise.all([
      getDoc(doc(db, 'admins', uid)).catch(() => null),
      getDoc(doc(db, 'users', uid)).catch(() => null),
    ]);
    if (adminSnap?.exists() && adminSnap.data()?.status === 'suspended') {
      return true;
    }
    if (userSnap?.exists() && userSnap.data()?.status === 'suspended') {
      return true;
    }
  } catch {
    // Non-blocking on transient errors
  }
  return false;
}

export async function ensureAdminBootstrap(user: User | null): Promise<void> {
  if (
    !user ||
    !user.email ||
    user.emailVerified !== true ||
    !ADMIN_EMAILS.has(user.email.toLowerCase())
  ) {
    return;
  }
  try {
    const ref = doc(db, 'admins', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(
        ref,
        {
          role: 'admin',
          email: user.email,
          status: 'active',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch {
    // Non-blocking if Firestore rules restrict creating admins/{uid}
  }
}

const VALID_ACTIVITY_TYPES = new Set<ActivityType>([
  'multipleChoice',
  'listeningExercise',
  'wordArrangement',
  'wordMatching',
  'pronunciationPractice',
]);

function normalizeString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

function normalizeNumber(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeStringArray(val: unknown): string[] {
  return Array.isArray(val) ? val.map((item) => String(item)) : [];
}

function mapUserDoc(id: string, data: DocumentData): LearnerUser {
  const nameCandidate = [data.name, data.displayName, data.fullName, data.username]
    .find((v) => typeof v === 'string' && v.trim().length > 0);
  const emailCandidate = [data.email, data.userEmail]
    .find((v) => typeof v === 'string' && v.trim().length > 0);
  return {
    userId: id,
    name: typeof nameCandidate === 'string' ? nameCandidate.trim() : 'Unnamed User',
    email: typeof emailCandidate === 'string' ? emailCandidate.trim() : '',
    totalXp: normalizeNumber(data.totalXp ?? data.xp, 0),
    level: normalizeNumber(data.level, 1),
    streakDays: normalizeNumber(data.streakDays ?? data.streak, 0),
    currentUnitId: normalizeString(data.currentUnitId),
    currentLessonId: normalizeString(data.currentLessonId),
    status: data.status === 'suspended' ? 'suspended' : 'active',
    mustChangePassword: data.mustChangePassword === true,
    tempPasswordExpiresAt:
      typeof data.tempPasswordExpiresAt === 'string' ? data.tempPasswordExpiresAt : undefined,
  };
}

function mapUnitDoc(id: string, data: DocumentData): LearningUnit {
  return {
    unitId: id,
    unitNumber: normalizeNumber(data.unitNumber, 1),
    title: normalizeString(data.title),
    description: normalizeString(data.description),
    category: normalizeString(data.category, 'General'),
    isUnlocked: Boolean(data.isUnlocked),
  };
}

function normalizeLessonFlashcards(raw: unknown): LessonFlashcard[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const result: LessonFlashcard[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const mansaka = normalizeString(rec.mansaka).trim();
    const english = normalizeString(rec.english).trim();
    if (!mansaka && !english) continue;
    const id = normalizeString(rec.id).trim() || `fc_${i + 1}`;
    const card: LessonFlashcard = { id, mansaka, english };
    const pronunciation = normalizeString(rec.pronunciation).trim();
    const partOfSpeech = normalizeString(rec.partOfSpeech).trim();
    const exampleMansaka = normalizeString(rec.exampleMansaka).trim();
    const exampleEnglish = normalizeString(rec.exampleEnglish).trim();
    const audioPath = normalizeString(rec.audioPath).trim();
    const vocabularyWordId = normalizeString(rec.vocabularyWordId).trim();
    if (pronunciation) card.pronunciation = pronunciation;
    if (partOfSpeech) card.partOfSpeech = partOfSpeech;
    if (exampleMansaka) card.exampleMansaka = exampleMansaka;
    if (exampleEnglish) card.exampleEnglish = exampleEnglish;
    if (audioPath) card.audioPath = audioPath;
    if (vocabularyWordId) card.vocabularyWordId = vocabularyWordId;
    result.push(card);
  }
  return result;
}

function mapLessonDoc(id: string, data: DocumentData): Lesson {
  const flashcards = normalizeLessonFlashcards(data.flashcards);
  return {
    lessonId: id,
    unitId: normalizeString(data.unitId),
    title: normalizeString(data.title),
    description: normalizeString(data.description),
    lessonOrder: normalizeNumber(data.lessonOrder, 1),
    xpReward: normalizeNumber(data.xpReward, 0),
    ...(flashcards !== undefined ? { flashcards } : {}),
  };
}

function normalizeActivityType(val: unknown): ActivityType {
  const raw = normalizeString(val, 'multipleChoice').trim();
  if (VALID_ACTIVITY_TYPES.has(raw as ActivityType)) {
    return raw as ActivityType;
  }
  const normalized = raw.toLowerCase().replace(/[\s_-]+/g, '');
  if (normalized === 'multiplechoice') return 'multipleChoice';
  if (normalized === 'listeningexercise') return 'listeningExercise';
  if (normalized === 'wordarrangement') return 'wordArrangement';
  if (normalized === 'wordmatching') return 'wordMatching';
  if (normalized === 'pronunciationpractice') return 'pronunciationPractice';
  return 'multipleChoice';
}

function mapActivityDoc(id: string, data: DocumentData): LearningActivity {
  return {
    activityId: id,
    lessonId: normalizeString(data.lessonId),
    ...(typeof data.activityOrder === 'number' && Number.isFinite(data.activityOrder)
      ? { activityOrder: data.activityOrder }
      : {}),
    type: normalizeActivityType(data.type),
    questionText: normalizeString(data.questionText),
    options: normalizeStringArray(data.options),
    correctOptionIndex: normalizeNumber(data.correctOptionIndex, 0),
    correctArrangement: normalizeStringArray(data.correctArrangement),
    targetMansaka: normalizeString(data.targetMansaka),
    audioAssetPath: normalizeString(data.audioAssetPath),
    xpReward: normalizeNumber(data.xpReward, 0),
  };
}

const VOCAB_HEADWORD_KEYS = [
  'headword',
  'mansakaWord',
  'mansaka_word',
  'word',
  'term',
  'mansaka',
  'title',
];

const VOCAB_TRANSLATION_KEYS = [
  'translation',
  'englishTranslation',
  'english_translation',
  'english',
  'meaning',
  'definition',
  'gloss',
];

const VOCAB_PRONUNCIATION_KEYS = [
  'pronunciation',
  'phonetic',
  'phoneticGuide',
  'phonetic_guide',
  'ipa',
  'syllabification',
  'syllables',
];

const VOCAB_POS_KEYS = [
  'partOfSpeech',
  'part_of_speech',
  'pos',
  'lexicalCategory',
  'lexical_category',
  'grammar',
];

const VOCAB_CATEGORY_KEYS = [
  'category',
  'topic',
  'domain',
  'semanticDomain',
  'semantic_domain',
  'theme',
];

const VOCAB_EXAMPLE_MANSAKA_KEYS = [
  'exampleSentenceMansaka',
  'example_sentence_mansaka',
  'exampleMansaka',
  'example_mansaka',
  'exampleSentence',
  'example_sentence',
  'example',
  'sampleSentence',
  'sample_sentence',
];

const VOCAB_EXAMPLE_ENGLISH_KEYS = [
  'exampleSentenceEnglish',
  'example_sentence_english',
  'exampleEnglish',
  'example_english',
  'exampleTranslation',
  'example_translation',
  'sampleTranslation',
  'sample_translation',
];

const VOCAB_AUDIO_KEYS = [
  'audioUrl',
  'audio_url',
  'audioAssetPath',
  'audio_asset_path',
  'audioPath',
  'audio_path',
  'audio',
];

const VOCAB_NOTES_KEYS = [
  'notes',
  'note',
  'culturalNote',
  'cultural_note',
  'usageNote',
  'usage_note',
  'etymology',
  'description',
];

const KNOWN_VOCAB_KEYS = new Set([
  ...VOCAB_HEADWORD_KEYS,
  ...VOCAB_TRANSLATION_KEYS,
  ...VOCAB_PRONUNCIATION_KEYS,
  ...VOCAB_POS_KEYS,
  ...VOCAB_CATEGORY_KEYS,
  ...VOCAB_EXAMPLE_MANSAKA_KEYS,
  ...VOCAB_EXAMPLE_ENGLISH_KEYS,
  ...VOCAB_AUDIO_KEYS,
  ...VOCAB_NOTES_KEYS,
  'translations',
  'meanings',
  'examples',
  'audioRecordings',
  'audio_recordings',
]);

function pickFirstString(data: DocumentData, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const val = data[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    if (Array.isArray(val) && val.length > 0) {
      const joined = val
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .join(', ');
      if (joined) return joined;
    }
  }
  return fallback;
}

function normalizeVocabularyExamples(
  rawExamples: unknown,
  primaryMansaka = '',
  primaryEnglish = ''
): VocabularyExample[] {
  const result: VocabularyExample[] = [];
  const seen = new Set<string>();

  const pushPair = (mansakaRaw: string, englishRaw: string) => {
    const mansaka = mansakaRaw.trim();
    const english = englishRaw.trim();
    if (!mansaka && !english) return;
    const key = `${mansaka.toLowerCase()}:::${english.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ mansaka, english });
  };

  pushPair(primaryMansaka, primaryEnglish);

  if (Array.isArray(rawExamples)) {
    for (const item of rawExamples) {
      if (typeof item === 'string') {
        pushPair(item, '');
      } else if (item && typeof item === 'object') {
        const exObj = item as Record<string, unknown>;
        const m =
          normalizeString(exObj.mansaka) ||
          normalizeString(exObj.mansakaWord) ||
          normalizeString(exObj.headword) ||
          normalizeString(exObj.sentence) ||
          normalizeString(exObj.text);
        const e =
          normalizeString(exObj.english) ||
          normalizeString(exObj.englishTranslation) ||
          normalizeString(exObj.translation) ||
          normalizeString(exObj.meaning);
        pushPair(m, e);
      }
    }
  }

  return result;
}

function mapVocabularyDoc(id: string, data: DocumentData): VocabularyEntry {
  const mansakaWord = pickFirstString(data, VOCAB_HEADWORD_KEYS);

  let englishTranslation = pickFirstString(data, VOCAB_TRANSLATION_KEYS);
  if (!englishTranslation && data.translations && typeof data.translations === 'object') {
    const tr = data.translations as Record<string, unknown>;
    englishTranslation =
      normalizeString(tr.en) || normalizeString(tr.english) || normalizeString(tr.eng);
  }
  if (!englishTranslation && Array.isArray(data.meanings) && data.meanings.length > 0) {
    englishTranslation = data.meanings
      .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
      .join(', ');
  }

  const rawPrimaryMansaka = pickFirstString(data, VOCAB_EXAMPLE_MANSAKA_KEYS);
  const rawPrimaryEnglish = pickFirstString(data, VOCAB_EXAMPLE_ENGLISH_KEYS);
  const examples = normalizeVocabularyExamples(data.examples, rawPrimaryMansaka, rawPrimaryEnglish);
  const exampleSentenceMansaka = examples[0]?.mansaka ?? rawPrimaryMansaka;
  const exampleSentenceEnglish = examples[0]?.english ?? rawPrimaryEnglish;

  const pronunciation = pickFirstString(data, VOCAB_PRONUNCIATION_KEYS);
  const notes = pickFirstString(data, VOCAB_NOTES_KEYS);
  const rawAudioUrl = pickFirstString(data, VOCAB_AUDIO_KEYS);
  const syncedAudio = syncVocabularyPrimaryAudio(
    normalizeVocabularyAudioRefs(data.audioRecordings ?? data.audio_recordings, rawAudioUrl),
    rawAudioUrl
  );

  const extraFields: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(data)) {
    if (!KNOWN_VOCAB_KEYS.has(key) && val !== undefined && val !== null && val !== '') {
      extraFields[key] = val;
    }
  }

  return {
    wordId: id,
    mansakaWord,
    englishTranslation,
    ...(pronunciation ? { pronunciation } : {}),
    partOfSpeech: pickFirstString(data, VOCAB_POS_KEYS, 'Noun'),
    category: pickFirstString(data, VOCAB_CATEGORY_KEYS, 'General'),
    exampleSentenceMansaka,
    exampleSentenceEnglish,
    ...(examples.length > 0 ? { examples } : {}),
    audioUrl: syncedAudio.audioUrl,
    ...(syncedAudio.audioRecordings.length > 0
      ? { audioRecordings: syncedAudio.audioRecordings }
      : {}),
    ...(notes ? { notes } : {}),
    ...(Object.keys(extraFields).length > 0 ? { extraFields } : {}),
  };
}

function mapUserProgressDoc(id: string, data: DocumentData): UserProgress {
  const rawStars = data.lessonStars;
  const lessonStars: Record<string, number> = {};
  if (rawStars && typeof rawStars === 'object' && !Array.isArray(rawStars)) {
    for (const [k, v] of Object.entries(rawStars as Record<string, unknown>)) {
      lessonStars[k] = normalizeNumber(v, 0);
    }
  }
  const completedLessonIds = normalizeStringArray(data.completedLessonIds);
  return {
    userId: id,
    lessonStars,
    completedLessonIds,
    totalLessonsCompleted: normalizeNumber(data.totalLessonsCompleted, completedLessonIds.length),
    overallMasteryPercentage: normalizeNumber(data.overallMasteryPercentage, 0),
  };
}

function mapClassroomDoc(id: string, data: DocumentData): Classroom {
  return {
    classId: id,
    name: normalizeString(data.name, 'Untitled Classroom'),
    schoolOrCenter: normalizeString(data.schoolOrCenter),
    schoolYear:
      typeof data.schoolYear === 'string' && data.schoolYear.trim()
        ? data.schoolYear.trim()
        : undefined,
    joinCode: normalizeString(data.joinCode),
    educatorEmail: normalizeString(data.educatorEmail),
    educatorUid: typeof data.educatorUid === 'string' ? data.educatorUid : undefined,
    studentIds: normalizeStringArray(data.studentIds),
    assignedUnitIds: normalizeStringArray(data.assignedUnitIds),
    status: data.status === 'archived' ? 'archived' : 'active',
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
  };
}

const ID_FIELD_MAP: Record<CollectionName, string> = {
  users: 'userId',
  learning_units: 'unitId',
  lessons: 'lessonId',
  learning_activities: 'activityId',
  vocabulary: 'wordId',
  user_progress: 'userId',
  classrooms: 'classId',
};

function stripIdField<T extends object>(
  record: T,
  idField: string,
  collectionName?: CollectionName
): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(record)) {
    if (key !== idField && key !== 'extraFields' && val !== undefined) {
      copy[key] = val;
    }
  }
  if (collectionName === 'vocabulary') {
    if (typeof copy.mansakaWord === 'string') {
      copy.headword = copy.mansakaWord;
    }
    if (typeof copy.englishTranslation === 'string') {
      copy.translation = copy.englishTranslation;
    }
    if (
      'examples' in copy ||
      'exampleSentenceMansaka' in copy ||
      'exampleSentenceEnglish' in copy
    ) {
      const normalizedExamples = Array.isArray(copy.examples)
        ? normalizeVocabularyExamples(copy.examples)
        : normalizeVocabularyExamples(
            undefined,
            typeof copy.exampleSentenceMansaka === 'string' ? copy.exampleSentenceMansaka : '',
            typeof copy.exampleSentenceEnglish === 'string' ? copy.exampleSentenceEnglish : ''
          );
      copy.examples = normalizedExamples;
      copy.exampleSentenceMansaka = normalizedExamples[0]?.mansaka ?? '';
      copy.exampleSentenceEnglish = normalizedExamples[0]?.english ?? '';
    }
    if ('audioRecordings' in copy || 'audioUrl' in copy) {
      const synced = syncVocabularyPrimaryAudio(
        Array.isArray(copy.audioRecordings)
          ? (copy.audioRecordings as VocabularyAudioReference[])
          : [],
        typeof copy.audioUrl === 'string' ? copy.audioUrl : ''
      );
      copy.audioUrl = synced.audioUrl;
      copy.audioRecordings = synced.audioRecordings;
    }
  }
  if (collectionName === 'lessons' && Array.isArray(copy.flashcards)) {
    copy.flashcards = normalizeLessonFlashcards(copy.flashcards) ?? [];
  }
  return copy;
}

let latestKnownVocabVersion: string | undefined;

async function readVocabularyVersionMarker(): Promise<string | undefined> {
  try {
    const snap = await getDoc(doc(db, 'system_config', 'app_settings'));
    if (!snap.exists()) return undefined;
    const raw = snap.data().vocabularyVersion;
    if (typeof raw === 'string' && raw.trim()) {
      latestKnownVocabVersion = raw.trim();
      return latestKnownVocabVersion;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

async function bumpVocabularyVersionMarker(): Promise<string | undefined> {
  const nextVersion = String(Date.now());
  latestKnownVocabVersion = nextVersion;
  try {
    await setDoc(
      doc(db, 'system_config', 'app_settings'),
      { vocabularyVersion: nextVersion },
      { merge: true }
    );
    return nextVersion;
  } catch {
    return nextVersion;
  }
}

function getOwnedClassroomsForCurrentUser(classrooms: Classroom[]): Classroom[] {
  const uid = auth.currentUser?.uid ?? '';
  const email = (auth.currentUser?.email ?? '').trim().toLowerCase();
  return classrooms.filter((c) => {
    if (uid && c.educatorUid && c.educatorUid === uid) return true;
    if (email && c.educatorEmail.trim().toLowerCase() === email) return true;
    return false;
  });
}

async function fetchEducatorOwnedClassrooms(): Promise<Classroom[]> {
  try {
    const snap = await getDocs(collection(db, 'classrooms'));
    return getOwnedClassroomsForCurrentUser(
      snap.docs.map((d) => mapClassroomDoc(d.id, d.data()))
    );
  } catch {
    const uid = auth.currentUser?.uid ?? '';
    const email = auth.currentUser?.email?.trim() ?? '';
    const byId = new Map<string, Classroom>();
    const queries: Promise<void>[] = [];
    if (uid) {
      queries.push(
        getDocs(query(collection(db, 'classrooms'), where('educatorUid', '==', uid)))
          .then((snap) => {
            for (const d of snap.docs) {
              byId.set(d.id, mapClassroomDoc(d.id, d.data()));
            }
          })
          .catch(() => {})
      );
    }
    if (email) {
      queries.push(
        getDocs(query(collection(db, 'classrooms'), where('educatorEmail', '==', email)))
          .then((snap) => {
            for (const d of snap.docs) {
              byId.set(d.id, mapClassroomDoc(d.id, d.data()));
            }
          })
          .catch(() => {})
      );
    }
    await Promise.all(queries);
    return getOwnedClassroomsForCurrentUser(Array.from(byId.values()));
  }
}

async function fetchDocsByIds<T>(
  collectionName: 'users' | 'user_progress',
  ids: string[],
  mapper: (id: string, data: DocumentData) => T
): Promise<T[]> {
  const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return [];
  const CHUNK_SIZE = 30;
  const results = new Map<string, T>();
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const snap = await getDocs(
      query(collection(db, collectionName), where(documentId(), 'in', chunk))
    ).catch(() => null);
    if (!snap) continue;
    for (const d of snap.docs) {
      results.set(d.id, mapper(d.id, d.data()));
    }
  }
  return Array.from(results.values());
}

export async function lookupLearnerInFirestore(
  identifier: string,
  userRoles?: Record<string, AdminRole>
): Promise<LearnerLookupResult> {
  const clean = identifier.trim();
  if (!clean) {
    return { user: null, reason: 'Enter a student email address or User ID (UID).' };
  }

  let matchedUser: LearnerUser | null = null;
  try {
    const uidSnap = await getDoc(doc(db, 'users', clean)).catch(() => null);
    if (uidSnap && uidSnap.exists()) {
      matchedUser = mapUserDoc(uidSnap.id, uidSnap.data());
    } else if (clean.includes('@')) {
      const candidates = Array.from(new Set([clean, clean.toLowerCase()]));
      for (const emailCandidate of candidates) {
        const emailSnap = await getDocs(
          query(collection(db, 'users'), where('email', '==', emailCandidate), limit(1))
        ).catch(() => null);
        if (emailSnap && !emailSnap.empty) {
          const first = emailSnap.docs[0];
          matchedUser = mapUserDoc(first.id, first.data());
          break;
        }
      }
    }
  } catch {
    matchedUser = null;
  }

  if (!matchedUser) {
    return {
      user: null,
      reason: `No learner account found matching "${clean}". Check the exact email or User ID.`,
    };
  }

  let role: AdminRole | undefined = userRoles?.[matchedUser.userId];
  if (!role) {
    const adminSnap = await getDoc(doc(db, 'admins', matchedUser.userId)).catch(() => null);
    if (adminSnap && adminSnap.exists()) {
      role = mapAdminDoc(adminSnap.id, adminSnap.data()).role;
    }
  }

  if (role && role !== 'learner') {
    return {
      user: null,
      reason: `"${matchedUser.email || matchedUser.userId}" is a staff (${role}) account and cannot be enrolled as a learner.`,
    };
  }

  if (matchedUser.status === 'suspended') {
    return {
      user: null,
      reason: `Learner account "${matchedUser.name || matchedUser.email}" is currently suspended.`,
    };
  }

  return { user: matchedUser };
}

export function subscribeToLumadDatabase(
  role: AdminRole,
  onUpdate: (db: LumadDatabase) => void,
  onError: (err: Error) => void
): () => void {
  const state: LumadDatabase = {
    users: [],
    learning_units: [],
    lessons: [],
    learning_activities: [],
    vocabulary: [],
    user_progress: [],
    classrooms: [],
  };

  const coreCollections: CollectionName[] = [
    'learning_units',
    'lessons',
    'learning_activities',
    'users',
    'user_progress',
    'classrooms',
  ];
  const loaded = new Set<CollectionName>();
  const emitIfReady = () => {
    if (coreCollections.every((col) => loaded.has(col))) {
      onUpdate({
        users: [...state.users],
        learning_units: [...state.learning_units],
        lessons: [...state.lessons],
        learning_activities: [...state.learning_activities],
        vocabulary: [...state.vocabulary],
        user_progress: [...state.user_progress],
        classrooms: [...state.classrooms],
      });
    }
  };

  const handleErr = (col: CollectionName, error: unknown) => {
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    if (msg.includes('permission') || msg.includes('insufficient')) {
      if (col === 'users') state.users = [];
      else if (col === 'user_progress') state.user_progress = [];
      else if (col === 'classrooms') state.classrooms = [];
      else if (col === 'learning_units') state.learning_units = [];
      else if (col === 'lessons') state.lessons = [];
      else if (col === 'learning_activities') state.learning_activities = [];
      loaded.add(col);
      emitIfReady();
      return;
    }
    try {
      handleFirestoreError(error, OperationType.LIST, col);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  let disposed = false;
  let scopedStudentUnsubscribers: Array<() => void> = [];
  let lastScopedIdsKey: string | null = null;

  const syncEducatorStudentSubscriptions = (studentIds: string[]) => {
    const uniqueSorted = Array.from(new Set(studentIds.map((id) => id.trim()).filter(Boolean))).sort();
    const nextKey = uniqueSorted.join(',');
    if (lastScopedIdsKey === nextKey) {
      return;
    }
    lastScopedIdsKey = nextKey;

    for (const unsub of scopedStudentUnsubscribers) {
      unsub();
    }
    scopedStudentUnsubscribers = [];

    if (uniqueSorted.length === 0) {
      state.users = [];
      state.user_progress = [];
      loaded.add('users');
      loaded.add('user_progress');
      emitIfReady();
      return;
    }

    const CHUNK_SIZE = 30;
    const chunks: string[][] = [];
    for (let i = 0; i < uniqueSorted.length; i += CHUNK_SIZE) {
      chunks.push(uniqueSorted.slice(i, i + CHUNK_SIZE));
    }

    const userChunkMaps = new Map<number, Map<string, LearnerUser>>();
    const progressChunkMaps = new Map<number, Map<string, UserProgress>>();
    const loadedUserChunks = new Set<number>();
    const loadedProgressChunks = new Set<number>();

    const rebuildUsers = () => {
      const merged = new Map<string, LearnerUser>();
      for (const m of userChunkMaps.values()) {
        for (const [id, val] of m.entries()) merged.set(id, val);
      }
      state.users = Array.from(merged.values());
      if (loadedUserChunks.size >= chunks.length) {
        loaded.add('users');
        emitIfReady();
      }
    };

    const rebuildProgress = () => {
      const merged = new Map<string, UserProgress>();
      for (const m of progressChunkMaps.values()) {
        for (const [id, val] of m.entries()) merged.set(id, val);
      }
      state.user_progress = Array.from(merged.values());
      if (loadedProgressChunks.size >= chunks.length) {
        loaded.add('user_progress');
        emitIfReady();
      }
    };

    chunks.forEach((chunk, idx) => {
      scopedStudentUnsubscribers.push(
        onSnapshot(
          query(collection(db, 'users'), where(documentId(), 'in', chunk)),
          (snap) => {
            if (disposed) return;
            const map = new Map<string, LearnerUser>();
            for (const d of snap.docs) map.set(d.id, mapUserDoc(d.id, d.data()));
            userChunkMaps.set(idx, map);
            loadedUserChunks.add(idx);
            rebuildUsers();
          },
          (err) => {
            if (disposed) return;
            const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
            if (msg.includes('permission') || msg.includes('insufficient')) {
              userChunkMaps.set(idx, new Map());
              loadedUserChunks.add(idx);
              rebuildUsers();
              return;
            }
            handleErr('users', err);
          }
        )
      );

      scopedStudentUnsubscribers.push(
        onSnapshot(
          query(collection(db, 'user_progress'), where(documentId(), 'in', chunk)),
          (snap) => {
            if (disposed) return;
            const map = new Map<string, UserProgress>();
            for (const d of snap.docs) map.set(d.id, mapUserProgressDoc(d.id, d.data()));
            progressChunkMaps.set(idx, map);
            loadedProgressChunks.add(idx);
            rebuildProgress();
          },
          (err) => {
            if (disposed) return;
            const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
            if (msg.includes('permission') || msg.includes('insufficient')) {
              progressChunkMaps.set(idx, new Map());
              loadedProgressChunks.add(idx);
              rebuildProgress();
              return;
            }
            handleErr('user_progress', err);
          }
        )
      );
    });
  };

  const unsubscribers: Array<() => void> = [
    onSnapshot(
      collection(db, 'learning_units'),
      (snap) => {
        state.learning_units = snap.docs.map((d) => mapUnitDoc(d.id, d.data()));
        loaded.add('learning_units');
        emitIfReady();
      },
      (err) => handleErr('learning_units', err)
    ),
    onSnapshot(
      collection(db, 'lessons'),
      (snap) => {
        state.lessons = snap.docs.map((d) => mapLessonDoc(d.id, d.data()));
        loaded.add('lessons');
        emitIfReady();
      },
      (err) => handleErr('lessons', err)
    ),
    onSnapshot(
      collection(db, 'learning_activities'),
      (snap) => {
        state.learning_activities = snap.docs.map((d) => mapActivityDoc(d.id, d.data()));
        loaded.add('learning_activities');
        emitIfReady();
      },
      (err) => handleErr('learning_activities', err)
    ),
  ];

  if (role === 'educator') {
    const uid = auth.currentUser?.uid ?? '';
    const email = auth.currentUser?.email?.trim() ?? '';
    let fallbackAttached = false;

    const attachOwnedClassroomsFallback = () => {
      if (fallbackAttached || disposed) return;
      fallbackAttached = true;
      const byId = new Map<string, Classroom>();
      const sources = new Set<string>();
      const applyFallback = () => {
        const owned = getOwnedClassroomsForCurrentUser(Array.from(byId.values()));
        state.classrooms = owned;
        loaded.add('classrooms');
        syncEducatorStudentSubscriptions(owned.flatMap((c) => c.studentIds));
        emitIfReady();
      };
      if (uid) {
        sources.add('uid');
        unsubscribers.push(
          onSnapshot(
            query(collection(db, 'classrooms'), where('educatorUid', '==', uid)),
            (snap) => {
              for (const d of snap.docs) byId.set(d.id, mapClassroomDoc(d.id, d.data()));
              applyFallback();
            },
            () => {
              applyFallback();
            }
          )
        );
      }
      if (email) {
        sources.add('email');
        unsubscribers.push(
          onSnapshot(
            query(collection(db, 'classrooms'), where('educatorEmail', '==', email)),
            (snap) => {
              for (const d of snap.docs) byId.set(d.id, mapClassroomDoc(d.id, d.data()));
              applyFallback();
            },
            () => {
              applyFallback();
            }
          )
        );
      }
      if (sources.size === 0) {
        state.classrooms = [];
        loaded.add('classrooms');
        syncEducatorStudentSubscriptions([]);
        emitIfReady();
      }
    };

    unsubscribers.push(
      onSnapshot(
        collection(db, 'classrooms'),
        (snap) => {
          const allClassrooms = snap.docs.map((d) => mapClassroomDoc(d.id, d.data()));
          const owned = getOwnedClassroomsForCurrentUser(allClassrooms);
          state.classrooms = owned;
          loaded.add('classrooms');
          syncEducatorStudentSubscriptions(owned.flatMap((c) => c.studentIds));
          emitIfReady();
        },
        (err) => {
          const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
          if (msg.includes('permission') || msg.includes('insufficient')) {
            attachOwnedClassroomsFallback();
            return;
          }
          console.warn('Unable to subscribe to classrooms:', msg);
          state.classrooms = [];
          loaded.add('classrooms');
          syncEducatorStudentSubscriptions([]);
          emitIfReady();
        }
      )
    );
  } else {
    unsubscribers.push(
      onSnapshot(
        collection(db, 'users'),
        (snap) => {
          state.users = snap.docs.map((d) => mapUserDoc(d.id, d.data()));
          loaded.add('users');
          emitIfReady();
        },
        (err) => handleErr('users', err)
      ),
      onSnapshot(
        collection(db, 'user_progress'),
        (snap) => {
          state.user_progress = snap.docs.map((d) => mapUserProgressDoc(d.id, d.data()));
          loaded.add('user_progress');
          emitIfReady();
        },
        (err) => handleErr('user_progress', err)
      ),
      onSnapshot(
        collection(db, 'classrooms'),
        (snap) => {
          state.classrooms = snap.docs.map((d) => mapClassroomDoc(d.id, d.data()));
          loaded.add('classrooms');
          emitIfReady();
        },
        (err) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.toLowerCase().includes('permission') && !msg.toLowerCase().includes('insufficient')) {
            console.warn('Unable to subscribe to classrooms:', msg);
          }
          state.classrooms = [];
          loaded.add('classrooms');
          emitIfReady();
        }
      )
    );
  }

  // Vocabulary has 5,100+ documents: hydrate from IndexedDB immediately, then check 1 version doc before re-fetching.
  void (async () => {
    try {
      const cached = await readCachedVocabularyWithMeta();
      if (disposed) return;
      let checkedVersion: string | undefined;
      if (cached && cached.entries.length > 0) {
        if (cached.vocabVersion) {
          latestKnownVocabVersion = cached.vocabVersion;
        }
        state.vocabulary = cached.entries;
        loaded.add('vocabulary');
        emitIfReady();
        if (!cached.isStale) {
          return;
        }
        checkedVersion = await readVocabularyVersionMarker();
        if (disposed) return;
        if (checkedVersion && cached.vocabVersion === checkedVersion) {
          void touchCachedVocabulary(checkedVersion);
          return;
        }
      } else {
        checkedVersion = await readVocabularyVersionMarker();
        if (disposed) return;
      }

      const snap = await getDocs(collection(db, 'vocabulary'));
      if (disposed) return;
      const fresh = snap.docs.map((d) => mapVocabularyDoc(d.id, d.data()));
      const resolvedVersion = checkedVersion ?? (await bumpVocabularyVersionMarker());
      state.vocabulary = fresh;
      void writeCachedVocabulary(fresh, resolvedVersion);
      loaded.add('vocabulary');
      emitIfReady();
    } catch (err) {
      if (!disposed && !loaded.has('vocabulary')) {
        handleErr('vocabulary', err);
      }
    }
  })();

  return () => {
    disposed = true;
    for (const unsub of scopedStudentUnsubscribers) {
      unsub();
    }
    scopedStudentUnsubscribers = [];
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

export async function fetchVocabularyEntries(forceServer = false): Promise<VocabularyEntry[]> {
  let serverVersion: string | undefined;
  if (!forceServer) {
    const cached = await readCachedVocabularyWithMeta();
    if (cached && cached.entries.length > 0) {
      if (cached.vocabVersion) {
        latestKnownVocabVersion = cached.vocabVersion;
      }
      if (!cached.isStale) {
        return cached.entries;
      }
      serverVersion = await readVocabularyVersionMarker();
      if (serverVersion && cached.vocabVersion === serverVersion) {
        await touchCachedVocabulary(serverVersion);
        return cached.entries;
      }
    }
  }
  try {
    const [snap, fetchedVersion] = await Promise.all([
      getDocs(collection(db, 'vocabulary')),
      serverVersion ? Promise.resolve(serverVersion) : readVocabularyVersionMarker(),
    ]);
    const entries = snap.docs.map((d) => mapVocabularyDoc(d.id, d.data()));
    const resolvedVersion = fetchedVersion ?? (await bumpVocabularyVersionMarker());
    await writeCachedVocabulary(entries, resolvedVersion);
    return entries;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'vocabulary');
  }
}

export async function updateVocabularyCache(
  entries: VocabularyEntry[],
  vocabVersion?: string
): Promise<void> {
  await writeCachedVocabulary(entries, vocabVersion ?? latestKnownVocabVersion);
}

export async function fetchLumadSnapshot(
  role: AdminRole,
  options?: { forceVocabulary?: boolean }
): Promise<LumadDatabase> {
  try {
    if (role === 'educator') {
      const [unitsSnap, lessonsSnap, activitiesSnap, vocabulary, ownedClassrooms] =
        await Promise.all([
          getDocs(collection(db, 'learning_units')),
          getDocs(collection(db, 'lessons')),
          getDocs(collection(db, 'learning_activities')),
          fetchVocabularyEntries(Boolean(options?.forceVocabulary)),
          fetchEducatorOwnedClassrooms(),
        ]);

      const studentIds = Array.from(
        new Set(ownedClassrooms.flatMap((c) => c.studentIds).map((id) => id.trim()).filter(Boolean))
      );
      const [scopedUsers, scopedProgress] = await Promise.all([
        fetchDocsByIds('users', studentIds, mapUserDoc),
        fetchDocsByIds('user_progress', studentIds, mapUserProgressDoc),
      ]);

      return {
        users: scopedUsers,
        learning_units: unitsSnap.docs.map((d) => mapUnitDoc(d.id, d.data())),
        lessons: lessonsSnap.docs.map((d) => mapLessonDoc(d.id, d.data())),
        learning_activities: activitiesSnap.docs.map((d) => mapActivityDoc(d.id, d.data())),
        vocabulary,
        user_progress: scopedProgress,
        classrooms: ownedClassrooms,
      };
    }

    const [
      unitsSnap,
      lessonsSnap,
      activitiesSnap,
      vocabulary,
      usersSnap,
      progressSnap,
      classroomsSnap,
    ] = await Promise.all([
      getDocs(collection(db, 'learning_units')),
      getDocs(collection(db, 'lessons')),
      getDocs(collection(db, 'learning_activities')),
      fetchVocabularyEntries(Boolean(options?.forceVocabulary)),
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'user_progress')),
      getDocs(collection(db, 'classrooms')).catch(() => null),
    ]);

    return {
      users: usersSnap.docs.map((d) => mapUserDoc(d.id, d.data())),
      learning_units: unitsSnap.docs.map((d) => mapUnitDoc(d.id, d.data())),
      lessons: lessonsSnap.docs.map((d) => mapLessonDoc(d.id, d.data())),
      learning_activities: activitiesSnap.docs.map((d) => mapActivityDoc(d.id, d.data())),
      vocabulary,
      user_progress: progressSnap.docs.map((d) => mapUserProgressDoc(d.id, d.data())),
      classrooms: classroomsSnap
        ? classroomsSnap.docs.map((d) => mapClassroomDoc(d.id, d.data()))
        : [],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'snapshot');
  }
}

export async function createFirestoreDocument<K extends CollectionName>(
  collectionName: K,
  payload: LumadDatabase[K][number]
): Promise<void> {
  const idField = ID_FIELD_MAP[collectionName];
  const record = payload as unknown as Record<string, unknown>;
  const rawId = typeof record[idField] === 'string' ? record[idField].trim() : '';
  const docId = rawId || `${collectionName.slice(0, 4)}_${Date.now().toString(36)}`;
  const docPath = `${collectionName}/${docId}`;

  try {
    const ref = doc(db, collectionName, docId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      throw new Error(`A document with ${idField} "${docId}" already exists in ${collectionName}.`);
    }

    const batch = writeBatch(db);
    batch.set(ref, stripIdField(record, idField, collectionName));

    if (collectionName === 'users') {
      const progressRef = doc(db, 'user_progress', docId);
      const progressSnap = await getDoc(progressRef);
      if (!progressSnap.exists()) {
        batch.set(progressRef, {
          lessonStars: {},
          completedLessonIds: [],
          totalLessonsCompleted: 0,
          overallMasteryPercentage: 0,
        });
      }
    }

    await batch.commit();
    if (collectionName === 'vocabulary') {
      await bumpVocabularyVersionMarker();
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('already exists')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updateFirestoreDocument<K extends CollectionName>(
  collectionName: K,
  id: string,
  patch: Partial<LumadDatabase[K][number]>
): Promise<void> {
  const idField = ID_FIELD_MAP[collectionName];
  const docPath = `${collectionName}/${id}`;
  try {
    const cleanPatch = stripIdField(patch as Record<string, unknown>, idField, collectionName);
    await updateDoc(doc(db, collectionName, id), cleanPatch);
    if (collectionName === 'vocabulary') {
      await bumpVocabularyVersionMarker();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

type BatchWriteOp =
  | { type: 'delete'; ref: ReturnType<typeof doc> }
  | { type: 'update'; ref: ReturnType<typeof doc>; data: Record<string, unknown> };

async function commitBatchedOps(ops: BatchWriteOp[]): Promise<void> {
  const CHUNK_SIZE = 450;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'delete') {
        batch.delete(op.ref);
      } else {
        batch.update(op.ref, op.data);
      }
    }
    await batch.commit();
  }
}

export async function batchUpdateFirestoreDocuments<K extends CollectionName>(
  collectionName: K,
  updates: Array<{ id: string; patch: Partial<LumadDatabase[K][number]> }>
): Promise<void> {
  if (updates.length === 0) return;
  const idField = ID_FIELD_MAP[collectionName];
  try {
    const ops: BatchWriteOp[] = updates.map(({ id, patch }) => ({
      type: 'update',
      ref: doc(db, collectionName, id),
      data: stripIdField(patch as Record<string, unknown>, idField, collectionName),
    }));
    await commitBatchedOps(ops);
    if (collectionName === 'vocabulary') {
      await bumpVocabularyVersionMarker();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, collectionName);
  }
}

export async function removeUserFromAllClassrooms(
  userId: string,
  classrooms: Classroom[]
): Promise<number> {
  const ops: BatchWriteOp[] = [];
  for (const cls of classrooms) {
    if (cls.studentIds.includes(userId)) {
      ops.push({
        type: 'update',
        ref: doc(db, 'classrooms', cls.classId),
        data: { studentIds: cls.studentIds.filter((sid) => sid !== userId) },
      });
    }
  }
  if (ops.length === 0) return 0;
  try {
    await commitBatchedOps(ops);
    return ops.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classrooms/cleanup/${userId}`);
  }
}

async function collectTelemetryDeleteOpsByField(
  field: 'userId' | 'lessonId',
  values: string[],
  ops: BatchWriteOp[]
): Promise<number> {
  const uniqueValues = Array.from(new Set(values.map((v) => v.trim()).filter(Boolean)));
  if (uniqueValues.length === 0) return 0;
  let count = 0;
  const CHUNK_SIZE = 30;
  for (const telemetryCollection of ['quiz_attempts', 'pronunciation_attempts'] as const) {
    for (let i = 0; i < uniqueValues.length; i += CHUNK_SIZE) {
      const chunk = uniqueValues.slice(i, i + CHUNK_SIZE);
      try {
        const telemetrySnap = await getDocs(
          query(collection(db, telemetryCollection), where(field, 'in', chunk))
        );
        for (const docSnap of telemetrySnap.docs) {
          ops.push({ type: 'delete', ref: docSnap.ref });
          count += 1;
        }
      } catch {
        // Ignore if rules restrict querying or deleting telemetry records client-side
      }
    }
  }
  return count;
}

export async function deleteUserProgressRecord(userId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'user_progress', userId));
  } catch {
    // Non-blocking cleanup for orphan records
  }
}

export async function deleteFirestoreDocument(
  collectionName: CollectionName,
  id: string,
  currentDb: LumadDatabase
): Promise<number> {
  const docPath = `${collectionName}/${id}`;
  let cascaded = 0;

  try {
    const ops: BatchWriteOp[] = [
      { type: 'delete', ref: doc(db, collectionName, id) },
    ];

    if (collectionName === 'users') {
      ops.push({ type: 'delete', ref: doc(db, 'admins', id) });
      if (currentDb.user_progress.some((p) => p.userId === id)) {
        ops.push({ type: 'delete', ref: doc(db, 'user_progress', id) });
        cascaded += 1;
      }
      for (const cls of currentDb.classrooms) {
        if (cls.studentIds.includes(id)) {
          ops.push({
            type: 'update',
            ref: doc(db, 'classrooms', cls.classId),
            data: { studentIds: cls.studentIds.filter((sid) => sid !== id) },
          });
        }
      }
      cascaded += await collectTelemetryDeleteOpsByField('userId', [id], ops);
    } else if (collectionName === 'learning_units') {
      const removedLessons = currentDb.lessons.filter((l) => l.unitId === id);
      const removedLessonIds = new Set(removedLessons.map((l) => l.lessonId));

      for (const lesson of removedLessons) {
        ops.push({ type: 'delete', ref: doc(db, 'lessons', lesson.lessonId) });
        cascaded += 1;
      }

      for (const act of currentDb.learning_activities) {
        if (removedLessonIds.has(act.lessonId)) {
          ops.push({ type: 'delete', ref: doc(db, 'learning_activities', act.activityId) });
          cascaded += 1;
        }
      }

      for (const user of currentDb.users) {
        if (user.currentUnitId === id || removedLessonIds.has(user.currentLessonId)) {
          ops.push({
            type: 'update',
            ref: doc(db, 'users', user.userId),
            data: {
              currentUnitId: user.currentUnitId === id ? '' : user.currentUnitId,
              currentLessonId: removedLessonIds.has(user.currentLessonId) ? '' : user.currentLessonId,
            },
          });
        }
      }

      const remainingLessonsCount = Math.max(0, currentDb.lessons.length - removedLessons.length);
      for (const prog of currentDb.user_progress) {
        const hadRef =
          prog.completedLessonIds.some((lid) => removedLessonIds.has(lid)) ||
          Object.keys(prog.lessonStars).some((lid) => removedLessonIds.has(lid));
        const nextCompleted = prog.completedLessonIds.filter((lid) => !removedLessonIds.has(lid));
        const nextStars: Record<string, number> = {};
        for (const [lid, stars] of Object.entries(prog.lessonStars)) {
          if (!removedLessonIds.has(lid)) {
            nextStars[lid] = stars;
          }
        }
        const nextTotal = nextCompleted.length;
        const nextMastery =
          remainingLessonsCount > 0
            ? Math.min(100, Math.round((nextTotal / remainingLessonsCount) * 100))
            : 0;
        if (
          hadRef ||
          prog.totalLessonsCompleted !== nextTotal ||
          prog.overallMasteryPercentage !== nextMastery
        ) {
          ops.push({
            type: 'update',
            ref: doc(db, 'user_progress', prog.userId),
            data: {
              completedLessonIds: nextCompleted,
              lessonStars: nextStars,
              totalLessonsCompleted: nextTotal,
              overallMasteryPercentage: nextMastery,
            },
          });
        }
      }

      for (const cls of currentDb.classrooms) {
        if (cls.assignedUnitIds.includes(id)) {
          ops.push({
            type: 'update',
            ref: doc(db, 'classrooms', cls.classId),
            data: { assignedUnitIds: cls.assignedUnitIds.filter((uid) => uid !== id) },
          });
        }
      }

      cascaded += await collectTelemetryDeleteOpsByField(
        'lessonId',
        Array.from(removedLessonIds),
        ops
      );
    } else if (collectionName === 'lessons') {
      for (const act of currentDb.learning_activities) {
        if (act.lessonId === id) {
          ops.push({ type: 'delete', ref: doc(db, 'learning_activities', act.activityId) });
          cascaded += 1;
        }
      }

      for (const user of currentDb.users) {
        if (user.currentLessonId === id) {
          ops.push({
            type: 'update',
            ref: doc(db, 'users', user.userId),
            data: { currentLessonId: '' },
          });
        }
      }

      const remainingLessonsCount = Math.max(0, currentDb.lessons.length - 1);
      for (const prog of currentDb.user_progress) {
        const hadRef = prog.completedLessonIds.includes(id) || id in prog.lessonStars;
        const nextCompleted = prog.completedLessonIds.filter((lid) => lid !== id);
        const nextStars: Record<string, number> = {};
        for (const [lid, stars] of Object.entries(prog.lessonStars)) {
          if (lid !== id) {
            nextStars[lid] = stars;
          }
        }
        const nextTotal = nextCompleted.length;
        const nextMastery =
          remainingLessonsCount > 0
            ? Math.min(100, Math.round((nextTotal / remainingLessonsCount) * 100))
            : 0;
        if (
          hadRef ||
          prog.totalLessonsCompleted !== nextTotal ||
          prog.overallMasteryPercentage !== nextMastery
        ) {
          ops.push({
            type: 'update',
            ref: doc(db, 'user_progress', prog.userId),
            data: {
              completedLessonIds: nextCompleted,
              lessonStars: nextStars,
              totalLessonsCompleted: nextTotal,
              overallMasteryPercentage: nextMastery,
            },
          });
        }
      }

      cascaded += await collectTelemetryDeleteOpsByField('lessonId', [id], ops);
    }

    await commitBatchedOps(ops);
    if (
      collectionName === 'users' ||
      collectionName === 'learning_units' ||
      collectionName === 'lessons'
    ) {
      clearTelemetryCaches();
    }
    if (collectionName === 'vocabulary') {
      await bumpVocabularyVersionMarker();
    }
    return cascaded;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function importDatasetToFirestore(
  data: Partial<LumadDatabase>,
  _role: AdminRole,
  replaceExisting = false
): Promise<void> {
  try {
    const collections: CollectionName[] = [
      'learning_units',
      'lessons',
      'learning_activities',
      'vocabulary',
      'users',
      'user_progress',
      'classrooms',
    ];

    const setOps: { type: 'set'; col: CollectionName; id: string; data: Record<string, unknown> }[] = [];
    const incomingIdsByCol = new Map<CollectionName, Set<string>>();

    for (const colName of collections) {
      const idField = ID_FIELD_MAP[colName];
      const rawList = data[colName];
      const idSet = new Set<string>();
      incomingIdsByCol.set(colName, idSet);
      if (!Array.isArray(rawList)) continue;
      const list = rawList as unknown as Record<string, unknown>[];
      for (const item of list) {
        const id = String(item[idField] ?? '').trim();
        if (!id) continue;
        idSet.add(id);
        setOps.push({
          type: 'set',
          col: colName,
          id,
          data: stripIdField(item, idField, colName),
        });
      }
    }

    const deleteOps: { type: 'delete'; col: CollectionName; id: string }[] = [];
    const removedUserIds: string[] = [];
    if (replaceExisting) {
      for (const colName of collections) {
        const incomingIds = incomingIdsByCol.get(colName) ?? new Set<string>();
        const snap = await getDocs(collection(db, colName)).catch(() => null);
        if (!snap) continue;
        for (const d of snap.docs) {
          if (!incomingIds.has(d.id)) {
            deleteOps.push({ type: 'delete', col: colName, id: d.id });
            if (colName === 'users') {
              removedUserIds.push(d.id);
            }
          }
        }
      }
    }

    const CHUNK_SIZE = 450;
    const commitOps = async (
      opsList: Array<{ type: 'set' | 'delete'; col: CollectionName; id: string; data?: Record<string, unknown> }>
    ) => {
      for (let i = 0; i < opsList.length; i += CHUNK_SIZE) {
        const chunk = opsList.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const op of chunk) {
          const ref = doc(db, op.col, op.id);
          if (op.type === 'delete') {
            batch.delete(ref);
          } else if (op.data) {
            batch.set(ref, op.data);
          }
        }
        await batch.commit();
      }
    };

    // Write incoming records before deleting stale documents so partial failures never wipe the database empty.
    await commitOps(setOps);
    await commitOps(deleteOps);
    if (removedUserIds.length > 0) {
      const telemetryDeleteOps: BatchWriteOp[] = [];
      await collectTelemetryDeleteOpsByField('userId', removedUserIds, telemetryDeleteOps);
      if (telemetryDeleteOps.length > 0) {
        await commitBatchedOps(telemetryDeleteOps).catch(() => {});
      }
    }
    if (replaceExisting) {
      clearTelemetryCaches();
    }
    await bumpVocabularyVersionMarker();
    void clearCachedVocabulary();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_import');
  }
}

export async function seedMissingFirestoreData(seed: LumadDatabase): Promise<void> {
  await importDatasetToFirestore(seed, 'admin', false);
}

export interface BulkVocabularyImportResult {
  created: number;
  updated: number;
  skipped: number;
}

export async function bulkImportVocabulary(
  entries: VocabularyEntry[],
  mode: 'skipExisting' | 'overwriteExisting',
  knownExistingIds?: Set<string>
): Promise<BulkVocabularyImportResult> {
  try {
    let existingIds: Set<string>;
    if (knownExistingIds) {
      existingIds = new Set(knownExistingIds);
    } else if (entries.length <= 100) {
      const candidateIds = Array.from(
        new Set(entries.map((e) => e.wordId.trim()).filter(Boolean))
      );
      const snaps = await Promise.all(
        candidateIds.map((id) => getDoc(doc(db, 'vocabulary', id)).catch(() => null))
      );
      existingIds = new Set(
        snaps.filter((s): s is NonNullable<typeof s> => Boolean(s && s.exists())).map((s) => s.id)
      );
    } else {
      const snap = await getDocs(collection(db, 'vocabulary'));
      existingIds = new Set(snap.docs.map((d) => d.id));
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;

    const ops: { id: string; data: Record<string, unknown>; merge: boolean }[] = [];

    for (const entry of entries) {
      const docId = entry.wordId.trim();
      if (!docId) {
        skipped += 1;
        continue;
      }

      const exists = existingIds.has(docId);
      if (exists && mode === 'skipExisting') {
        skipped += 1;
        continue;
      }

      const cleanData = stripIdField(
        entry as unknown as Record<string, unknown>,
        'wordId',
        'vocabulary'
      );

      ops.push({
        id: docId,
        data: cleanData,
        merge: exists,
      });

      existingIds.add(docId);
      if (exists) {
        updated += 1;
      } else {
        created += 1;
      }
    }

    const CHUNK_SIZE = 450;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'vocabulary', op.id);
        if (op.merge) {
          batch.set(ref, op.data, { merge: true });
        } else {
          batch.set(ref, op.data);
        }
      }
      await batch.commit();
    }

    if (ops.length > 0) {
      await bumpVocabularyVersionMarker();
    }
    return { created, updated, skipped };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'vocabulary/bulk_csv_import');
  }
}

export interface BulkActivitiesImportResult {
  created: number;
  updated: number;
  skipped: number;
}

export async function bulkImportActivities(
  activities: LearningActivity[],
  mode: 'skipExisting' | 'overwriteExisting'
): Promise<BulkActivitiesImportResult> {
  try {
    const snap = await getDocs(collection(db, 'learning_activities'));
    const existingIds = new Set(snap.docs.map((d) => d.id));

    let created = 0;
    let updated = 0;
    let skipped = 0;

    const ops: { id: string; data: Record<string, unknown>; merge: boolean }[] = [];

    for (const act of activities) {
      const docId = act.activityId.trim();
      if (!docId) {
        skipped += 1;
        continue;
      }

      const exists = existingIds.has(docId);
      if (exists && mode === 'skipExisting') {
        skipped += 1;
        continue;
      }

      const cleanData = stripIdField(
        act as unknown as Record<string, unknown>,
        'activityId',
        'learning_activities'
      );

      ops.push({
        id: docId,
        data: cleanData,
        merge: exists,
      });

      existingIds.add(docId);
      if (exists) {
        updated += 1;
      } else {
        created += 1;
      }
    }

    const CHUNK_SIZE = 450;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'learning_activities', op.id);
        if (op.merge) {
          batch.set(ref, op.data, { merge: true });
        } else {
          batch.set(ref, op.data);
        }
      }
      await batch.commit();
    }

    return { created, updated, skipped };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'learning_activities/bulk_csv_import');
  }
}

export interface BulkFlashcardsImportResult {
  lessonsUpdated: number;
  cardsAdded: number;
  cardsSkipped: number;
}

export async function bulkImportLessonFlashcards(
  entries: { lessonId: string; card: LessonFlashcard }[],
  currentLessons: Lesson[],
  mode: 'appendSkipDuplicates' | 'replaceDeck'
): Promise<BulkFlashcardsImportResult> {
  try {
    const lessonMap = new Map<string, Lesson>(
      currentLessons.map((l) => [l.lessonId, l])
    );
    const grouped = new Map<string, LessonFlashcard[]>();

    for (const item of entries) {
      const lid = item.lessonId.trim();
      if (!lid || !lessonMap.has(lid)) continue;
      const list = grouped.get(lid) ?? [];
      list.push(item.card);
      grouped.set(lid, list);
    }

    let lessonsUpdated = 0;
    let cardsAdded = 0;
    let cardsSkipped = 0;

    const ops: { lessonId: string; flashcards: LessonFlashcard[] }[] = [];

    for (const [lessonId, incoming] of grouped.entries()) {
      const existingLesson = lessonMap.get(lessonId);
      if (!existingLesson) continue;

      if (mode === 'replaceDeck') {
        const seenMansaka = new Set<string>();
        const deduped: LessonFlashcard[] = [];
        for (const card of incoming) {
          const norm = card.mansaka.trim().toLowerCase();
          if (norm && seenMansaka.has(norm)) {
            cardsSkipped += 1;
            continue;
          }
          if (norm) seenMansaka.add(norm);
          deduped.push(card);
        }
        const normalized = normalizeLessonFlashcards(deduped) ?? [];
        cardsAdded += normalized.length;
        lessonsUpdated += 1;
        ops.push({ lessonId, flashcards: normalized });
      } else {
        const baseCards = Array.isArray(existingLesson.flashcards)
          ? [...existingLesson.flashcards]
          : [];
        const existingMansaka = new Set(
          baseCards.map((c) => c.mansaka.trim().toLowerCase()).filter(Boolean)
        );
        const existingCardIds = new Set(baseCards.map((c) => c.id));
        const additions: LessonFlashcard[] = [];

        for (const card of incoming) {
          const norm = card.mansaka.trim().toLowerCase();
          if (norm && existingMansaka.has(norm)) {
            cardsSkipped += 1;
            continue;
          }
          let nextId = card.id;
          let suffix = 2;
          while (existingCardIds.has(nextId)) {
            nextId = `${card.id}_${suffix}`;
            suffix += 1;
          }
          existingCardIds.add(nextId);
          if (norm) existingMansaka.add(norm);
          additions.push({ ...card, id: nextId });
        }

        if (additions.length > 0) {
          const merged = normalizeLessonFlashcards([...baseCards, ...additions]) ?? [];
          cardsAdded += additions.length;
          lessonsUpdated += 1;
          ops.push({ lessonId, flashcards: merged });
        }
      }
    }

    const CHUNK_SIZE = 450;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.update(doc(db, 'lessons', op.lessonId), {
          flashcards: op.flashcards,
        });
      }
      await batch.commit();
    }

    return { lessonsUpdated, cardsAdded, cardsSkipped };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'lessons/bulk_flashcards_import');
  }
}

export async function bulkDeleteActivities(activityIds?: string[]): Promise<number> {
  try {
    let targetIds: string[];
    if (Array.isArray(activityIds)) {
      targetIds = Array.from(new Set(activityIds.map((id) => id.trim()).filter(Boolean)));
    } else {
      const snap = await getDocs(collection(db, 'learning_activities'));
      targetIds = snap.docs.map((d) => d.id);
    }

    if (targetIds.length === 0) return 0;

    const CHUNK_SIZE = 450;
    for (let i = 0; i < targetIds.length; i += CHUNK_SIZE) {
      const chunk = targetIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'learning_activities', id));
      }
      await batch.commit();
    }

    return targetIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'learning_activities/bulk_delete');
  }
}

export async function bulkDeleteVocabulary(): Promise<number> {
  try {
    const snap = await getDocs(collection(db, 'vocabulary'));
    const targetIds = snap.docs.map((d) => d.id);
    if (targetIds.length === 0) return 0;

    const ops: BatchWriteOp[] = targetIds.map((id) => ({
      type: 'delete',
      ref: doc(db, 'vocabulary', id),
    }));
    await commitBatchedOps(ops);
    await bumpVocabularyVersionMarker();
    void clearCachedVocabulary();
    return targetIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'vocabulary/bulk_delete');
  }
}

export async function bulkDeleteUnits(): Promise<number> {
  try {
    const [unitsSnap, lessonsSnap, activitiesSnap, usersSnap, progressSnap, classroomsSnap] =
      await Promise.all([
        getDocs(collection(db, 'learning_units')),
        getDocs(collection(db, 'lessons')),
        getDocs(collection(db, 'learning_activities')),
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'user_progress')),
        getDocs(collection(db, 'classrooms')).catch(() => null),
      ]);

    const targetUnitIds = unitsSnap.docs.map((d) => d.id);
    if (targetUnitIds.length === 0) return 0;

    const unitIdSet = new Set(targetUnitIds);
    const ops: BatchWriteOp[] = targetUnitIds.map((id) => ({
      type: 'delete',
      ref: doc(db, 'learning_units', id),
    }));

    const removedLessonIds = new Set<string>();
    for (const d of lessonsSnap.docs) {
      const unitId = normalizeString(d.data().unitId);
      if (unitIdSet.has(unitId)) {
        removedLessonIds.add(d.id);
        ops.push({ type: 'delete', ref: doc(db, 'lessons', d.id) });
      }
    }

    for (const d of activitiesSnap.docs) {
      const lessonId = normalizeString(d.data().lessonId);
      if (removedLessonIds.has(lessonId)) {
        ops.push({ type: 'delete', ref: doc(db, 'learning_activities', d.id) });
      }
    }

    for (const d of usersSnap.docs) {
      const data = d.data();
      const curUnit = normalizeString(data.currentUnitId);
      const curLesson = normalizeString(data.currentLessonId);
      if (unitIdSet.has(curUnit) || removedLessonIds.has(curLesson)) {
        ops.push({
          type: 'update',
          ref: doc(db, 'users', d.id),
          data: {
            currentUnitId: unitIdSet.has(curUnit) ? '' : curUnit,
            currentLessonId: removedLessonIds.has(curLesson) ? '' : curLesson,
          },
        });
      }
    }

    const remainingLessonsCount = Math.max(0, lessonsSnap.docs.length - removedLessonIds.size);
    for (const d of progressSnap.docs) {
      const prog = mapUserProgressDoc(d.id, d.data());
      const hadRef =
        prog.completedLessonIds.some((lid) => removedLessonIds.has(lid)) ||
        Object.keys(prog.lessonStars).some((lid) => removedLessonIds.has(lid));
      const nextCompleted = prog.completedLessonIds.filter((lid) => !removedLessonIds.has(lid));
      const nextStars: Record<string, number> = {};
      for (const [lid, stars] of Object.entries(prog.lessonStars)) {
        if (!removedLessonIds.has(lid)) {
          nextStars[lid] = stars;
        }
      }
      const nextTotal = nextCompleted.length;
      const nextMastery =
        remainingLessonsCount > 0
          ? Math.min(100, Math.round((nextTotal / remainingLessonsCount) * 100))
          : 0;
      if (
        hadRef ||
        prog.totalLessonsCompleted !== nextTotal ||
        prog.overallMasteryPercentage !== nextMastery
      ) {
        ops.push({
          type: 'update',
          ref: doc(db, 'user_progress', d.id),
          data: {
            completedLessonIds: nextCompleted,
            lessonStars: nextStars,
            totalLessonsCompleted: nextTotal,
            overallMasteryPercentage: nextMastery,
          },
        });
      }
    }

    if (classroomsSnap) {
      for (const d of classroomsSnap.docs) {
        const assigned = normalizeStringArray(d.data().assignedUnitIds);
        if (assigned.some((uid) => unitIdSet.has(uid))) {
          ops.push({
            type: 'update',
            ref: doc(db, 'classrooms', d.id),
            data: { assignedUnitIds: assigned.filter((uid) => !unitIdSet.has(uid)) },
          });
        }
      }
    }

    await collectTelemetryDeleteOpsByField('lessonId', Array.from(removedLessonIds), ops);
    await commitBatchedOps(ops);
    clearTelemetryCaches();
    return targetUnitIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'learning_units/bulk_delete');
  }
}

export async function bulkDeleteLessons(): Promise<number> {
  try {
    const [lessonsSnap, activitiesSnap, usersSnap, progressSnap] = await Promise.all([
      getDocs(collection(db, 'lessons')),
      getDocs(collection(db, 'learning_activities')),
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'user_progress')),
    ]);

    const targetIds = lessonsSnap.docs.map((d) => d.id);
    if (targetIds.length === 0) return 0;

    const lessonIdSet = new Set(targetIds);
    const ops: BatchWriteOp[] = targetIds.map((id) => ({
      type: 'delete',
      ref: doc(db, 'lessons', id),
    }));

    for (const d of activitiesSnap.docs) {
      const lessonId = normalizeString(d.data().lessonId);
      if (lessonIdSet.has(lessonId)) {
        ops.push({ type: 'delete', ref: doc(db, 'learning_activities', d.id) });
      }
    }

    for (const d of usersSnap.docs) {
      const curLesson = normalizeString(d.data().currentLessonId);
      if (lessonIdSet.has(curLesson)) {
        ops.push({
          type: 'update',
          ref: doc(db, 'users', d.id),
          data: { currentLessonId: '' },
        });
      }
    }

    for (const d of progressSnap.docs) {
      const prog = mapUserProgressDoc(d.id, d.data());
      const hadRef =
        prog.completedLessonIds.some((lid) => lessonIdSet.has(lid)) ||
        Object.keys(prog.lessonStars).some((lid) => lessonIdSet.has(lid));
      const nextCompleted = prog.completedLessonIds.filter((lid) => !lessonIdSet.has(lid));
      const nextStars: Record<string, number> = {};
      for (const [lid, stars] of Object.entries(prog.lessonStars)) {
        if (!lessonIdSet.has(lid)) {
          nextStars[lid] = stars;
        }
      }
      if (
        hadRef ||
        prog.totalLessonsCompleted !== nextCompleted.length ||
        prog.overallMasteryPercentage !== 0
      ) {
        ops.push({
          type: 'update',
          ref: doc(db, 'user_progress', d.id),
          data: {
            completedLessonIds: nextCompleted,
            lessonStars: nextStars,
            totalLessonsCompleted: nextCompleted.length,
            overallMasteryPercentage: 0,
          },
        });
      }
    }

    await collectTelemetryDeleteOpsByField('lessonId', targetIds, ops);
    await commitBatchedOps(ops);
    clearTelemetryCaches();
    return targetIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'lessons/bulk_delete');
  }
}

const VALID_PRONUNCIATION_ALGORITHMS = new Set<PronunciationAlgorithm>([
  'dtw_hmm',
  'dtw_only',
  'hmm_only',
  'dtw',
  'hmm',
  'pitch',
]);

const VALID_SENTIMENT_MODELS = new Set<SentimentAnalysisModel>([
  'ensemble',
  'naive_bayes',
  'svm',
  'logistic_regression',
]);

export const DEFAULT_APP_SETTINGS: AppSettings = {
  pronunciationAlgorithm: 'dtw_hmm',
  sentimentAnalysisModel: 'ensemble',
  apifyEnabled: true,
  existsInFirestore: false,
};

function mapAppSettingsDoc(data: DocumentData | undefined, exists: boolean): AppSettings {
  if (!exists || !data) {
    return { ...DEFAULT_APP_SETTINGS };
  }

  const rawAlgo =
    typeof data.pronunciationAlgorithm === 'string'
      ? data.pronunciationAlgorithm
      : typeof data.pronunciation_algorithm === 'string'
        ? data.pronunciation_algorithm
        : 'dtw_hmm';

  const rawModel =
    typeof data.sentimentAnalysisModel === 'string'
      ? data.sentimentAnalysisModel
      : typeof data.sentiment_analysis_model === 'string'
        ? data.sentiment_analysis_model
        : 'ensemble';

  let updatedAt: string | undefined;
  const rawTs = data.updatedAt;
  if (rawTs && typeof rawTs === 'object' && 'toDate' in rawTs && typeof rawTs.toDate === 'function') {
    updatedAt = (rawTs.toDate() as Date).toISOString();
  } else if (typeof rawTs === 'string') {
    updatedAt = rawTs;
  }

  const normalizedModel = rawModel === 'bilstm' ? 'logistic_regression' : rawModel;

  return {
    pronunciationAlgorithm: VALID_PRONUNCIATION_ALGORITHMS.has(rawAlgo as PronunciationAlgorithm)
      ? (rawAlgo as PronunciationAlgorithm)
      : 'dtw_hmm',
    sentimentAnalysisModel: VALID_SENTIMENT_MODELS.has(normalizedModel as SentimentAnalysisModel)
      ? (normalizedModel as SentimentAnalysisModel)
      : 'ensemble',
    apifyEnabled: typeof data.apifyEnabled === 'boolean' ? data.apifyEnabled : true,
    updatedAt,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
    existsInFirestore: true,
  };
}

export function subscribeToAppSettings(
  onUpdate: (settings: AppSettings) => void,
  onError: (err: Error) => void
): () => void {
  const ref = doc(db, 'system_config', 'app_settings');
  return onSnapshot(
    ref,
    (snap) => {
      onUpdate(mapAppSettingsDoc(snap.data(), snap.exists()));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'system_config/app_settings');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchAppSettings(): Promise<AppSettings> {
  try {
    const snap = await getDoc(doc(db, 'system_config', 'app_settings'));
    return mapAppSettingsDoc(snap.data(), snap.exists());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'system_config/app_settings');
  }
}

export async function saveAppSettings(
  settings: Pick<AppSettings, 'pronunciationAlgorithm' | 'sentimentAnalysisModel' | 'apifyEnabled'>
): Promise<void> {
  try {
    const ref = doc(db, 'system_config', 'app_settings');
    await setDoc(
      ref,
      {
        pronunciationAlgorithm: settings.pronunciationAlgorithm,
        sentimentAnalysisModel: settings.sentimentAnalysisModel,
        apifyEnabled: settings.apifyEnabled,
        updatedAt: serverTimestamp(),
        updatedBy: auth.currentUser?.email ?? 'admin',
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system_config/app_settings');
  }
}

function mapAdminDoc(id: string, data: DocumentData): AdminRecord {
  const r = data.role;
  let normalizedRole: AdminRole = 'learner';
  if (r === 'admin' || r === 'superAdmin' || r === 'contentAdmin') {
    normalizedRole = 'admin';
  } else if (r === 'educator') {
    normalizedRole = 'educator';
  }
  const updatedRaw = data.updatedAt;
  const updatedAt =
    updatedRaw && typeof updatedRaw === 'object' && 'toDate' in updatedRaw
      ? (updatedRaw as { toDate: () => Date }).toDate().toISOString()
      : typeof updatedRaw === 'string'
        ? updatedRaw
        : undefined;
  const rawName =
    typeof data.name === 'string' && data.name.trim()
      ? data.name.trim()
      : typeof data.displayName === 'string' && data.displayName.trim()
        ? data.displayName.trim()
        : undefined;
  return {
    userId: id,
    role: normalizedRole,
    ...(rawName ? { name: rawName } : {}),
    email: typeof data.email === 'string' ? data.email : '',
    status: data.status === 'suspended' ? 'suspended' : 'active',
    mustChangePassword: data.mustChangePassword === true,
    tempPasswordExpiresAt:
      typeof data.tempPasswordExpiresAt === 'string' ? data.tempPasswordExpiresAt : undefined,
    updatedAt,
  };
}

export async function fetchFirstLoginState(uid: string): Promise<{
  mustChangePassword: boolean;
  tempPasswordExpiresAt?: string;
}> {
  if (!uid) return { mustChangePassword: false };
  try {
    const [adminSnap, userSnap] = await Promise.all([
      getDoc(doc(db, 'admins', uid)).catch(() => null),
      getDoc(doc(db, 'users', uid)).catch(() => null),
    ]);
    const adminData = adminSnap?.exists() ? adminSnap.data() : undefined;
    const userData = userSnap?.exists() ? userSnap.data() : undefined;
    const mustChangePassword =
      adminData?.mustChangePassword === true || userData?.mustChangePassword === true;
    const tempPasswordExpiresAt =
      typeof adminData?.tempPasswordExpiresAt === 'string'
        ? adminData.tempPasswordExpiresAt
        : typeof userData?.tempPasswordExpiresAt === 'string'
          ? userData.tempPasswordExpiresAt
          : undefined;
    return { mustChangePassword, tempPasswordExpiresAt };
  } catch {
    return { mustChangePassword: false };
  }
}

export async function clearMustChangePassword(uid: string): Promise<void> {
  if (!uid) return;
  const patch = {
    mustChangePassword: false,
    tempPasswordExpiresAt: null,
    updatedAt: serverTimestamp(),
  };

  const isNotFound = (err: unknown): boolean => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    return code === 'not-found' || code.endsWith('/not-found');
  };

  const results = await Promise.allSettled([
    updateDoc(doc(db, 'admins', uid), patch),
    updateDoc(doc(db, 'users', uid), patch),
  ]);

  const errors: unknown[] = [];
  for (const res of results) {
    if (res.status === 'rejected' && !isNotFound(res.reason)) {
      errors.push(res.reason);
    }
  }

  // Surface any real error (e.g., permission-denied) rather than silently treating partial clears as complete.
  if (errors.length > 0) {
    throw errors[0] instanceof Error ? errors[0] : new Error(String(errors[0]));
  }
}

export function subscribeToAdminRecords(
  onUpdate: (records: AdminRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  return onSnapshot(
    collection(db, 'admins'),
    (snap) => {
      onUpdate(snap.docs.map((d) => mapAdminDoc(d.id, d.data())));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'admins');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchAdminRecords(): Promise<AdminRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'admins'));
    return snap.docs.map((d) => mapAdminDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admins');
  }
}

export async function fetchAdminRoles(): Promise<Record<string, AdminRole>> {
  try {
    const records = await fetchAdminRecords();
    const roles: Record<string, AdminRole> = {};
    for (const rec of records) {
      roles[rec.userId] = rec.role;
    }
    return roles;
  } catch {
    return {};
  }
}

export async function setUserRole(
  userId: string,
  role: AdminRole,
  email?: string,
  status?: 'active' | 'suspended',
  name?: string
): Promise<void> {
  try {
    const ref = doc(db, 'admins', userId);
    const payload: Record<string, unknown> = {
      role,
      email: email ?? '',
      updatedAt: serverTimestamp(),
    };
    if (status === 'active' || status === 'suspended') {
      payload.status = status;
    }
    if (typeof name === 'string' && name.trim()) {
      payload.name = name.trim();
    }
    await setDoc(ref, payload, { merge: true });
    clearAdminRoleCache(userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${userId}`);
  }
}

export async function updateAdminProfileName(userId: string, name: string): Promise<void> {
  const cleanName = name.trim();
  if (!userId || !cleanName) return;
  try {
    await updateDoc(doc(db, 'admins', userId), {
      name: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking if user does not have write access to admins/{uid}
  }
}

export async function deleteAdminRecord(userId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'admins', userId));
    clearAdminRoleCache(userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${userId}`);
  }
}

export async function ensureUserDocument(
  user: User,
  fallbackName?: string
): Promise<void> {
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const displayName =
        fallbackName?.trim() ||
        user.displayName?.trim() ||
        user.email?.split('@')[0] ||
        'Lumad Lingua User';
      await setDoc(ref, {
        name: displayName,
        email: user.email ?? '',
        totalXp: 0,
        level: 1,
        streakDays: 0,
        currentUnitId: '',
        currentLessonId: '',
      });
    }
  } catch {
    // Non-blocking: ignore if Firestore rules restrict self-registration on users collection
  }
}

export interface BulkUnitsImportResult {
  created: number;
  updated: number;
  skipped: number;
}

export async function bulkImportUnits(
  units: LearningUnit[],
  mode: 'skipExisting' | 'overwriteExisting'
): Promise<BulkUnitsImportResult> {
  try {
    const snap = await getDocs(collection(db, 'learning_units'));
    const existingIds = new Set(snap.docs.map((d) => d.id));

    let created = 0;
    let updated = 0;
    let skipped = 0;

    const ops: { id: string; data: Record<string, unknown>; merge: boolean }[] = [];

    for (const unit of units) {
      const docId = unit.unitId.trim();
      if (!docId) {
        skipped += 1;
        continue;
      }

      const exists = existingIds.has(docId);
      if (exists && mode === 'skipExisting') {
        skipped += 1;
        continue;
      }

      const cleanData = stripIdField(
        unit as unknown as Record<string, unknown>,
        'unitId',
        'learning_units'
      );

      ops.push({
        id: docId,
        data: cleanData,
        merge: exists,
      });

      existingIds.add(docId);
      if (exists) {
        updated += 1;
      } else {
        created += 1;
      }
    }

    const CHUNK_SIZE = 450;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'learning_units', op.id);
        if (op.merge) {
          batch.set(ref, op.data, { merge: true });
        } else {
          batch.set(ref, op.data);
        }
      }
      await batch.commit();
    }

    return { created, updated, skipped };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'learning_units/bulk_import');
  }
}

export interface BulkLessonsImportResult {
  created: number;
  updated: number;
  skipped: number;
}

export async function bulkImportLessons(
  lessons: Lesson[],
  mode: 'skipExisting' | 'overwriteExisting'
): Promise<BulkLessonsImportResult> {
  try {
    const snap = await getDocs(collection(db, 'lessons'));
    const existingIds = new Set(snap.docs.map((d) => d.id));

    let created = 0;
    let updated = 0;
    let skipped = 0;

    const ops: { id: string; data: Record<string, unknown>; merge: boolean }[] = [];

    for (const lesson of lessons) {
      const docId = lesson.lessonId.trim();
      if (!docId) {
        skipped += 1;
        continue;
      }

      const exists = existingIds.has(docId);
      if (exists && mode === 'skipExisting') {
        skipped += 1;
        continue;
      }

      const cleanData = stripIdField(
        lesson as unknown as Record<string, unknown>,
        'lessonId',
        'lessons'
      );

      if (exists) {
        // Preserve existing lesson flashcards on metadata overwrite unless incoming payload provides flashcards
        if (!Array.isArray(lesson.flashcards) || lesson.flashcards.length === 0) {
          delete cleanData.flashcards;
        }
      } else if (!Array.isArray(cleanData.flashcards)) {
        cleanData.flashcards = [];
      }

      ops.push({
        id: docId,
        data: cleanData,
        merge: exists,
      });

      existingIds.add(docId);
      if (exists) {
        updated += 1;
      } else {
        created += 1;
      }
    }

    const CHUNK_SIZE = 450;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'lessons', op.id);
        if (op.merge) {
          batch.set(ref, op.data, { merge: true });
        } else {
          batch.set(ref, op.data);
        }
      }
      await batch.commit();
    }

    return { created, updated, skipped };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'lessons/bulk_import');
  }
}

export async function logSentimentResult(
  data: Omit<SentimentLog, 'id' | 'timestamp' | 'createdAt'>
): Promise<string> {
  try {
    const textVal = data.text ?? data.inputText ?? '';
    const colRef = collection(db, 'sentiment_logs');
    const docRef = await addDoc(colRef, {
      ...data,
      text: textVal,
      inputText: textVal,
      timestamp: serverTimestamp(),
      createdAt: new Date().toISOString(),
      userEmail: data.userEmail ?? auth.currentUser?.email ?? 'anonymous',
    });
    return docRef.id;
  } catch (error) {
    try {
      return await logSupabaseSentimentResult(data);
    } catch {
      handleFirestoreError(error, OperationType.WRITE, 'sentiment_logs/create');
      throw error;
    }
  }
}

export async function fetchSentimentLogs(): Promise<SentimentLog[]> {
  try {
    let snap;
    try {
      const orderedSnap = await getDocs(
        query(collection(db, 'sentiment_logs'), orderBy('createdAt', 'desc'), limit(250))
      );
      snap = orderedSnap;
    } catch {
      snap = await getDocs(query(collection(db, 'sentiment_logs'), limit(250)));
    }
    const logs: SentimentLog[] = [];
    snap.forEach((d) => {
      const data = d.data();
      const txt = data.text ?? data.inputText ?? data.input_text ?? '';
      logs.push({
        id: d.id,
        logId: d.id,
        text: txt,
        inputText: txt,
        detectedSentiment: data.detectedSentiment ?? data.detected_sentiment ?? 'neutral',
        confidenceScore: Number(data.confidenceScore ?? data.confidence_score ?? 0.85),
        languageClassification: data.languageClassification ?? data.language_classification ?? 'Mansaka',
        modelUsed: data.modelUsed ?? data.model_used ?? 'ensemble',
        userEmail: data.userEmail ?? data.user_email ?? 'anonymous',
        timestamp: data.timestamp,
        createdAt: data.createdAt ?? data.created_at ?? new Date().toISOString(),
      });
    });
    if (logs.length === 0) {
      const supLogs = await fetchSupabaseSentimentLogs();
      if (supLogs.length > 0) return supLogs;
    }
    return logs.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });
  } catch (error) {
    const supabaseLogs = await fetchSupabaseSentimentLogs();
    if (supabaseLogs.length > 0) return supabaseLogs;
    handleFirestoreError(error, OperationType.LIST, 'sentiment_logs/list');
    return [];
  }
}

const DATASET_CACHE_TTL_MS = 5 * 60 * 1000;
let sentimentDatasetsCache: { fetchedAt: number; datasets: SentimentDataset[] } | null = null;

export async function fetchSentimentDatasets(
  forceRefresh = false,
  retriedAfterSeed = false
): Promise<SentimentDataset[]> {
  if (
    !forceRefresh &&
    !retriedAfterSeed &&
    sentimentDatasetsCache &&
    Date.now() - sentimentDatasetsCache.fetchedAt < DATASET_CACHE_TTL_MS
  ) {
    return sentimentDatasetsCache.datasets;
  }
  try {
    const colRef = collection(db, 'sentiment_datasets');
    const snap = await getDocs(colRef);
    const datasets: SentimentDataset[] = [];
    snap.forEach((d) => {
      const data = d.data();
      datasets.push({
        datasetId: d.id,
        name: data.name ?? 'Default Dataset',
        description: data.description ?? '',
        keywordsPositive: Array.isArray(data.keywordsPositive) ? data.keywordsPositive : [],
        keywordsNegative: Array.isArray(data.keywordsNegative) ? data.keywordsNegative : [],
        keywordsNeutral: Array.isArray(data.keywordsNeutral) ? data.keywordsNeutral : [],
        ...(Array.isArray(data.customBenchmarks)
          ? { customBenchmarks: sanitizeCustomBenchmarkList(data.customBenchmarks) }
          : {}),
        isActive: Boolean(data.isActive ?? true),
        updatedAt: data.updatedAt,
        updatedBy: data.updatedBy,
      });
    });
    if (datasets.length === 0) {
      const supSets = await fetchSupabaseSentimentDatasets();
      if (supSets.length > 0) {
        sentimentDatasetsCache = { fetchedAt: Date.now(), datasets: supSets };
        return supSets;
      }
      if (!retriedAfterSeed) {
        await seedDefaultSentimentDatasets();
        return fetchSentimentDatasets(true, true);
      }
      return [];
    }
    sentimentDatasetsCache = { fetchedAt: Date.now(), datasets };
    return datasets;
  } catch (error) {
    const supabaseSets = await fetchSupabaseSentimentDatasets();
    if (supabaseSets.length > 0) {
      sentimentDatasetsCache = { fetchedAt: Date.now(), datasets: supabaseSets };
      return supabaseSets;
    }
    handleFirestoreError(error, OperationType.LIST, 'sentiment_datasets/list');
    return [];
  }
}

export async function saveSentimentDataset(dataset: SentimentDataset): Promise<void> {
  sentimentDatasetsCache = null;
  try {
    const ref = doc(db, 'sentiment_datasets', dataset.datasetId);
    await setDoc(
      ref,
      {
        name: dataset.name,
        description: dataset.description,
        keywordsPositive: dataset.keywordsPositive,
        keywordsNegative: dataset.keywordsNegative,
        keywordsNeutral: dataset.keywordsNeutral,
        ...(dataset.customBenchmarks !== undefined
          ? { customBenchmarks: sanitizeCustomBenchmarkList(dataset.customBenchmarks) }
          : {}),
        isActive: dataset.isActive,
        updatedAt: new Date().toISOString(),
        updatedBy: auth.currentUser?.email ?? 'admin',
      },
      { merge: true }
    );
  } catch (error) {
    try {
      await saveSupabaseSentimentDataset(dataset);
    } catch {
      handleFirestoreError(error, OperationType.WRITE, `sentiment_datasets/${dataset.datasetId}`);
    }
  }
}

export async function seedDefaultSentimentDatasets(): Promise<void> {
  try {
    const defaultSet: SentimentDataset = {
      datasetId: 'mansaka_sentiment_v1',
      name: 'Mansaka Sentiment Dictionary v1',
      description: 'Default Mansaka sentiment dictionary and training keywords for classifying Mansaka and Mixed Mansaka learner text.',
      keywordsPositive: [
        'maayad', 'madyaw', 'madayaw', 'gayed', 'saramat', 'salamat', 'maupay', 'mayad',
        'bilib', 'nalipay', 'malipayon', 'masadya', 'marig-on', 'gihigugma', 'paglaum', 'malimpyo'
      ],
      keywordsNegative: [
        'lisud', 'pait', 'buwas', 'kapoy', 'masakit', 'way labot',
        'marat', 'masamok', 'samok', 'mabudlay', 'kasakit', 'gugulba'
      ],
      keywordsNeutral: [
        'yang', 'dii', 'kini', 'kana', 'adto', 'yadto',
        'ngona', 'kanami', 'kaninyo', 'banwa', 'baray', 'tanan'
      ],
      isActive: true,
      updatedAt: new Date().toISOString(),
      updatedBy: 'system',
    };
    const ref = doc(db, 'sentiment_datasets', defaultSet.datasetId);
    await setDoc(ref, defaultSet, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'sentiment_datasets/seed');
  }
}

export interface ApifyTokenValidationResult {
  valid: boolean;
  configured: boolean;
  statusCode?: number;
  reason?: string;
  tokenCount?: number;
  maskedToken?: string | null;
  username?: string;
}

/**
 * Validates admin authorization, Firestore Apify enablement, optional token format,
 * and live server Apify API token status before running scraper requests.
 */
export async function validateApifyApiToken(
  tokenOverride?: string
): Promise<ApifyTokenValidationResult> {
  const user = auth.currentUser;
  if (!user) {
    return {
      valid: false,
      configured: false,
      statusCode: 401,
      reason: 'Sign in as an administrator before running Apify scraper requests.',
    };
  }

  const role = await resolveAdminRole(user);
  if (role !== 'admin') {
    return {
      valid: false,
      configured: false,
      statusCode: 403,
      reason: 'Administrator privileges are required to run Apify scrapers (HTTP 403).',
    };
  }

  try {
    const settings = await fetchAppSettings();
    if (!settings.apifyEnabled) {
      return {
        valid: false,
        configured: false,
        statusCode: 403,
        reason: 'Apify scraper integration is disabled in System Settings.',
      };
    }
  } catch {
    // Proceed to backend validation if settings read transiently fails
  }

  if (tokenOverride !== undefined) {
    const trimmed = tokenOverride.trim();
    if (!trimmed) {
      return {
        valid: false,
        configured: false,
        statusCode: 400,
        reason: 'Apify API token cannot be empty.',
      };
    }
    if (trimmed.length < 12 || /\s/.test(trimmed)) {
      return {
        valid: false,
        configured: false,
        statusCode: 400,
        reason: 'Invalid Apify API token format. Tokens must contain no spaces and at least 12 characters.',
      };
    }
  }

  try {
    const idToken = await user.getIdToken();
    const headers: Record<string, string> = {};
    if (idToken) {
      headers['X-Firebase-Token'] = idToken;
    }

    const res =
      tokenOverride !== undefined
        ? await fetch('/api/apify/validate', {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiToken: tokenOverride.trim() }),
          })
        : await fetch('/api/apify/validate', { headers });

    const raw = await res.text().catch(() => '');
    let parsed: Partial<ApifyTokenValidationResult> & { error?: string } = {};
    if (raw.trim()) {
      try {
        parsed = JSON.parse(raw) as Partial<ApifyTokenValidationResult> & { error?: string };
      } catch {
        parsed = {};
      }
    }

    if (!res.ok) {
      const htmlSnippet = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const proxyForbiddenMsg =
        res.status === 403 && !parsed.reason && !parsed.error && /403\s*forbidden/i.test(htmlSnippet)
          ? 'Request blocked by the hosting proxy (HTTP 403 Forbidden). Reload the app page to refresh your session cookie, or sign in with an administrator account.'
          : undefined;
      return {
        valid: false,
        configured: Boolean(parsed.configured),
        statusCode: res.status,
        reason:
          parsed.reason ||
          parsed.error ||
          proxyForbiddenMsg ||
          `Apify token validation failed (HTTP ${res.status}).`,
      };
    }

    return {
      valid: Boolean(parsed.valid),
      configured: Boolean(parsed.configured),
      statusCode: parsed.statusCode ?? (parsed.valid ? 200 : 400),
      reason: parsed.reason,
      tokenCount: parsed.tokenCount,
      maskedToken: parsed.maskedToken ?? null,
      username: parsed.username,
    };
  } catch (err) {
    return {
      valid: false,
      configured: false,
      statusCode: 502,
      reason: err instanceof Error ? err.message : 'Unable to validate Apify API token.',
    };
  }
}

function mapNotificationDoc(id: string, data: DocumentData): AppNotification {
  const createdRaw = data.createdAt;
  const createdAt =
    typeof createdRaw === 'string' && createdRaw.trim()
      ? createdRaw
      : createdRaw && typeof createdRaw === 'object' && 'toDate' in createdRaw
        ? (createdRaw as { toDate: () => Date }).toDate().toISOString()
        : new Date().toISOString();

  const catRaw = data.category;
  const category: NotificationCategory =
    catRaw === 'curriculum' ||
    catRaw === 'users' ||
    catRaw === 'security' ||
    catRaw === 'sentiment' ||
    catRaw === 'system'
      ? catRaw
      : 'system';

  return {
    id,
    title: normalizeString(data.title, 'System Notification'),
    message: normalizeString(data.message),
    category,
    targetSection:
      typeof data.targetSection === 'string'
        ? (data.targetSection as AppNotification['targetSection'])
        : undefined,
    actorEmail: typeof data.actorEmail === 'string' ? data.actorEmail : undefined,
    recipientRoles: Array.isArray(data.recipientRoles)
      ? (data.recipientRoles.filter(
          (r): r is AdminRole => r === 'admin' || r === 'educator' || r === 'learner'
        ) as AdminRole[])
      : undefined,
    recipientUid: typeof data.recipientUid === 'string' ? data.recipientUid : undefined,
    source:
      data.source === 'sse' || data.source === 'cron' || data.source === 'firestore'
        ? data.source
        : 'firestore',
    readBy: normalizeStringArray(data.readBy),
    createdAt,
  };
}

export function subscribeToNotifications(
  onUpdate: (items: AppNotification[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => mapNotificationDoc(d.id, d.data())));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'notifications');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createAppNotification(input: {
  title: string;
  message: string;
  category: NotificationCategory;
  targetSection?: AppNotification['targetSection'];
  actorEmail?: string;
  recipientRoles?: AdminRole[];
  recipientUid?: string;
}): Promise<AppNotification> {
  const createdAt = new Date().toISOString();
  const actorEmail = input.actorEmail ?? auth.currentUser?.email ?? undefined;
  const payload = {
    title: input.title.trim(),
    message: input.message.trim(),
    category: input.category,
    ...(input.targetSection ? { targetSection: input.targetSection } : {}),
    ...(actorEmail ? { actorEmail } : {}),
    ...(input.recipientRoles && input.recipientRoles.length > 0
      ? { recipientRoles: input.recipientRoles }
      : {}),
    ...(input.recipientUid ? { recipientUid: input.recipientUid } : {}),
    source: 'firestore' as const,
    readBy: [] as string[],
    createdAt,
  };
  try {
    const docRef = await addDoc(collection(db, 'notifications'), payload);
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'notifications');
  }
}

export async function markNotificationRead(notificationId: string, uid: string): Promise<void> {
  if (!notificationId || !uid) return;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      readBy: arrayUnion(uid),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(
  notificationIds: string[],
  uid: string
): Promise<void> {
  if (!uid || notificationIds.length === 0) return;
  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < notificationIds.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const id of notificationIds.slice(i, i + CHUNK_SIZE)) {
        batch.update(doc(db, 'notifications', id), { readBy: arrayUnion(uid) });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications/mark_all_read');
  }
}

function mapAuditLogDoc(id: string, data: DocumentData): AuditLogEntry {
  const createdRaw = data.createdAt;
  const createdAt =
    typeof createdRaw === 'string' && createdRaw.trim()
      ? createdRaw
      : createdRaw && typeof createdRaw === 'object' && 'toDate' in createdRaw
        ? (createdRaw as { toDate: () => Date }).toDate().toISOString()
        : new Date().toISOString();

  const rawAction = data.action;
  const action: AuditActionType =
    rawAction === 'create' ||
    rawAction === 'update' ||
    rawAction === 'delete' ||
    rawAction === 'role_change' ||
    rawAction === 'bulk_import' ||
    rawAction === 'bulk_delete' ||
    rawAction === 'settings_update' ||
    rawAction === 'seed_reset' ||
    rawAction === 'auth_action' ||
    rawAction === 'login' ||
    rawAction === 'logout' ||
    rawAction === 'register' ||
    rawAction === 'sentiment_action'
      ? rawAction
      : 'update';

  const rawRole = data.actorRole;
  const actorRole: AdminRole =
    rawRole === 'admin' || rawRole === 'educator' || rawRole === 'learner' ? rawRole : 'admin';

  return {
    id,
    action,
    collection: normalizeString(data.collection, 'system'),
    targetId: typeof data.targetId === 'string' ? data.targetId : undefined,
    summary: normalizeString(data.summary),
    actorUid: normalizeString(data.actorUid),
    actorName: typeof data.actorName === 'string' && data.actorName.trim() ? data.actorName.trim() : undefined,
    actorEmail: normalizeString(data.actorEmail, 'unknown'),
    actorRole,
    status: data.status === 'failed' ? 'failed' : 'success',
    details:
      data.details && typeof data.details === 'object' && !Array.isArray(data.details)
        ? (data.details as Record<string, unknown>)
        : undefined,
    createdAt,
  };
}

export function subscribeToAuditLogs(
  onUpdate: (entries: AuditLogEntry[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => mapAuditLogDoc(d.id, d.data())));
    },
    (error) => {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (msg.includes('permission') || msg.includes('insufficient')) {
        onUpdate([]);
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, 'audit_logs');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchAuditLogs(pageSize = 100): Promise<AuditLogEntry[]> {
  try {
    const q = query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(pageSize));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapAuditLogDoc(d.id, d.data()));
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    if (msg.includes('permission') || msg.includes('insufficient')) {
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, 'audit_logs');
  }
}

export async function fetchAuditLogsPage(options?: {
  pageSize?: number;
  cursorIso?: string;
}): Promise<{ entries: AuditLogEntry[]; hasMore: boolean; nextCursorIso?: string }> {
  const pageSize = Math.max(1, Math.min(250, options?.pageSize ?? 100));
  try {
    const baseConstraints = [orderBy('createdAt', 'desc') as ReturnType<typeof orderBy>];
    const q = options?.cursorIso
      ? query(
          collection(db, 'audit_logs'),
          ...baseConstraints,
          startAfter(Timestamp.fromDate(new Date(options.cursorIso))),
          limit(pageSize + 1)
        )
      : query(collection(db, 'audit_logs'), ...baseConstraints, limit(pageSize + 1));

    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const entries = docs.map((d) => mapAuditLogDoc(d.id, d.data()));
    return {
      entries,
      hasMore,
      nextCursorIso: entries.length > 0 ? entries[entries.length - 1].createdAt : undefined,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    if (msg.includes('permission') || msg.includes('insufficient')) {
      return { entries: [], hasMore: false };
    }
    handleFirestoreError(error, OperationType.LIST, 'audit_logs');
  }
}

export async function recordAuditLog(input: {
  action: AuditActionType;
  collection: string;
  targetId?: string;
  summary: string;
  actorRole: AdminRole;
  actorName?: string;
  status?: 'success' | 'failed';
  details?: Record<string, unknown>;
}): Promise<AuditLogEntry> {
  const createdAt = new Date().toISOString();
  const actorUid = auth.currentUser?.uid ?? 'unknown';
  const actorEmail = auth.currentUser?.email ?? 'unknown';
  const actorName =
    input.actorName?.trim() ||
    auth.currentUser?.displayName?.trim() ||
    (actorEmail !== 'unknown' ? actorEmail.split('@')[0] : 'System User');
  const status: 'success' | 'failed' = input.status === 'failed' ? 'failed' : 'success';
  const payload = {
    action: input.action,
    collection: input.collection,
    ...(input.targetId ? { targetId: input.targetId } : {}),
    summary: input.summary,
    actorUid,
    actorName,
    actorEmail,
    actorRole: input.actorRole,
    status,
    ...(input.details ? { details: input.details } : {}),
    createdAt,
  };
  try {
    const docRef = await addDoc(collection(db, 'audit_logs'), payload);
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'audit_logs');
  }
}

function parseTelemetryTimestamp(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) return raw;
  if (raw && typeof raw === 'object' && 'toDate' in raw) {
    try {
      return (raw as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  return new Date().toISOString();
}

const TELEMETRY_CACHE_TTL_MS = 5 * 60 * 1000;

export interface TelemetryFetchOptions {
  forceRefresh?: boolean;
  scopedUserIds?: string[];
}

interface TelemetryCacheEntry<T> {
  cacheKey: string;
  fetchedAt: number;
  records: T[];
  restricted: boolean;
  truncated: boolean;
}

let quizAttemptsCache: TelemetryCacheEntry<QuizAttemptRecord> | null = null;
let pronunciationAttemptsCache: TelemetryCacheEntry<PronunciationAttemptRecord> | null = null;

export function clearTelemetryCaches(): void {
  quizAttemptsCache = null;
  pronunciationAttemptsCache = null;
  sentimentDatasetsCache = null;
}

function normalizeTelemetryOptions(
  arg?: boolean | TelemetryFetchOptions
): { forceRefresh: boolean; scopedUserIds?: string[]; cacheKey: string } {
  const forceRefresh = typeof arg === 'boolean' ? arg : Boolean(arg?.forceRefresh);
  const rawScoped = typeof arg === 'object' ? arg?.scopedUserIds : undefined;
  const uid = auth.currentUser?.uid?.trim() || 'anon';
  if (rawScoped === undefined) {
    return { forceRefresh, scopedUserIds: undefined, cacheKey: `${uid}::global` };
  }
  const normalizedIds = Array.from(new Set(rawScoped.map((s) => s.trim()).filter(Boolean))).sort();
  return {
    forceRefresh,
    scopedUserIds: normalizedIds,
    cacheKey: `${uid}::${normalizedIds.join(',')}`,
  };
}

async function fetchLatestTelemetryDocs(collectionName: string, maxDocs = 500) {
  try {
    return await getDocs(
      query(collection(db, collectionName), orderBy('createdAt', 'desc'), limit(maxDocs))
    );
  } catch {
    // Fallback if field/index differs on legacy documents
    return getDocs(query(collection(db, collectionName), limit(maxDocs)));
  }
}

async function fetchTelemetryDocsForScope(
  collectionName: string,
  scopedUserIds?: string[]
): Promise<{
  docs: QueryDocumentSnapshot<DocumentData>[];
  truncated: boolean;
}> {
  const GLOBAL_LIMIT = 500;
  const CHUNK_DOC_LIMIT = 300;
  if (scopedUserIds === undefined) {
    const snap = await fetchLatestTelemetryDocs(collectionName, GLOBAL_LIMIT);
    return {
      docs: snap.docs,
      truncated: snap.docs.length >= GLOBAL_LIMIT,
    };
  }
  if (scopedUserIds.length === 0) {
    return { docs: [], truncated: false };
  }
  const CHUNK_SIZE = 30; // Firestore 'in' filter supports up to 30 values per query
  try {
    const chunks: string[][] = [];
    for (let i = 0; i < scopedUserIds.length; i += CHUNK_SIZE) {
      chunks.push(scopedUserIds.slice(i, i + CHUNK_SIZE));
    }
    const snaps = await Promise.all(
      chunks.map(async (chunk) => {
        try {
          return await getDocs(
            query(
              collection(db, collectionName),
              where('userId', 'in', chunk),
              orderBy('createdAt', 'desc'),
              limit(CHUNK_DOC_LIMIT)
            )
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message.toLowerCase() : '';
          // Only fall back when a composite index on (userId, createdAt) is missing
          if (msg.includes('index') || msg.includes('failed-precondition')) {
            return getDocs(
              query(collection(db, collectionName), where('userId', 'in', chunk), limit(CHUNK_DOC_LIMIT))
            );
          }
          throw err;
        }
      })
    );
    const seen = new Set<string>();
    const docs: QueryDocumentSnapshot<DocumentData>[] = [];
    let truncated = false;
    for (const snap of snaps) {
      if (snap.docs.length >= CHUNK_DOC_LIMIT) {
        truncated = true;
      }
      for (const d of snap.docs) {
        if (!seen.has(d.id)) {
          seen.add(d.id);
          docs.push(d);
        }
      }
    }
    return { docs, truncated };
  } catch (err) {
    // Never fall back to unscoped telemetry when scopedUserIds is specified.
    throw err;
  }
}

export async function fetchQuizAttempts(
  options: boolean | TelemetryFetchOptions = false
): Promise<{
  records: QuizAttemptRecord[];
  restricted: boolean;
  truncated?: boolean;
}> {
  const { forceRefresh, scopedUserIds, cacheKey } = normalizeTelemetryOptions(options);
  if (scopedUserIds !== undefined && scopedUserIds.length === 0) {
    return { records: [], restricted: false, truncated: false };
  }
  if (
    !forceRefresh &&
    quizAttemptsCache &&
    quizAttemptsCache.cacheKey === cacheKey &&
    Date.now() - quizAttemptsCache.fetchedAt < TELEMETRY_CACHE_TTL_MS
  ) {
    return {
      records: quizAttemptsCache.records,
      restricted: quizAttemptsCache.restricted,
      truncated: quizAttemptsCache.truncated,
    };
  }
  try {
    const { docs, truncated } = await fetchTelemetryDocsForScope('quiz_attempts', scopedUserIds);
    const records: QuizAttemptRecord[] = docs.map((d) => {
      const data = d.data();
      const totalQuestions = Math.max(
        1,
        normalizeNumber(data.totalQuestions ?? data.total_questions ?? data.total, 1)
      );
      const correctCount = Math.max(
        0,
        normalizeNumber(data.correctCount ?? data.correct_count ?? data.correct, 0)
      );
      const rawScore =
        typeof data.scorePercentage === 'number'
          ? data.scorePercentage
          : typeof data.score_percentage === 'number'
            ? data.score_percentage
            : typeof data.score === 'number'
              ? data.score
              : typeof data.accuracy === 'number'
                ? data.accuracy
                : Math.round((correctCount / totalQuestions) * 100);
      const scorePercentage = Math.min(100, Math.max(0, Number(rawScore) || 0));
      const rawType = data.activityType ?? data.activity_type ?? data.type;
      const activityType = VALID_ACTIVITY_TYPES.has(rawType as ActivityType)
        ? (rawType as ActivityType)
        : undefined;

      return {
        attemptId: d.id,
        userId: normalizeString(data.userId ?? data.user_id ?? data.uid),
        lessonId: normalizeString(data.lessonId ?? data.lesson_id),
        activityId:
          typeof (data.activityId ?? data.activity_id) === 'string'
            ? String(data.activityId ?? data.activity_id)
            : undefined,
        activityType,
        scorePercentage,
        correctCount,
        totalQuestions,
        xpEarned: Math.max(0, normalizeNumber(data.xpEarned ?? data.xp_earned ?? data.xp, 0)),
        durationSeconds:
          typeof (data.durationSeconds ?? data.duration_seconds) === 'number'
            ? Number(data.durationSeconds ?? data.duration_seconds)
            : undefined,
        passed:
          typeof data.passed === 'boolean' ? data.passed : scorePercentage >= 70,
        createdAt: parseTelemetryTimestamp(data.createdAt ?? data.created_at ?? data.timestamp),
      };
    });
    records.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    quizAttemptsCache = { cacheKey, fetchedAt: Date.now(), records, restricted: false, truncated };
    return { records, restricted: false, truncated };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const restricted =
      msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
    return { records: [], restricted, truncated: false };
  }
}

export async function fetchPronunciationAttempts(
  options: boolean | TelemetryFetchOptions = false
): Promise<{
  records: PronunciationAttemptRecord[];
  restricted: boolean;
  truncated?: boolean;
}> {
  const { forceRefresh, scopedUserIds, cacheKey } = normalizeTelemetryOptions(options);
  if (scopedUserIds !== undefined && scopedUserIds.length === 0) {
    return { records: [], restricted: false, truncated: false };
  }
  if (
    !forceRefresh &&
    pronunciationAttemptsCache &&
    pronunciationAttemptsCache.cacheKey === cacheKey &&
    Date.now() - pronunciationAttemptsCache.fetchedAt < TELEMETRY_CACHE_TTL_MS
  ) {
    return {
      records: pronunciationAttemptsCache.records,
      restricted: pronunciationAttemptsCache.restricted,
      truncated: pronunciationAttemptsCache.truncated,
    };
  }
  try {
    const { docs, truncated } = await fetchTelemetryDocsForScope(
      'pronunciation_attempts',
      scopedUserIds
    );
    const records: PronunciationAttemptRecord[] = docs.map((d) => {
      const data = d.data();
      const rawAcc =
        data.accuracyScore ?? data.accuracy_score ?? data.accuracy ?? data.score ?? 0;
      const numericAcc = Number(rawAcc);
      // Support both 0..1 ratios and 0..100 percentages cleanly
      const scaledAcc =
        Number.isFinite(numericAcc) && numericAcc > 0 && numericAcc <= 1
          ? numericAcc * 100
          : numericAcc;
      const accuracyScore = Math.min(100, Math.max(0, Number(scaledAcc) || 0));

      return {
        attemptId: d.id,
        userId: normalizeString(data.userId ?? data.user_id ?? data.uid),
        lessonId:
          typeof (data.lessonId ?? data.lesson_id) === 'string'
            ? String(data.lessonId ?? data.lesson_id)
            : undefined,
        activityId:
          typeof (data.activityId ?? data.activity_id) === 'string'
            ? String(data.activityId ?? data.activity_id)
            : undefined,
        targetMansaka: normalizeString(
          data.targetMansaka ?? data.target_mansaka ?? data.targetWord ?? data.word ?? data.phrase,
          'Unknown phrase'
        ),
        accuracyScore,
        algorithm:
          typeof (data.algorithm ?? data.pronunciationAlgorithm ?? data.model) === 'string'
            ? String(data.algorithm ?? data.pronunciationAlgorithm ?? data.model)
            : undefined,
        durationMs:
          typeof (data.durationMs ?? data.duration_ms) === 'number'
            ? Number(data.durationMs ?? data.duration_ms)
            : undefined,
        createdAt: parseTelemetryTimestamp(data.createdAt ?? data.created_at ?? data.timestamp),
      };
    });
    records.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    pronunciationAttemptsCache = {
      cacheKey,
      fetchedAt: Date.now(),
      records,
      restricted: false,
      truncated,
    };
    return { records, restricted: false, truncated };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const restricted =
      msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
    return { records: [], restricted, truncated: false };
  }
}

const LOCAL_AUDIO_META_KEY = 'lumad_audio_recordings_meta_v1';
const LOCAL_AUDIO_META_FETCHED_AT_KEY = 'lumad_audio_recordings_meta_fetched_at_v1';
const AUDIO_META_CACHE_TTL_MS = 10 * 60 * 1000;

function getScopedAudioMetaKey(): string {
  const uid = auth.currentUser?.uid?.trim();
  return uid ? `${LOCAL_AUDIO_META_KEY}_${uid}` : LOCAL_AUDIO_META_KEY;
}

function getScopedAudioMetaFetchedAtKey(): string {
  const uid = auth.currentUser?.uid?.trim();
  return uid ? `${LOCAL_AUDIO_META_FETCHED_AT_KEY}_${uid}` : LOCAL_AUDIO_META_FETCHED_AT_KEY;
}

function readLocalAudioMetadata(): Record<string, AudioRecordingMetadata> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(getScopedAudioMetaKey());
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, AudioRecordingMetadata>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function readLocalAudioMetadataFetchedAt(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(getScopedAudioMetaFetchedAtKey());
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

function writeLocalAudioMetadata(
  map: Record<string, AudioRecordingMetadata>,
  stampFetchedAt = false
): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getScopedAudioMetaKey(), JSON.stringify(map));
    if (stampFetchedAt) {
      localStorage.setItem(getScopedAudioMetaFetchedAtKey(), String(Date.now()));
    }
  } catch {
    // Ignore localStorage quota errors
  }
}

export async function fetchAudioRecordingsMetadata(forceRefresh = false): Promise<{
  records: Record<string, AudioRecordingMetadata>;
  restricted: boolean;
}> {
  const localMap = readLocalAudioMetadata();
  if (
    !forceRefresh &&
    Object.keys(localMap).length > 0 &&
    Date.now() - readLocalAudioMetadataFetchedAt() < AUDIO_META_CACHE_TTL_MS
  ) {
    return { records: localMap, restricted: false };
  }
  try {
    const snap = await getDocs(query(collection(db, 'audio_recordings'), limit(2000)));
    const merged: Record<string, AudioRecordingMetadata> = { ...localMap };
    for (const d of snap.docs) {
      const data = d.data();
      const assetPath = normalizeString(data.assetPath).trim();
      if (!assetPath) continue;
      const durationRaw = Number(data.durationSeconds);
      merged[assetPath] = {
        recordingId: d.id,
        assetPath,
        speakerName: normalizeString(data.speakerName),
        dialect: normalizeString(data.dialect),
        durationSeconds:
          Number.isFinite(durationRaw) && durationRaw >= 0 ? durationRaw : undefined,
        notes: typeof data.notes === 'string' && data.notes.trim() ? data.notes.trim() : undefined,
        isArchived: Boolean(data.isArchived),
        uploadedBy: typeof data.uploadedBy === 'string' ? data.uploadedBy : undefined,
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
      };
    }
    writeLocalAudioMetadata(merged, true);
    return { records: merged, restricted: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const restricted =
      msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
    return { records: localMap, restricted };
  }
}

export async function saveAudioRecordingMetadata(
  input: Omit<AudioRecordingMetadata, 'recordingId' | 'updatedAt'> & {
    recordingId?: string;
    updatedAt?: string;
  }
): Promise<{ record: AudioRecordingMetadata; restricted: boolean }> {
  const assetPath = input.assetPath.trim();
  const recordingId = input.recordingId?.trim() || toAudioMetadataDocId(assetPath);
  const nowIso = new Date().toISOString();
  const record: AudioRecordingMetadata = {
    recordingId,
    assetPath,
    speakerName: input.speakerName.trim(),
    dialect: input.dialect.trim(),
    ...(typeof input.durationSeconds === 'number' && Number.isFinite(input.durationSeconds)
      ? { durationSeconds: Math.round(input.durationSeconds * 10) / 10 }
      : {}),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    isArchived: Boolean(input.isArchived),
    uploadedBy: input.uploadedBy ?? auth.currentUser?.email ?? undefined,
    createdAt: input.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  const localMap = readLocalAudioMetadata();
  localMap[assetPath] = record;
  writeLocalAudioMetadata(localMap);

  try {
    const firestorePayload: Record<string, unknown> = {
      assetPath: record.assetPath,
      speakerName: record.speakerName,
      dialect: record.dialect,
      isArchived: record.isArchived,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      notes: record.notes ?? '',
      ...(typeof record.durationSeconds === 'number'
        ? { durationSeconds: record.durationSeconds }
        : {}),
      ...(record.uploadedBy ? { uploadedBy: record.uploadedBy } : {}),
    };
    await setDoc(doc(db, 'audio_recordings', recordingId), firestorePayload, { merge: true });
    return { record, restricted: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const restricted =
      msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
    if (restricted) {
      return { record, restricted: true };
    }
    throw err;
  }
}

export async function deleteAudioRecordingMetadata(assetPath: string): Promise<void> {
  const cleanPath = assetPath.trim();
  if (!cleanPath) return;

  const localMap = readLocalAudioMetadata();
  if (cleanPath in localMap) {
    delete localMap[cleanPath];
    writeLocalAudioMetadata(localMap);
  }

  try {
    await deleteDoc(doc(db, 'audio_recordings', toAudioMetadataDocId(cleanPath)));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.toLowerCase().includes('permission') && !msg.toLowerCase().includes('insufficient')) {
      throw err;
    }
  }
}

export async function bulkUpdateVocabularyAudioReferences(
  updates: Array<{
    wordId: string;
    audioUrl: string;
    audioRecordings: VocabularyAudioReference[];
  }>
): Promise<void> {
  if (updates.length === 0) return;
  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const synced = syncVocabularyPrimaryAudio(item.audioRecordings, item.audioUrl);
        batch.update(doc(db, 'vocabulary', item.wordId), {
          audioUrl: synced.audioUrl,
          audioRecordings: synced.audioRecordings,
        });
      }
      await batch.commit();
    }
    await bumpVocabularyVersionMarker();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'vocabulary/audio_references');
  }
}

export async function bulkUpdateActivityAudioPaths(
  updates: Array<{ activityId: string; audioAssetPath: string }>
): Promise<void> {
  if (updates.length === 0) return;
  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.update(doc(db, 'learning_activities', item.activityId), {
          audioAssetPath: item.audioAssetPath,
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'learning_activities/audio_paths');
  }
}

export async function bulkUpdateLessonFlashcardAudioPaths(
  updates: Array<{ lessonId: string; flashcards: LessonFlashcard[] }>
): Promise<void> {
  if (updates.length === 0) return;
  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.update(doc(db, 'lessons', item.lessonId), {
          flashcards: item.flashcards,
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'lessons/flashcard_audio_paths');
  }
}

export async function purgeAuditLogsOlderThan(
  cutoffIso: string
): Promise<{ deletedCount: number; purgedLogs: AuditLogEntry[] }> {
  try {
    const q = query(
      collection(db, 'audit_logs'),
      where('createdAt', '<', cutoffIso),
      limit(500)
    );
    const snap = await getDocs(q);
    const purgedLogs = snap.docs.map((d) => mapAuditLogDoc(d.id, d.data()));
    if (snap.docs.length === 0) {
      return { deletedCount: 0, purgedLogs: [] };
    }

    const CHUNK_SIZE = 400;
    for (let i = 0; i < snap.docs.length; i += CHUNK_SIZE) {
      const chunk = snap.docs.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const d of chunk) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }

    return { deletedCount: snap.docs.length, purgedLogs };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'audit_logs');
  }
}

const LOCAL_PRON_CALIBRATION_KEY = 'lumad_pronunciation_calibration_v1';

export function sanitizePronunciationCalibrationMap(
  raw: unknown
): Record<string, PronunciationCalibrationEntry> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, PronunciationCalibrationEntry> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const item = val as Record<string, unknown>;
    const attemptId =
      typeof item.attemptId === 'string' && item.attemptId.trim() ? item.attemptId.trim() : key.trim();
    if (!attemptId || typeof item.expectedPass !== 'boolean') continue;
    const modelScore =
      typeof item.modelScore === 'number' && Number.isFinite(item.modelScore)
        ? Math.min(100, Math.max(0, item.modelScore))
        : 0;
    const cleaned: PronunciationCalibrationEntry = {
      attemptId,
      targetMansaka:
        typeof item.targetMansaka === 'string' && item.targetMansaka.trim()
          ? item.targetMansaka.trim()
          : 'Unknown phrase',
      algorithm:
        typeof item.algorithm === 'string' && item.algorithm.trim()
          ? item.algorithm.trim()
          : 'dtw_hmm',
      modelScore,
      expectedPass: item.expectedPass,
      updatedAt:
        typeof item.updatedAt === 'string' && item.updatedAt.trim()
          ? item.updatedAt.trim()
          : new Date().toISOString(),
    };
    if (typeof item.humanScore === 'number' && Number.isFinite(item.humanScore)) {
      cleaned.humanScore = Math.min(100, Math.max(0, Math.round(item.humanScore)));
    }
    if (typeof item.reviewerNote === 'string' && item.reviewerNote.trim()) {
      cleaned.reviewerNote = item.reviewerNote.trim().slice(0, 300);
    }
    if (typeof item.reviewedBy === 'string' && item.reviewedBy.trim()) {
      cleaned.reviewedBy = item.reviewedBy.trim();
    }
    result[attemptId] = cleaned;
  }
  return result;
}

function readLocalPronCalibration(): Record<string, PronunciationCalibrationEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_PRON_CALIBRATION_KEY);
    if (!raw) return {};
    return sanitizePronunciationCalibrationMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeLocalPronCalibration(entries: Record<string, PronunciationCalibrationEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_PRON_CALIBRATION_KEY, JSON.stringify(entries));
  } catch {
    // Ignore browser quota errors
  }
}

export function mergePronunciationCalibrationMaps(
  remote: Record<string, PronunciationCalibrationEntry>,
  local: Record<string, PronunciationCalibrationEntry>
): Record<string, PronunciationCalibrationEntry> {
  const merged: Record<string, PronunciationCalibrationEntry> = { ...remote };
  for (const [id, localItem] of Object.entries(local)) {
    const remoteItem = merged[id];
    if (!remoteItem) {
      merged[id] = localItem;
      continue;
    }
    const localTs = Date.parse(localItem.updatedAt || '');
    const remoteTs = Date.parse(remoteItem.updatedAt || '');
    if (!Number.isNaN(localTs) && (Number.isNaN(remoteTs) || localTs > remoteTs)) {
      merged[id] = localItem;
    }
  }
  return merged;
}

export async function fetchPronunciationCalibration(): Promise<{
  entries: Record<string, PronunciationCalibrationEntry>;
  cloudAvailable: boolean;
}> {
  const local = readLocalPronCalibration();
  try {
    const snap = await getDoc(doc(db, 'system_config', 'pronunciation_calibration'));
    const remote = snap.exists()
      ? sanitizePronunciationCalibrationMap(snap.data()?.entries)
      : {};
    const merged = mergePronunciationCalibrationMaps(remote, local);
    writeLocalPronCalibration(merged);
    return { entries: merged, cloudAvailable: true };
  } catch {
    return { entries: local, cloudAvailable: false };
  }
}

export async function savePronunciationCalibration(
  entries: Record<string, PronunciationCalibrationEntry>
): Promise<{ savedToCloud: boolean }> {
  const sanitized = sanitizePronunciationCalibrationMap(entries);
  writeLocalPronCalibration(sanitized);
  try {
    await setDoc(
      doc(db, 'system_config', 'pronunciation_calibration'),
      {
        entries: sanitized,
        updatedAt: serverTimestamp(),
        updatedBy: auth.currentUser?.email ?? 'admin',
      },
      { merge: true }
    );
    return { savedToCloud: true };
  } catch {
    return { savedToCloud: false };
  }
}
