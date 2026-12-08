export type ActivityType =
  | 'multipleChoice'
  | 'listeningExercise'
  | 'wordArrangement'
  | 'wordMatching'
  | 'pronunciationPractice';

export const ACTIVITY_TYPES: { value: ActivityType; label: string }[] = [
  { value: 'multipleChoice', label: 'Multiple Choice' },
  { value: 'listeningExercise', label: 'Listening Exercise' },
  { value: 'wordArrangement', label: 'Word Arrangement' },
  { value: 'wordMatching', label: 'Word Matching' },
  { value: 'pronunciationPractice', label: 'Pronunciation Practice' },
];

export interface LearnerUser {
  userId: string;
  name: string;
  email: string;
  totalXp: number;
  level: number;
  streakDays: number;
  currentUnitId: string;
  currentLessonId: string;
  status?: 'active' | 'suspended';
  mustChangePassword?: boolean;
  tempPasswordExpiresAt?: string;
}

export interface LearningUnit {
  unitId: string;
  unitNumber: number;
  title: string;
  description: string;
  category: string;
  isUnlocked: boolean;
}

export interface LessonFlashcard {
  id: string;
  mansaka: string;
  english: string;
  pronunciation?: string;
  partOfSpeech?: string;
  exampleMansaka?: string;
  exampleEnglish?: string;
  audioPath?: string;
  vocabularyWordId?: string;
}

export interface Lesson {
  lessonId: string;
  unitId: string;
  title: string;
  description: string;
  lessonOrder: number;
  xpReward: number;
  flashcards?: LessonFlashcard[];
}

export interface LearningActivity {
  activityId: string;
  lessonId: string;
  activityOrder?: number;
  type: ActivityType;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  correctArrangement: string[];
  targetMansaka: string;
  audioAssetPath: string;
  xpReward: number;
}

export interface VocabularyExample {
  mansaka: string;
  english: string;
}

export interface VocabularyAudioReference {
  path: string;
  label?: string;
  speakerName?: string;
  dialect?: string;
  durationSeconds?: number;
  isPrimary?: boolean;
}

export interface VocabularyEntry {
  wordId: string;
  mansakaWord: string;
  englishTranslation: string;
  pronunciation?: string;
  partOfSpeech: string;
  category: string;
  exampleSentenceMansaka: string;
  exampleSentenceEnglish: string;
  examples?: VocabularyExample[];
  audioUrl: string;
  audioRecordings?: VocabularyAudioReference[];
  notes?: string;
  extraFields?: Record<string, unknown>;
}

