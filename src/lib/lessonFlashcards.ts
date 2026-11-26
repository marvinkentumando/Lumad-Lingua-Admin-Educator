import type {
  LearningActivity,
  LearningUnit,
  Lesson,
  LessonFlashcard,
  VocabularyEntry,
} from '../types/lumad';

export interface DerivedFlashcard extends LessonFlashcard {
  source: 'curated' | 'vocabulary' | 'activity';
}

export function deriveAutoFlashcards(
  lesson: Lesson | null,
  unit: LearningUnit | undefined,
  lessonActivities: LearningActivity[],
  vocabulary: VocabularyEntry[]
): DerivedFlashcard[] {
  if (!lesson) return [];

  const cards: DerivedFlashcard[] = [];
  const seenPhrases = new Set<string>();
  const lessonText = `${lesson.title} ${lesson.description}`.toLowerCase();

  // 1. Match dictionary vocabulary appearing in lesson activities or lesson title/description
  for (const vocab of vocabulary) {
    const vocabNorm = vocab.mansakaWord.trim().toLowerCase();
    if (!vocabNorm) continue;

    const inActivity = lessonActivities.some(
      (a) =>
        a.targetMansaka.toLowerCase().includes(vocabNorm) ||
        a.questionText.toLowerCase().includes(vocabNorm) ||
        a.options.some((opt) => opt.toLowerCase().includes(vocabNorm))
    );
    const inTitle = lessonText.includes(vocabNorm);

    if (inActivity || inTitle) {
      if (!seenPhrases.has(vocabNorm)) {
        seenPhrases.add(vocabNorm);
        cards.push({
          id: `v_${vocab.wordId}`,
          mansaka: vocab.mansakaWord,
          english: vocab.englishTranslation,
          pronunciation: vocab.pronunciation,
          partOfSpeech: vocab.partOfSpeech,
          exampleMansaka: vocab.exampleSentenceMansaka,
          exampleEnglish: vocab.exampleSentenceEnglish,
          audioPath: vocab.audioUrl,
          vocabularyWordId: vocab.wordId,
          source: 'vocabulary',
        });
      }
    }
  }

  // 2. Add target phrases from learning activities if not already captured
  for (const act of lessonActivities) {
    const target = act.targetMansaka.trim();
    if (!target) continue;

    const targetNorm = target.toLowerCase();
    if (seenPhrases.has(targetNorm)) continue;
    seenPhrases.add(targetNorm);

    let englishMeaning = 'Target Mansaka Expression';
    if (act.type === 'multipleChoice' && act.options.length > act.correctOptionIndex) {
      englishMeaning = act.options[act.correctOptionIndex];
    } else if (act.questionText.includes('"') || act.questionText.includes("'")) {
      const matches = act.questionText.match(/['"]([^'"]+)['"]/g);
      if (matches && matches.length >= 2) {
        englishMeaning = matches[1].replace(/['"]/g, '');
      } else {
        englishMeaning = act.questionText;
      }
    } else {
      englishMeaning = act.questionText;
    }

    cards.push({
      id: `a_${act.activityId}`,
      mansaka: target,
      english: englishMeaning,
      audioPath: act.audioAssetPath,
      source: 'activity',
    });
  }

  // 3. Fallback: use dictionary words from matching unit category or first few words
  if (cards.length === 0 && vocabulary.length > 0) {
    const categoryMatches = vocabulary.filter(
      (v) => unit && v.category.toLowerCase().includes(unit.category.toLowerCase())
    );
    const listToPick = categoryMatches.length > 0 ? categoryMatches : vocabulary.slice(0, 4);
    for (const vocab of listToPick) {
      cards.push({
        id: `fallback_${vocab.wordId}`,
        mansaka: vocab.mansakaWord,
        english: vocab.englishTranslation,
        pronunciation: vocab.pronunciation,
        partOfSpeech: vocab.partOfSpeech,
        exampleMansaka: vocab.exampleSentenceMansaka,
        exampleEnglish: vocab.exampleSentenceEnglish,
        audioPath: vocab.audioUrl,
        vocabularyWordId: vocab.wordId,
        source: 'vocabulary',
      });
    }
  }

  return cards;
}

export function resolveLessonFlashcards(
  lesson: Lesson | null,
  unit: LearningUnit | undefined,
  lessonActivities: LearningActivity[],
  vocabulary: VocabularyEntry[]
): DerivedFlashcard[] {
  if (!lesson) return [];

  if (Array.isArray(lesson.flashcards) && lesson.flashcards.length > 0) {
    const vocabById = new Map(vocabulary.map((v) => [v.wordId, v]));
    return lesson.flashcards.map((card) => {
      const linked = card.vocabularyWordId ? vocabById.get(card.vocabularyWordId) : undefined;
      if (!linked) {
        return {
          ...card,
          source: 'curated',
        };
      }
      return {
        ...card,
        mansaka: linked.mansakaWord || card.mansaka,
        english: linked.englishTranslation || card.english,
        pronunciation: linked.pronunciation ?? card.pronunciation,
        partOfSpeech: linked.partOfSpeech || card.partOfSpeech,
        exampleMansaka: linked.exampleSentenceMansaka || card.exampleMansaka,
        exampleEnglish: linked.exampleSentenceEnglish || card.exampleEnglish,
        audioPath: linked.audioUrl || card.audioPath,
        source: 'curated',
      };
    });
  }

  return deriveAutoFlashcards(lesson, unit, lessonActivities, vocabulary);
}