export interface AudioRecordingMetadata {
  recordingId: string;
  assetPath: string;
  speakerName: string;
  dialect: string;
  durationSeconds?: number;
  notes?: string;
  isArchived: boolean;
  uploadedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserProgress {
  userId: string;
  lessonStars: Record<string, number>;
  completedLessonIds: string[];
  totalLessonsCompleted: number;
  overallMasteryPercentage: number;
}

export interface Classroom {
  classId: string;
  name: string;
  schoolOrCenter: string;
  schoolYear?: string;
  joinCode: string;
  educatorEmail: string;
  educatorUid?: string;
  studentIds: string[];
  assignedUnitIds: string[];
  notes?: string;
  status?: 'active' | 'archived';
  createdAt?: string;
}

export interface LumadDatabase {
  users: LearnerUser[];
  learning_units: LearningUnit[];
  lessons: Lesson[];
  learning_activities: LearningActivity[];
  vocabulary: VocabularyEntry[];
  user_progress: UserProgress[];
  classrooms: Classroom[];
}

export type CollectionName = keyof LumadDatabase;

export type SentimentType = 'positive' | 'negative' | 'neutral';

export interface SentimentLog {
  id?: string;
  logId?: string;
  text?: string;
  inputText?: string;
  detectedSentiment: SentimentType;
  confidenceScore: number;
  languageClassification: string;
  modelUsed?: string;
  userEmail?: string;
  timestamp?: any;
  createdAt?: string;
}

export interface SentimentBenchmarkItem {
  id: string;
  text: string;
  groundTruth: SentimentType;
  dialect: 'Mansaka' | 'Mixed Mansaka';
  translation: string;
  domain: 'Community' | 'Cultural Heritage' | 'Education' | 'Everyday Life';
  isCustom?: boolean;
  needsLinguisticReview?: boolean;
  reviewNote?: string;
  updatedAt?: string;
}

export interface SentimentDataset {
  datasetId: string;
  name: string;
  description: string;
  keywordsPositive: string[];
  keywordsNegative: string[];
  keywordsNeutral: string[];
  customBenchmarks?: SentimentBenchmarkItem[];
  isActive: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export type NavSection =
  | 'overview'
  | 'analytics_dashboard'
  | 'users'
  | 'learners'
  | 'learning_units'
  | 'lessons'
  | 'learning_activities'
  | 'vocabulary'
  | 'audio_recordings'
  | 'classrooms'
  | 'system_settings'
  | 'sentiment_dashboard'
  | 'sentiment_logs'
  | 'sentiment_keywords'
  | 'sentiment_benchmarks'
  | 'audit_logs'
  | 'pronunciation_evaluation';

export type AdminRole = 'admin' | 'educator' | 'learner';

export interface AdminRecord {
  userId: string;
  role: AdminRole;
  name?: string;
  email: string;
  status?: 'active' | 'suspended';
  mustChangePassword?: boolean;
  tempPasswordExpiresAt?: string;
  updatedAt?: string;
}

export type PronunciationAlgorithm = 'dtw_hmm' | 'dtw_only' | 'hmm_only' | 'dtw' | 'hmm' | 'pitch';

export type SentimentAnalysisModel = 'ensemble' | 'naive_bayes' | 'svm' | 'logistic_regression';

export interface AppSettings {
  pronunciationAlgorithm: PronunciationAlgorithm;
  sentimentAnalysisModel: SentimentAnalysisModel;
  apifyEnabled: boolean;
  updatedAt?: string;
  updatedBy?: string;
  existsInFirestore?: boolean;
}

export type NotificationCategory = 'curriculum' | 'users' | 'security' | 'system' | 'sentiment';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  category: NotificationCategory;
  targetSection?: NavSection;
  actorEmail?: string;
  recipientRoles?: AdminRole[];
  recipientUid?: string;
  source?: 'firestore' | 'sse' | 'cron';
  readBy: string[];
  createdAt: string;
}

export type AuditActionType =
  | 'create'
  | 'update'
  | 'delete'
  | 'role_change'
  | 'bulk_import'
  | 'bulk_delete'
  | 'settings_update'
  | 'seed_reset'
  | 'auth_action'
  | 'login'
  | 'logout'
  | 'register'
  | 'sentiment_action';

export interface AuditLogEntry {
  id: string;
  action: AuditActionType;
  collection: string;
  targetId?: string;
  summary: string;
  actorUid: string;
  actorName?: string;
  actorEmail: string;
  actorRole: AdminRole;
  status?: 'success' | 'failed';
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface QuizAttemptRecord {
  attemptId: string;
  userId: string;
  lessonId: string;
  activityId?: string;
  activityType?: ActivityType;
  scorePercentage: number;
  correctCount: number;
  totalQuestions: number;
  xpEarned: number;
  durationSeconds?: number;
  passed: boolean;
  createdAt: string;
}

export interface PronunciationAttemptRecord {
  attemptId: string;
  userId: string;
  lessonId?: string;
  activityId?: string;
  targetMansaka: string;
  accuracyScore: number;
  algorithm?: PronunciationAlgorithm | string;
  durationMs?: number;
  createdAt: string;
}

export interface PronunciationCalibrationEntry {
  attemptId: string;
  targetMansaka: string;
  algorithm: string;
  modelScore: number;
  expectedPass: boolean;
  humanScore?: number;
  reviewerNote?: string;
  reviewedBy?: string;
  updatedAt: string;
}

