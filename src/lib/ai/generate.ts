import {
    callProvider,
    describeTransportError,
    loadAiConfig,
    readJson,
} from "@/lib/ai/provider";
import { readDrafts, readGroupItems, type RawDraft } from "@/lib/ai/extract";
import {
    groupKindDef,
    isWordBoxKey,
    shuffleWordBox,
    type GroupItem,
    type GroupKindDef,
} from "@/lib/group-kinds";
import { spreadCorrectOptions } from "@/lib/ai/answer-position";
import { resolveChapterRef } from "@/lib/generation-placement";
import {
    clampGenerationAmount,
    essayTypeMarks,
    isEssayType,
    type CurriculumQuestionType,
    type DifficultyChoice,
    type GenerationType,
    type LetterMode,
} from "@/lib/generation-request";
import type {
    QuestionDifficultyValue,
    QuestionDraft,
    QuestionLanguageValue,
} from "@/lib/questions";

/** Box questions print ten gaps unless the run asks for the five-gap form. */
function boxItemCount(itemCount?: number | null) {
    return itemCount === 5 ? 5 : 10;
}

export type GenerationInput = {
    className: string;
    subjectName: string;
    type: GenerationType;
    amount: number;
    language: QuestionLanguageValue;
    chapters: { title: string; text: string }[];
    truncated?: boolean;
};

/** A draft plus the taxonomy chapter it was written from, when known. */
export type GeneratedDraft = QuestionDraft & { chapterId?: string | null };

export type GenerateResult =
    | {
          ok: true;
          drafts: GeneratedDraft[];
          provider: string;
          model: string;
          tokensUsed: number | null;
          webSearchUsed?: boolean;
          notice?: string;
      }
    | { ok: false; error: string; provider?: string; model?: string };

const LANGUAGE_RULE: Record<QuestionLanguageValue, string> = {
    BN: "Write every question in Bangla, the language of the chapters. Never translate the chapter into English.",
    EN: "Write every question in English, the language of the chapters.",
    MIXED:
        "Write every question in the same mix of Bangla and English the chapters use. Keep technical terms in the language the chapter uses.",
};

const CQ_SAMPLE = `{"type":"CQ","language":"BN","difficulty":"MEDIUM","stem":"the passage, data, picture reference or instruction for the question","options":[],"correctIndex":0,"parts":[{"key":"a","text":"first part","marks":1,"answer":"","options":[],"correctIndex":-1},{"key":"b","text":"second part","marks":2,"answer":"","options":[],"correctIndex":-1}],"marks":10}`;

/** Curriculum creative questions carry a model answer on every part. */
const CQ_ANSWER_SAMPLE = `{"type":"CQ","language":"BN","difficulty":"MEDIUM","stem":"the passage, data, picture reference or instruction for the question","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"first part","marks":1,"answer":"the short model answer a marker looks for","options":[],"correctIndex":-1},{"key":"b","text":"second part","marks":2,"answer":"the short model answer a marker looks for","options":[],"correctIndex":-1}],"marks":10}`;

const MCQ_SAMPLE = `{"type":"MCQ","language":"BN","difficulty":"EASY","stem":"the question","options":["first option","second option","third option","fourth option"],"correctIndex":2,"explanation":"","parts":[],"marks":1}`;

/** The curriculum prompt also asks which chapter each question came from. */
function sampleWithChapter(sample: string) {
    return sample.replace('{"type":', '{"chapter":1,"type":');
}

const DIFFICULTY_RULE: Record<DifficultyChoice, string> = {
    AUTO: 'Give every question a "difficulty" of "EASY", "MEDIUM" or "HARD" by how hard it is to answer, and mix the levels across the set so the batch gives a spread.',
    EASY: 'Set "difficulty" to "EASY" on every question: recall and simple understanding.',
    MEDIUM: 'Set "difficulty" to "MEDIUM" on every question: understanding and application.',
    HARD: 'Set "difficulty" to "HARD" on every question: analysis and higher-order thinking.',
};

function typeRules(type: GenerationType) {
    return type === "MCQ"
        ? `- Each question has exactly four options, all four filled in, and exactly one of them is correct. Set "correctIndex" to 0, 1, 2 or 3 for the correct option.
- Vary where the correct option sits: spread the correct answers evenly over positions A, B, C and D across the set, and never put the correct option first on every question.
- The three wrong options must be plausible and similar in length to the correct one, and must not be correct for the question.
- Never use "all of the above", "none of the above", "both A and B" or any option that refers to the other options.
- Leave "parts" empty and leave "explanation" empty.`
        : `- Each question has a stem (a passage, a table, a picture reference or an instruction) and 1 to 4 lettered parts a, b, c, d.
- The marks of all parts must add up to 10. Give the easier parts 1 or 2 marks and the hardest part 3 or 4.
- Never write an answer, solution or hint for any part. Leave every "answer" empty and leave "options" empty.
- Set "correctIndex" to -1.`;
}

export function buildGenerationPrompt(input: GenerationInput) {
    const type = input.type;
    const amount = clampGenerationAmount(input.amount);
    const rules = typeRules(type);

    return `You write practice questions for a Bangladeshi school question bank. The chapters below are the complete source: base every question on them and on nothing else.

Return one JSON object and nothing else:
{"questions":[${type === "MCQ" ? MCQ_SAMPLE : CQ_SAMPLE}]}

Write exactly ${amount} ${type === "MCQ" ? "multiple-choice (MCQ)" : "creative (CQ)"} question${amount === 1 ? "" : "s"} for Class ${input.className}, subject ${input.subjectName}.

Rules:
- Every question must be answerable from the chapter text below. Never use outside knowledge, and never state a fact, date, name or number the chapters do not give.
- ${LANGUAGE_RULE[input.language]}
- Spread the questions across the chapters in proportion to their length. No two questions may test the same fact.
${rules}
- Do not ask about page numbers, chapter titles, figure numbers, exercise numbers or anything that only makes sense while looking at the printed page.
- Use plain text. Write subscripts and superscripts as <sub>...</sub> and <sup>...</sup>.
- Set "type" to "${type}" and "language" to "${input.language}" on every question.
${input.truncated ? "- Some chapters were shortened to fit; use only the text that is present.\n" : ""}
${input.chapters
    .map(
        (chapter) =>
            `=== Chapter: ${chapter.title} ===\n${chapter.text}`,
    )
    .join("\n\n")}`;
}

const CURRICULUM_LANGUAGE_RULE: Record<QuestionLanguageValue, string> = {
    BN: "Write every question in Bangla, the language of the Bangladeshi curriculum.",
    EN: "Write every question in English.",
    MIXED: "Write every question in Bangla, keeping technical terms in English as the textbooks do.",
};

export type CurriculumChapterPrompt = {
    id: string;
    title: string;
    titleBn?: string | null;
    lessons?: string[];
};

export type CurriculumGenerationInput = {
    className: string;
    classNameBn?: string | null;
    subjectName: string;
    subjectNameBn?: string | null;
    chapters: CurriculumChapterPrompt[];
    type: GenerationType;
    amount: number;
    language: QuestionLanguageValue;
    webSearch: boolean;
    /** Omitted means "AUTO": label each question and mix the levels. */
    difficulty?: DifficultyChoice;
    /** When set, each chapter gets its own call for this many questions. */
    perChapter?: number | null;
    /** The registry type to write; omitted for the legacy CQ/MCQ pill. */
    questionType?: CurriculumQuestionType | null;
    /** Box-style gap questions: how many words and gaps each question carries. */
    itemCount?: number | null;
    /** The letter type: write an informal letter or a formal application. */
    letterMode?: LetterMode | null;
    /** Optional progress callback invoked after each chapter batch. */
    onProgress?: (info: {
        chapterIndex: number;
        totalChapters: number;
        produced: number;
        chapterTitle: string;
    }) => Promise<void> | void;
};

/** The type's label as the prompt and the review screen show it. */
export function curriculumTypeName(type: CurriculumQuestionType) {
    const bengali = type.labelBn.trim();
    return bengali && bengali !== type.label
        ? `${bengali} (${type.label})`
        : type.label;
}

/** Tag-question rows may be keyed tag_questions or named only by their label. */
function isTagQuestionType(type: CurriculumQuestionType | null | undefined) {
    if (!type) return false;
    const key = type.key.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (key === "tag_questions" || key === "tag_question") return true;
    return /tag questions?|ট্যাগ/i.test(
        `${type.label} ${type.labelBn} ${type.instruction} ${type.instructionBn}`,
    );
}

/** Preposition rows may be keyed preposition, prepositions or only labelled. */
function isPrepositionType(type: CurriculumQuestionType | null | undefined) {
    if (!type) return false;
    const key = type.key.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (key === "preposition" || key === "prepositions") return true;
    return /^prepositions?$/i.test(type.label.trim());
}

/** Connector rows may be keyed connectors or connector or only labelled. */
function isConnectorType(type: CurriculumQuestionType | null | undefined) {
    if (!type) return false;
    const key = type.key.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (key === "connectors" || key === "connector") return true;
    return /^connectors?$/i.test(type.label.trim());
}

/** Punctuation rows may be keyed punctuation or punctuations or only labelled. */
function isPunctuationType(type: CurriculumQuestionType | null | undefined) {
    if (!type) return false;
    const key = type.key.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (key === "punctuation" || key === "punctuations") return true;
    return /^punctuations?$/i.test(type.label.trim());
}

/** The English paragraph type is keyed paragraph_en (the Bangla one is paragraph). */
function isEnglishParagraphType(type: CurriculumQuestionType | null | undefined) {
    if (!type) return false;
    const key = type.key.trim().toLowerCase().replace(/[\s-]+/g, "_");
    return key === "paragraph_en" || key === "english_paragraph";
}

/** The letter type writes either an informal letter or a formal application. */
function isLetterType(type: CurriculumQuestionType | null | undefined) {
    if (!type) return false;
    return type.key.trim().toLowerCase().replace(/[\s-]+/g, "_") === "letter";
}

/**
 * The English papers print board compositions; the Bangla papers keep the
 * generic essay rule (a bare রচনা topic with a model answer).
 */
function isEnglishEssayType(
    type: CurriculumQuestionType | null | undefined,
    subjectName: string,
) {
    return isEssayType(type) && /english/i.test(subjectName);
}

function curriculumTypeRules(
    questionType: CurriculumQuestionType | null | undefined,
    type: GenerationType,
    itemCount?: number | null,
    letterMode?: LetterMode | null,
    subjectName?: string | null,
) {
    if (questionType?.key === "parts_of_sentences") {
        return `- This is a three-column "parts of sentences" table: set "stem" to "" and "parts" to [].
- Add a "matchingColumns" object with a "rows" array of exactly seven rows, every row an array of exactly three strings.
- The first five rows are the answers: each row holds the part from column A, the part from column B and the part from column C that together make one complete, correct sentence about this chapter. All three cells of these rows are filled.
- The last two rows are the extra parts students must not use: fill only one cell of each (one in column A, one in column B or C) and leave the other two cells as "".
- Each extra part must fit no answer row: it must not join any A, B or C part into a correct sentence, so it is clearly a distractor.
- Column A holds the sentence opening (subject or subject + auxiliary), column B the verb or continuation, column C the ending. Keep each part short — a few words, never a full sentence.
- The five answer B parts must be interchangeable in form and the five answer C parts too, so that only one combination of each row makes sense. No two B or C parts may fit more than one answer row.
- The paper prints each column as its own list, so the columns will visibly have different numbers of entries.
- Set "marks" to 5 (one mark per completed sentence). Leave "options" empty, set "correctIndex" to -1 and leave "gapAnswers" empty.`;
    }
    if (questionType?.key === "matching_columns") {
        return `- This is a three-column matching question: set "stem" to "" and "parts" to [].
- Add a "matchingColumns" object with a "rows" array of exactly five rows.
- Each row is an array of exactly three strings: the part from column A, the part from column B and the part from column C that together make one complete, correct sentence about this chapter. The three parts, joined with a space, must read as a natural sentence.
- Column A holds the sentence opening (subject or subject + auxiliary), column B the verb or continuation, column C the ending. Keep each part short — a few words, never a full sentence.
- The five B parts must be interchangeable in form and the five C parts too, so that only one combination of each row makes sense. No two B or C parts may fit more than one row.
- Set "marks" to 5 (one mark per row). Leave "options" empty, set "correctIndex" to -1 and leave "gapAnswers" empty.`;
    }
    if (questionType?.key === "rearrange_sentences") {
        return `- This is a story-ordering question: set "stem" to "" and "parts" to [].
- Add a "sentenceOrder" object with a "sentences" array of exactly eight complete sentences.
- The sentences, in array order, must tell one short connected story about this chapter, and that order must be the correct story order. The paper will print them shuffled.
- Each sentence is 6 to 20 words and makes sense only in its place: no two sentences may be swappable.
- Set "marks" to 8 (one mark per sentence). Leave "options" empty, set "correctIndex" to -1 and leave "gapAnswers" empty.`;
    }
    if (isTagQuestionType(questionType)) {
        return `- This is a "tag questions" item: set "stem" to "" and put the whole item in exactly one part with key "a".
- The part's "text" is one complete statement followed by a blank and a question mark: write the ending as ", ______?" with six underscores. Never write ", ?", a bare "?" or an empty space.
- Make the statement clearly positive or negative so that exactly one tag fits, and keep it a single short sentence.
- The part's "answer" is only the tag that fills the blank, for example "isn't it?" or "don't they?" — never the statement itself.
- Set "marks" and the part's "marks" to ${questionType?.perItemMarks}. Do not add a letter, number or bullet; the paper adds those. Leave "options" empty and set "correctIndex" to -1.`;
    }
    if (isPunctuationType(questionType)) {
        return `- This is a "punctuation" question: set "stem" to "" and put the whole item in exactly one part with key "a".
- The part's "text" is one continuous passage of 45 to 70 words exactly as the board prints it: every letter in lower case and no punctuation mark at all — no full stop, comma, question mark, exclamation mark or quotation mark anywhere.
- The passage must hold 4 to 6 short sentences whose ends a student can tell from the wording alone: include at least one question (starting with did, do, are, was, has …) and at least one reply (yes, no).
- The part's "answer" is the same passage correctly written with a capital letter at the start of every sentence and the necessary punctuation marks (. , ? ! " ") in place. It must be the same words in the same order, never a different passage.
- Set "marks" and the part's "marks" to 5. Do not add a letter, number or bullet; the paper adds those. Leave "options" empty and set "correctIndex" to -1.`;
    }
    if (isEnglishParagraphType(questionType)) {
        return `- This is an English "paragraph" question: set "stem" to "" and put the whole item in exactly one part with key "a".
- The part's "text" is exactly two sentences as the board prints it: first one short lead sentence stating a fact about the topic (for example "Load-shedding causes many problems in our daily life."), then the instruction "Write a paragraph in 250 words on 'Topic'." with the topic in single quotes.
- Never use the "by answering the following questions" hint format and never list questions about the topic.
- The part's "answer" is one coherent paragraph of 230 to 260 words on the same topic, with a clear beginning, middle and conclusion.
- Set "marks" and the part's "marks" to ${questionType?.perItemMarks}. Do not add a letter, number or bullet; the paper adds those. Leave "options" empty and set "correctIndex" to -1.`;
    }
    if (questionType && isEnglishEssayType(questionType, subjectName ?? "")) {
        const marks = essayTypeMarks(questionType, subjectName ?? "");
        return `- This is an English board "composition" question: set "stem" to "" and put the whole item in exactly one part with key "a".
- The part's "text" is the board item as it prints: first one or two short lead sentences stating facts about the topic (for example "Childhood is the most memorable part in every man's life. It is full of many sweet memories."), then the instruction "Write a short composition on 'Topic' narrating <points>, etc." with the topic in single quotes and three or four short hint phrases that tell the student what to cover, joined by commas. In Bangla write the same shape: the lead sentences, then "'বিষয়' শিরোনামে একটি সংক্ষিপ্ত রচনা লেখ, যেখানে <points>, ইত্যাদি বর্ণনা করবে।"
- The hints are points to narrate, never questions: never use the "by answering the following questions" hint format and never list questions about the topic.
- The part's "answer" is a complete composition of 250 to 300 words in three or four paragraphs on the same topic, covering every hint in order, with a clear beginning, middle and conclusion.
- Set "marks" and the part's "marks" to ${marks}. Do not add a letter, number or bullet; the paper adds those. Leave "options" empty and set "correctIndex" to -1.`;
    }
    if (isLetterType(questionType)) {
        if (letterMode === "application") {
            return `- This is a formal application to the Headmaster: set "stem" to "" and put the whole item in exactly one part with key "a".
- The part's "text" is the board item exactly as it will print, in three sentences: first introduce the pupil with "Imagine, you are a student of <school name>, <place>." (Bangla: "মনে কর, তুমি <বিদ্যালয়ের নাম> স্কুলের একজন ছাত্র/ছাত্রী।"), then state the problem or need in one sentence, then end with "Now, write an application to the Headmaster of your school praying for <what is needed>, <one detail>." (Bangla: "এখন তোমার বিদ্যালয়ের প্রধান শিক্ষকের কাছে ... প্রার্থনা করে একটি আবেদনপত্র লেখ।"). Use a plausible Bangladeshi school, place and class for this chapter and subject, and replace every <...> placeholder with the real name — never leave angle brackets in the text.
- Never use the "by answering the following questions" hint format and never list questions about the topic.
- The part's "answer" is the complete application laid out with <br> at the end of every line: the date, "To", "The Headmaster", the school name, the place, one empty line, "Subject: ...", one empty line, "Sir,", the body in one or two short paragraphs (the first states the problem, the second makes the request), one empty line, "Yours obediently,", the writer's name, class and roll. In Bangla use the Bangla layout: তারিখ, বরাবর, প্রধান শিক্ষক, বিদ্যালয়ের নাম, স্থান, বিষয়, জনাব, বিনীত, নাম, শ্রেণি ও রোল.
- Set "marks" and the part's "marks" to ${questionType?.perItemMarks}. Do not add a letter, number or bullet; the paper adds those. Leave "options" empty and set "correctIndex" to -1.`;
        }
        return `- This is an informal letter to a friend: set "stem" to "" and put the whole item in exactly one part with key "a".
- The part's "text" is the board item exactly as it will print, in three sentences: first introduce the pupil with "Suppose you are <name>, a student of <school>, <place>." (Bangla: "মনে কর, তুমি <নাম>, <বিদ্যালয়ের নাম> স্কুলের একজন শিক্ষার্থী।"), then give the situation in one sentence, then end with "Now, write a letter to your friend <friend's name> describing <topic>." (Bangla: "এখন ... সম্পর্কে জানিয়ে তোমার বন্ধু <নাম>কে একটি পত্র লেখ।"). Use a plausible Bangladeshi name, school and place for this chapter and subject, and replace every <...> placeholder with the real name — never leave angle brackets in the text.
- Never use the "by answering the following questions" hint format and never list questions about the topic.
- The part's "answer" is the complete informal letter laid out with <br> at the end of every line: the date, "Dear <friend's name>,", one body paragraph of 70 to 110 words that greets the friend and describes the topic, one empty line, a closing such as "Yours ever," and the writer's name. In Bangla use the Bangla letter layout: তারিখ, প্রিয় <নাম>, সালাম/শুভেচ্ছা, মূল অংশ, তোমার বন্ধু, নাম.
- Set "marks" and the part's "marks" to ${questionType?.perItemMarks}. Do not add a letter, number or bullet; the paper adds those. Leave "options" empty and set "correctIndex" to -1.`;
    }
    if (isConnectorType(questionType)) {
        return `- This is a "connectors" question: set "passage" to "" and set "stem" to one continuous paragraph of 60 to 100 words.
- Put exactly five gaps in the paragraph, written in place as "(a) ______", "(b) ______" up to "(e) ______". Each is a six-underscore blank with no word or hint in parentheses.
- Every gap takes one suitable connector or linking phrase that makes its sentence flow naturally (for example and, but, or, so, because, although, however, therefore, moreover, besides).
- Choose a different connector for each gap; no two answers may be the same.
- Set "parts" to empty. Fill "gapAnswers" with exactly five connectors in (a) to (e) order.
- Set "marks" to 5 (one mark per gap). Leave "options" empty and set "correctIndex" to -1. Do not add the type name, instruction or numbering to the paragraph.`;
    }
    if (isPrepositionType(questionType)) {
        return `- This is a "prepositions" question: set "passage" to "" and set "stem" to one continuous paragraph of 60 to 100 words.
- Put exactly five gaps in the paragraph, written in place as "(a) ______", "(b) ______" up to "(e) ______". Each is a six-underscore blank with no word or hint in parentheses.
- Every gap takes one suitable preposition that makes its sentence grammatically correct and natural (for example in, on, at, of, for, with, without, by, from, to).
- Choose a different preposition for each gap; no two answers may be the same.
- Set "parts" to empty. Fill "gapAnswers" with exactly five prepositions in (a) to (e) order.
- Set "marks" to 5 (one mark per gap). Leave "options" empty and set "correctIndex" to -1. Do not add the type name, instruction or numbering to the paragraph.`;
    }
    if (questionType?.key === "suffix_prefix") {
        return `- This is a "suffix and prefix" question: set "passage" to "" and set "stem" to one continuous paragraph of 60 to 100 words.
- Put exactly five gaps in the paragraph, written in place as "(a) ______ (root) ______", "(b) ______ (root) ______" up to "(e) ______ (root) ______". Each root is a base word in parentheses, with a six-underscore blank on each side.
- Choose five different roots that need a suffix, a prefix or both to fit their sentence (for example harm → harmful, just → injustice, comfortable → uncomfortable).
- Set "parts" to empty. Fill "gapAnswers" with exactly five completed words in (a) to (e) order; each answer is the full derived word, never the root.
- Set "marks" to 5 (one mark per gap). Leave "options" empty and set "correctIndex" to -1. Do not add the type name, instruction or numbering to the paragraph.`;
    }
    if (
        questionType?.key === "gap_fill_words" ||
        questionType?.key === "right_form_of_verbs_box"
    ) {
        const verbBox = questionType.key === "right_form_of_verbs_box";
        const count = boxItemCount(itemCount);
        const word = count === 5 ? "five" : "ten";
        const last = String.fromCharCode(96 + count);
        return `- This is the "${verbBox ? "right form of verbs" : "words from the box"}" gap question. Put only ${verbBox ? "the base forms of the verbs" : "the word box"} in "passage": exactly ${word} words separated by commas, with no sentence around them. The paper prints them inside a box.
- Set "stem" to a paragraph on the same topic with exactly ${word} gaps, each written in place as "(a) ______", "(b) ______" up to "(${last}) ______". The paragraph must read as continuous prose and make sense with the gaps filled.
- Set "parts" to empty. Fill "gapAnswers" with exactly ${word} answers in (a) to (${last}) order: ${verbBox ? "the correct form of the box verb that fits each gap" : "the box word that fits each gap, changed into the form the sentence needs where necessary"}.
- Every gap must be fillable from the box. You may use one word in more than one gap, and you may leave one box word unused.
- Set "marks" to ${count} (one mark per gap). Leave "options" empty and set "correctIndex" to -1.`;
    }
    if (!questionType) {
        return type === "MCQ"
            ? typeRules("MCQ")
            : `- Each question has a stem (the passage, table, picture reference or instruction) and 1 to 4 lettered parts a, b, c, d.
- The marks of all parts must add up to 10. Give the easier parts 1 or 2 marks and the hardest part 3 or 4.
- Write a short model answer for every part in "answer": the fact or idea that earns the marks, not a full essay. Leave "options" empty and set "correctIndex" to -1.`;
    }

    switch (questionType.shape) {
        case "mcq":
            return typeRules("MCQ");
        case "parts":
            return `- Each question has a stem (the passage, table, picture reference or instruction) and 1 to 4 lettered parts a, b, c, d.
- The marks of all parts must add up to 10. Give the easier parts 1 or 2 marks and the hardest part 3 or 4.
- Write a short model answer for every part in "answer": the fact or idea that earns the marks, not a full essay. Leave "options" empty and set "correctIndex" to -1.`;
        case "gap_fill":
            return `- Put the reference text in "passage". It is printed alone inside a box above the paragraph, so it must read as a complete short text.
- Set "stem" to a paragraph on the same topic with exactly five gaps, each written in place as "(a) ______", "(b) ______" up to "(e) ______". The paragraph must make sense as continuous prose.
- Set "parts" to empty. Fill "gapAnswers" with exactly five answers in (a) to (e) order, one suitable word or short phrase per gap.
- Every answer must be recoverable from the reference text in "passage"; do not leave a gap that needs outside knowledge.
- Set "marks" to 5 (one mark per gap). Leave "options" empty and set "correctIndex" to -1.`;
        case "table_completion":
            return `- Put the reference text in "passage": a complete short text about one person, place, event or topic, printed alone inside a box.
- Add a "tableCompletion" object: "caption" is the passage's subject (read as "Read the passage on …"), "columns" is 3 to 5 short headers (for example Event, Year/Time, Place, Achievement), and "rows" is 4 to 6 rows.
- Each row is an array of one cell per column, in column order. A cell is an object {"text":"…","gap":false} or, for a gap, {"text":"","gap":true}.
- Mark exactly five cells as gaps with "gap": true, spread over the rows. The other cells hold the facts that remain visible, so the table reads as a real information-transfer exercise.
- Set "stem" to "" and "parts" to []. Fill "gapAnswers" with exactly five answers in reading order (left to right, top to bottom), one per gap.
- Every answer must be recoverable from "passage"; do not leave a gap that needs outside knowledge.
- Set "marks" to 5 (one mark per gap). Leave "options" empty and set "correctIndex" to -1.`;
        default:
            return `- This is a "${questionType.label}" question: set "stem" to "" and put the whole item in exactly one part with key "a".
- Set "marks" and the part's "marks" to ${questionType.perItemMarks}.
- The part's "text" is the item exactly as it will print, including any word list, pair or form heading it needs. Do not add a letter, number or bullet; the paper adds those.
- Where the pupil must supply a word, phrase or tag, write that place in the text as six underscores (______) — for example "He is a doctor, ______?". Never leave the place empty or print only the punctuation around it.
- The part's "answer" is only the text that fills such a blank; for an item with no blank it is the model answer or the marking points a teacher checks. Leave "options" empty and set "correctIndex" to -1.`;
    }
}

function curriculumSample(
    questionType: CurriculumQuestionType | null | undefined,
    type: GenerationType,
    itemCount?: number | null,
    letterMode?: LetterMode | null,
    language?: QuestionLanguageValue,
    subjectName?: string | null,
) {
    if (!questionType) return type === "MCQ" ? MCQ_SAMPLE : CQ_ANSWER_SAMPLE;

    if (questionType.key === "parts_of_sentences") {
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","matchingColumns":{"rows":[["The Padma","is","the largest river in Bangladesh"],["Dhaka","was founded","in the seventeenth century"],["The Sundarbans","is famous for","its mangrove forests"],["Cox's Bazar","has","the longest natural sea beach in the world"],["The Buriganga","flows","beside the old city of Dhaka"],["Sonargaon","",""],["","was rebuilt",""]]},"options":[],"correctIndex":-1,"parts":[],"marks":5}`;
    }

    if (questionType.key === "matching_columns") {
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","matchingColumns":{"rows":[["The Padma","is","the largest river in Bangladesh"],["Dhaka","was founded","in the seventeenth century"],["The Sundarbans","is famous for","its mangrove forests"],["Cox's Bazar","has","the longest natural sea beach in the world"],["The Buriganga","flows","beside the old city of Dhaka"]]},"options":[],"correctIndex":-1,"parts":[],"marks":5}`;
    }

    if (questionType.key === "rearrange_sentences") {
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","sentenceOrder":{"sentences":["Napoleon, the King of France, was a great hero.","He won many battles and conquered many countries of Europe.","One day, he was walking along the seashore.","Suddenly, he noticed a wonderful thing.","An English boy was making a small boat.","The boy was brought before him.","The king asked him why he was making such a small boat.","The boy said, I shall cross the sea and go to my country."]},"options":[],"correctIndex":-1,"parts":[],"marks":8}`;
    }

    if (questionType.key === "right_form_of_verbs_box") {
        if (boxItemCount(itemCount) === 5) {
            return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"A student who (a) ______ regularly can (b) ______ good marks. He must (c) ______ his lessons carefully and (d) ______ the advice of his teachers. If he (e) ______ hard, he will succeed in life.","passage":"study, get, prepare, follow, work","gapAnswers":["studies","get","prepare","follow","works"],"options":[],"correctIndex":-1,"parts":[],"marks":5}`;
        }
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"A student who (a) ______ regularly can (b) ______ good marks. He must (c) ______ his lessons carefully and (d) ______ the advice of his teachers. If he (e) ______ hard, he will (f) ______ in life. He should not (g) ______ his duty. He (h) ______ to school every day and (i) ______ part in all activities. In this way he can (j) ______ a good citizen.","passage":"study, get, prepare, follow, work, succeed, neglect, go, take, become","gapAnswers":["studies","get","prepare","follow","works","succeed","neglect","goes","takes","become"],"options":[],"correctIndex":-1,"parts":[],"marks":10}`;
    }

    if (isTagQuestionType(questionType)) {
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"Everyone wants to be successful in life, ______?","marks":${questionType.perItemMarks},"answer":"don't they?","options":[],"correctIndex":-1}],"marks":${questionType.perItemMarks}}`;
    }

    if (questionType.key === "suffix_prefix") {
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"An honest man is not (a) ______ (harm) ______ to anybody. He never does (b) ______ (just) ______ to others. When he does anything immoral, he feels (c) ______ (comfortable) ______. He is always (d) ______ (response) ______ to his duty. We should follow the path of honesty and reach the path of (e) ______ (proper) ______.","passage":"","gapAnswers":["harmful","injustice","uncomfortable","responsible","prosperity"],"options":[],"correctIndex":-1,"parts":[],"marks":5}`;
    }

    if (isPrepositionType(questionType)) {
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"Money is a must in our life. But one should not run after money because those who hanker (a) ______ money cannot enjoy mental peace. Sometimes, it may lead one (b) ______ some unexpected troubles. It also happens that greed (c) ______ money brings (d) ______ many problems. So, we should be contented (e) ______ what we have.","passage":"","gapAnswers":["after","to","for","about","with"],"options":[],"correctIndex":-1,"parts":[],"marks":5}`;
    }

    if (isPunctuationType(questionType)) {
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"did people use stamps in those days asked rafiq yes answered mr jamal the first stamps were used in 1840 are they easy to get now asked rafiq they are very difficult to get his uncle replied","marks":5,"answer":"Did people use stamps in those days? asked Rafiq. \\"Yes,\\" answered Mr Jamal. \\"The first stamps were used in 1840.\\" \\"Are they easy to get now?\\" asked Rafiq. \\"They are very difficult to get,\\" his uncle replied.","options":[],"correctIndex":-1}],"marks":5}`;
    }

    if (isEnglishParagraphType(questionType)) {
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"Load-shedding causes many problems in our daily life. Write a paragraph in 250 words on 'Load-shedding'.","marks":${questionType?.perItemMarks},"answer":"Load-shedding means the deliberate interruption of electricity supply to an area for a certain period. It has become a common occurrence in our country, especially in the summer season. It causes many problems in our daily life. Students cannot study properly at night without light. Housewives face great difficulties in cooking and preserving food. Food gets stale in refrigerators, and shops and markets lose their goods. Offices, banks and factories cannot run their machines, so work is delayed and production falls. Small businessmen lose money every day. Poor and middle-class families suffer most, as they cannot afford generators or alternate power sources. Hospitals also face serious trouble, because operations and the preservation of medicine become difficult without power. The heat of summer makes life unbearable for old people and children. Mills and factories remain closed, and many workers become idle for the time being. Traffic signals stop working, which causes accidents on busy roads. It also hampers the smooth running of educational institutions and offices, as computers, fans and lights cannot be used. Though the government has taken several steps to produce more electricity, the demand is increasing rapidly. People should use electricity honestly and economically by switching off unnecessary lights and fans. The government should set up more power plants and stop illegal connections. Above all, load-shedding creates frustration among people and slows down the progress of the nation. So we must take immediate steps to solve this problem.","options":[],"correctIndex":-1}],"marks":${questionType?.perItemMarks}}`;
    }

    if (questionType && isEnglishEssayType(questionType, subjectName ?? "")) {
        const marks = essayTypeMarks(questionType, subjectName ?? "");
        if (language === "EN") {
            return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"Childhood is the most memorable part in every man's life. It is full of many sweet memories. Write a short composition on 'Your Childhood' narrating how you passed your childhood with your parents, your school experience, any special occasion in your childhood, your village life, etc.","marks":${marks},"answer":"The days of my childhood come back to me like a sweet dream. I was born in a small village called Nurpur, where my childhood was full of love, play and simple joys.<br><br>My parents were the centre of my early life. My mother taught me my first letters, and my father told me stories every night. They never scolded me for my small mistakes, and their affection made me feel safe and happy. I still remember the rainy afternoons when my mother made pitha and my father told us stories of his own childhood.<br><br>My school life was also a happy part of my childhood. My first teacher, Mrs Fatima, was very kind to me. I learned to read and write under her care, and I made many friends. We used to play in the school field during the tiffin break, and I still remember the annual sports day when I won the first prize in the running race.<br><br>One special occasion I can never forget is the Eid festival. My mother bought us new clothes, my father took us to the Eidgah, and the whole village seemed to be smiling. We visited our relatives and ate sweets until we could eat no more.<br><br>My village life was full of natural beauty. I used to catch fish in the pond, fly kites in the winter sky, and listen to the birds in the mango trees. I climbed trees with my friends and picked mangoes in summer. Those days were simple, but they were full of joy.<br><br>Now I am grown up and busy with my studies, but the memories of my childhood still make me happy. Whenever I feel tired, I look back at those days and smile. Truly, childhood is the sweetest part of a person's life.","options":[],"correctIndex":-1}],"marks":${marks}}`;
        }
        return `{"type":"CQ","language":"BN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"শৈশব মানবজীবনের সবচেয়ে স্মরণীয় সময়। এটি অসংখ্য মধুর স্মৃতিতে ভরপুর। 'তোমার শৈশব' শিরোনামে একটি সংক্ষিপ্ত রচনা লেখ, যেখানে বাবা-মায়ের সঙ্গে তোমার শৈশব কীভাবে কেটেছে, বিদ্যালয়ের অভিজ্ঞতা, শৈশবের কোনো বিশেষ অনুষ্ঠান এবং গ্রামীণ জীবন ইত্যাদি বর্ণনা করবে।","marks":${marks},"answer":"শৈশব জীবনের সবচেয়ে মধুর ও স্মরণীয় সময়। আমার শৈশব কেটেছে নূরপুর গ্রামে, বাবা-মায়ের স্নেহ-ভালোবাসায় ঘেরা এক আনন্দময় পরিবেশে।<br><br>আমার বাবা-মা ছিলেন আমার শৈশবের কেন্দ্রবিন্দু। মা আমাকে প্রথম বর্ণমালা শিখিয়েছিলেন, আর বাবা রাতের বেলা গল্প শোনাতেন। আমার ছোট ছোট ভুলের জন্য তারা আমাকে কখনো শাসন করেননি; তাদের ভালোবাসায় আমি নিরাপদ ও সুখী বোধ করতাম। বর্ষার বিকেলে মায়ের হাতে পিঠা খাওয়া আর বাবার মুখে শোনা শৈশবের গল্প আজও আমার মনে দাগ কেটে আছে।<br><br>আমার বিদ্যালয়ের অভিজ্ঞতাও শৈশবের আনন্দময় অংশ। আমার প্রথম শিক্ষিকা ফাতিমা ম্যাডাম আমাকে অত্যন্ত স্নেহ করতেন। তাঁর কাছে আমি পড়তে ও লিখতে শিখি এবং অনেক বন্ধু তৈরি করি। টিফিনের বিরতিতে আমরা বিদ্যালয়ের মাঠে খেলাধুলা করতাম। বার্ষিক ক্রীড়া প্রতিযোগিতায় দৌড়ে প্রথম হয়ে পুরস্কার পাওয়ার দিনটি আমি কখনো ভুলব না।<br><br>শৈশবের একটি বিশেষ অনুষ্ঠান হল ঈদ। ঈদের দিন মা আমাদের নতুন জামা কিনে দিতেন, বাবা আমাদের ঈদগাহে নিয়ে যেতেন, আর গোটা গ্রাম যেন হেসে উঠত। আমরা আত্মীয়দের বাড়িতে বেড়াতে যেতাম এবং মিষ্টি খেয়ে আনন্দ করতাম।<br><br>আমার গ্রামীণ জীবন ছিল প্রকৃতির সৌন্দর্যে ভরপুর। পুকুরে মাছ ধরা, শীতের আকাশে ঘুড়ি ওড়ানো, আমগাছের ডালে পাখির ডাক শোনা—এসব ছিল আমার প্রতিদিনের আনন্দ। বন্ধুদের সঙ্গে গাছে উঠে আম পাড়ার স্মৃতিও আমার মনে আছে।<br><br>এখন আমি বড় হয়েছি এবং পড়াশোনায় ব্যস্ত, তবু শৈশবের স্মৃতি আমাকে আজও সুখ দেয়। ক্লান্ত লাগলে আমি সেই দিনগুলোর কথা ভেবে হাসি। সত্যিই শৈশব মানুষের জীবনের সবচেয়ে মধুর অংশ।","options":[],"correctIndex":-1}],"marks":${marks}}`;
    }

    if (isLetterType(questionType)) {
        const marks = questionType.perItemMarks;
        const english = language === "EN";
        if (letterMode === "application") {
            return english
                ? `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"Imagine, you are a student of Nurpur High School, Rupganj. There is no canteen on your school campus. Now, write an application to the Headmaster of your school praying for a canteen, providing hygienic tiffin.","marks":${marks},"answer":"12 December 2026<br>To<br>The Headmaster<br>Nurpur High School<br>Rupganj, Narayanganj<br><br>Subject: Prayer for opening a canteen on the school campus.<br><br>Sir,<br>With due respect and humble submission, I beg to state that our school has no canteen on its campus. As a result, the students have to buy stale and unhygienic food from roadside vendors, which often makes them sick.<br>A canteen on the campus would supply fresh and hygienic tiffin at a reasonable price and keep the students healthy. I, therefore, pray and hope that you would kindly take the necessary steps to open a canteen on our school campus.<br><br>Yours obediently,<br>Rahim<br>Class 9, Roll 3<br>Nurpur High School","options":[],"correctIndex":-1}],"marks":${marks}}`
                : `{"type":"CQ","language":"BN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"মনে কর, তুমি নূরপুর উচ্চ বিদ্যালয়ের নবম শ্রেণির একজন ছাত্র। তোমার বিদ্যালয় ক্যাম্পাসে কোনো ক্যান্টিন নেই। এখন তোমার বিদ্যালয়ের প্রধান শিক্ষকের কাছে একটি ক্যান্টিন স্থাপন করে স্বাস্থ্যসম্মত টিফিন সরবরাহের অনুমতি চেয়ে একটি আবেদনপত্র লেখ।","marks":${marks},"answer":"১২ ডিসেম্বর ২০২৬<br>বরাবর<br>প্রধান শিক্ষক<br>নূরপুর উচ্চ বিদ্যালয়<br>রূপগঞ্জ, নারায়ণগঞ্জ<br><br>বিষয়: বিদ্যালয় ক্যাম্পাসে একটি ক্যান্টিন স্থাপনের জন্য আবেদন।<br><br>জনাব,<br>সবিনয় নিবেদন এই যে, আমাদের বিদ্যালয় ক্যাম্পাসে কোনো ক্যান্টিন নেই। ফলে ছাত্রছাত্রীরা রাস্তার পাশের দোকান থেকে পুরোনো ও অস্বাস্থ্যকর খাবার কিনে খায় এবং অনেকেই অসুস্থ হয়ে পড়ে।<br>ক্যাম্পাসে একটি ক্যান্টিন থাকলে ছাত্রছাত্রীরা সুলভ মূল্যে টাটকা ও স্বাস্থ্যসম্মত টিফিন পাবে এবং সুস্থ থাকবে। তাই আমি সবিনয়ভাবে প্রার্থনা করি, আপনি বিষয়টি সদয় বিবেচনা করে আমাদের বিদ্যালয় ক্যাম্পাসে একটি ক্যান্টিন স্থাপনের প্রয়োজনীয় ব্যবস্থা গ্রহণ করবেন।<br><br>বিনীত<br>রহিম<br>নবম শ্রেণি, রোল ৩<br>নূরপুর উচ্চ বিদ্যালয়","options":[],"correctIndex":-1}],"marks":${marks}}`;
        }
        return english
            ? `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"Suppose you are Rahim, a student of Nurpur High School, Rupganj. Your annual examination is near. Now, write a letter to your friend Rifat describing how you are preparing for the examination.","marks":${marks},"answer":"12 December 2026<br>Dear Rifat,<br>I received your letter yesterday and was glad to know that you are well. In your letter you wanted to know how I am preparing for the coming annual examination.<br>I have already revised every subject once and am now practising the model questions of each chapter. I study for about four hours every morning and two hours at night, and I never sit with my books after midnight. I take a short walk in the afternoon and try to keep myself free from worry. My teachers are very helpful, and they clear my doubts whenever I go to them. I hope to do well in the examination.<br>Please convey my regards to your parents. More when we meet.<br><br>Yours ever,<br>Rahim","options":[],"correctIndex":-1}],"marks":${marks}}`
            : `{"type":"CQ","language":"BN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"মনে কর, তুমি রহিম, নূরপুর উচ্চ বিদ্যালয়ের নবম শ্রেণির একজন শিক্ষার্থী। তোমার বার্ষিক পরীক্ষা নিকটে। এখন পরীক্ষার প্রস্তুতি সম্পর্কে জানিয়ে তোমার বন্ধু রফিককে একটি পত্র লেখ।","marks":${marks},"answer":"১২ ডিসেম্বর ২০২৬<br>প্রিয় রফিক,<br>আমার শুভেচ্ছা নিও। গতকাল তোমার পত্র পেয়ে খুব খুশি হলাম এবং জেনেছি তুমি ভালো আছ।<br>তুমি আমার বার্ষিক পরীক্ষার প্রস্তুতি সম্পর্কে জানতে চেয়েছ। আমি ইতোমধ্যে সব বিষয় একবার পড়া শেষ করেছি এবং এখন প্রতিটি অধ্যায়ের মডেল প্রশ্ন অনুশীলন করছি। প্রতিদিন সকালে প্রায় চার ঘণ্টা এবং রাতে দুই ঘণ্টা পড়ি; মধ্যরাতের পরে আর পড়ি না। বিকেলে কিছুক্ষণ হাঁটি এবং মনকে প্রফুল্ল রাখার চেষ্টা করি। শিক্ষকরা আমার যেকোনো প্রশ্নের উত্তর দিতে সবসময় তৈরি আছেন। আশা করি পরীক্ষায় ভালো ফল করব।<br>তোমার বাবা-মাকে আমার সালাম জানিও। আর দেখা হলে বিস্তারিত কথা হবে।<br><br>তোমার বন্ধু<br>রহিম","options":[],"correctIndex":-1}],"marks":${marks}}`;
    }

    if (isConnectorType(questionType)) {
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"Student life is the best time in life (a) ______ almost every student is free from cares (b) ______ anxieties of life. He has nothing to do (c) ______ study. (d) ______, a student should read novels, magazines, newspapers (e) ______ textbooks.","passage":"","gapAnswers":["because","and","but","Besides","as well as"],"options":[],"correctIndex":-1,"parts":[],"marks":5}`;
    }

    if (questionType.key === "gap_fill_words") {
        if (boxItemCount(itemCount) === 5) {
            return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"We live (a) ______ a society, so we must learn how to live (b) ______ others. A good citizen is always (c) ______ for his duties. He speaks (d) ______ everyone politely and takes care (e) ______ his neighbours.","passage":"in, with, responsible, to, of","gapAnswers":["in","with","responsible","to","of"],"options":[],"correctIndex":-1,"parts":[],"marks":5}`;
        }
        return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"We live (a) ______ a society, so we must learn how to live (b) ______ others. A good citizen is always (c) ______ for his duties. He speaks (d) ______ everyone politely and takes care (e) ______ his neighbours. We should not (f) ______ the customs of our society. We must obey (g) ______ laws of the land. It is a (h) ______ to serve the community. We should do (i) ______ good deed every day and live (j) ______ peace.","passage":"with, at, a, the, dislike, responsible, to, of, privilege, in","gapAnswers":["in","with","responsible","to","of","dislike","the","privilege","a","at"],"options":[],"correctIndex":-1,"parts":[],"marks":10}`;
    }

    switch (questionType.shape) {
        case "mcq":
            return MCQ_SAMPLE;
        case "parts":
            return CQ_ANSWER_SAMPLE;
        case "gap_fill":
            return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"A short paragraph on the topic with (a) ______, (b) ______, (c) ______, (d) ______ and (e) ______ in place.","passage":"The reference text printed in the box above the paragraph.","gapAnswers":["first answer","second answer","third answer","fourth answer","fifth answer"],"options":[],"correctIndex":-1,"parts":[],"marks":5}`;
        case "table_completion":
            return `{"type":"CQ","language":"EN","difficulty":"MEDIUM","stem":"","passage":"The reference text printed in the box above the table.","tableCompletion":{"caption":"the passage's subject","columns":["Event","Year/Time","Place","Achievement"],"rows":[[{"text":"Was born","gap":false},{"text":"","gap":true},{"text":"Ohio","gap":false},{"text":"","gap":true}],[{"text":"","gap":true},{"text":"1969","gap":false},{"text":"the Moon","gap":false},{"text":"first person to walk on the Moon","gap":false}]]},"gapAnswers":["1930","joined NASA","served as a pilot","Apollo 11","returned to Earth"],"options":[],"correctIndex":-1,"parts":[],"marks":5}`;
        default:
            return `{"type":"CQ","language":"BN","difficulty":"MEDIUM","stem":"","options":[],"correctIndex":-1,"parts":[{"key":"a","text":"the item exactly as it will print","marks":${questionType.perItemMarks},"answer":"the model answer or the marking points","options":[],"correctIndex":-1}],"marks":${questionType.perItemMarks}}`;
    }
}

function bothNames(name: string, nameBn?: string | null) {
    const secondary = nameBn?.trim();
    return secondary && secondary !== name ? `${name} (${secondary})` : name;
}

export function buildCurriculumPrompt(
    input: CurriculumGenerationInput,
    avoid: string[] = [],
) {
    const type = input.type;
    const amount = clampGenerationAmount(input.amount);
    const questionType = input.questionType ?? null;
    const rules = curriculumTypeRules(
        questionType,
        type,
        input.itemCount,
        input.letterMode,
        input.subjectName,
    );
    const sample = curriculumSample(
        questionType,
        type,
        input.itemCount,
        input.letterMode,
        input.language,
        input.subjectName,
    );
    const typeNames = questionType
        ? curriculumTypeName(questionType)
        : type === "MCQ"
          ? "multiple-choice (MCQ)"
          : "creative (CQ)";
    const typeInstruction = questionType?.instructionBn?.trim() ||
        questionType?.instruction?.trim() ||
        "";

    const chapterList = input.chapters
        .map((chapter, index) => {
            const title = bothNames(chapter.title, chapter.titleBn);
            const lessons = (chapter.lessons ?? [])
                .map((lesson) => lesson.trim())
                .filter(Boolean);
            return `${index + 1}. ${title}${lessons.length ? ` — lessons: ${lessons.join("; ")}` : ""}`;
        })
        .join("\n");

    return `You write practice questions for a Bangladeshi school question bank. The questions are for ${bothNames(`Class ${input.className}`, input.classNameBn && `Class ${input.classNameBn}`)}, subject ${bothNames(input.subjectName, input.subjectNameBn)}, following the National Curriculum and Textbook Board (NCTB) syllabus of Bangladesh.

Return one JSON object and nothing else:
{"questions":[${sampleWithChapter(sample)}]}

Write exactly ${amount} question${amount === 1 ? "" : "s"} of the type ${typeNames} covering only these chapters:
${chapterList}
${typeInstruction ? `\nThe question type's instruction is: ${typeInstruction}\n` : ""}
${avoid.length > 0 ? `\nQuestions already written for this same class, subject and chapters — write ${amount} more that test different facts and repeat none of them:\n${avoid.map((stem, index) => `${index + 1}. ${stem.replace(/\s+/g, " ").slice(0, 200)}`).join("\n")}\n` : ""}
Rules:
- The "questions" array must hold exactly ${amount} question object${amount === 1 ? "" : "s"}. Count them before you reply and do not stop early.
- Cover only the chapters listed above; do not ask about other chapters of the subject.
- Write the questions from your own knowledge of the NCTB syllabus for this class and subject.${input.webSearch ? "\n- Use the web search tool to check any fact, date, name, number or recent development you are not fully sure about, so the questions are correct and current." : ""}
- ${CURRICULUM_LANGUAGE_RULE[input.language]}
- ${DIFFICULTY_RULE[input.difficulty ?? "AUTO"]}
- Spread the questions across the listed chapters. No two questions may test the same fact.
- Set "chapter" to the number of the chapter from the list above that each question comes from.
${rules}
- Do not ask about page numbers, chapter numbers, figure numbers or anything that only makes sense while looking at a printed page.
- Use plain text. Write subscripts and superscripts as <sub>...</sub> and <sup>...</sup>.
- Set "type" to "${type}" and "language" to "${input.language}" on every question.`;
}

function draftKey(draft: QuestionDraft) {
    const normalize = (value: string) =>
        value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    const stem = normalize(draft.stem);
    // Written registry types keep the prompt in part "a" and leave the stem blank;
    // a table-completion or matching draft carries everything in its grid.
    const matching = draft.matchingColumns
        ? draft.matchingColumns.rows
              .flatMap((row) => row.map(normalize))
              .filter(Boolean)
              .join(" | ")
        : "";
    const order = draft.sentenceOrder
        ? draft.sentenceOrder.sentences.map(normalize).filter(Boolean).join(" | ")
        : "";
    const table = draft.tableCompletion
        ? [
              draft.tableCompletion.caption ?? "",
              ...draft.tableCompletion.columns,
              ...draft.tableCompletion.rows.flatMap((row) =>
                  row.map((cell) => cell.text),
              ),
          ]
              .map(normalize)
              .filter(Boolean)
              .join(" | ")
        : "";
    return (
        stem ||
        matching ||
        order ||
        table ||
        draft.parts.map((part) => normalize(part.text)).filter(Boolean).join(" | ")
    );
}

export function uniqueDrafts<T extends QuestionDraft>(drafts: T[]) {
    const seen = new Set<string>();
    return drafts.filter((draft) => {
        const key = draftKey(draft);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function mergeNotice(current: string | undefined, next: string | undefined) {
    if (!next) return current;
    return current ? `${current} ${next}` : next;
}

const DIFFICULTY_LEVELS: QuestionDifficultyValue[] = ["EASY", "MEDIUM", "HARD"];

/**
 * A fixed choice wins over whatever the model said. AUTO keeps the model's
 * labels and spreads the ones it left out across the three levels.
 */
function withDifficulty<T extends QuestionDraft>(
    drafts: T[],
    choice: DifficultyChoice,
): T[] {
    if (choice !== "AUTO") {
        return drafts.map((draft) => ({ ...draft, difficulty: choice }));
    }
    return drafts.map((draft, index) =>
        draft.difficulty
            ? draft
            : {
                  ...draft,
                  difficulty: DIFFICULTY_LEVELS[index % DIFFICULTY_LEVELS.length],
              },
    );
}

/**
 * A word box is printed display only, so its order is shuffled away from the
 * answer order the model wrote it in (a, b, c … otherwise copies the box).
 */
function shuffleBoxes<T extends QuestionDraft>(
    drafts: T[],
    questionType: CurriculumGenerationInput["questionType"],
): T[] {
    if (!isWordBoxKey(questionType?.key)) return drafts;
    return drafts.map((draft) =>
        draft.passage
            ? { ...draft, passage: shuffleWordBox(draft.passage) }
            : draft,
    );
}

type AiConfig = Parameters<typeof callProvider>[0];

type BatchResult =
    | {
          ok: true;
          drafts: RawDraft[];
          tokensUsed: number | null;
          webSearchUsed: boolean;
          notice?: string;
      }
    | { ok: false; error: string };

/** One provider call, with the best-effort top-up, for a set of chapters. */
async function runChapterBatch(
    config: AiConfig,
    input: CurriculumGenerationInput,
    chapters: CurriculumChapterPrompt[],
    amount: number,
): Promise<BatchResult> {
    let text: string;
    let tokensUsed: number | null;
    let webSearchUsed = false;
    let notice: string | undefined;

    try {
        const call = await callProvider(config, {
            prompt: buildCurriculumPrompt({ ...input, chapters, amount }),
            webSearch: input.webSearch,
        });
        if (!call.ok) return { ok: false, error: call.error };
        text = call.text;
        tokensUsed = call.tokensUsed;
        webSearchUsed = call.webSearchUsed === true;
        notice = call.notice;
    } catch (error) {
        return { ok: false, error: describeTransportError(error) };
    }

    const parsed = readDrafts(text, input.language);
    if (!parsed) {
        return {
            ok: false,
            error: "The AI reply was not valid JSON. Try the same chapters again.",
        };
    }

    let drafts: RawDraft[] = uniqueDrafts(
        parsed.filter((draft) => draft.type === input.type),
    ).slice(0, amount);
    if (drafts.length === 0) {
        return {
            ok: false,
            error: `The AI reply did not contain any ${input.type} questions. Try again with fewer chapters.`,
        };
    }

    if (drafts.length < amount) {
        const missing = amount - drafts.length;
        try {
            const extra = await callProvider(config, {
                prompt: buildCurriculumPrompt(
                    { ...input, chapters, amount: missing },
                    drafts.map((draft) => draft.stem),
                ),
                webSearch: input.webSearch,
            });
            if (extra.ok) {
                if (extra.tokensUsed !== null || tokensUsed !== null) {
                    tokensUsed = (tokensUsed ?? 0) + (extra.tokensUsed ?? 0);
                }
                webSearchUsed = webSearchUsed || extra.webSearchUsed === true;
                notice = mergeNotice(notice, extra.notice);
                const extraDrafts = readDrafts(extra.text, input.language);
                if (extraDrafts) {
                    drafts = uniqueDrafts([
                        ...drafts,
                        ...extraDrafts.filter((draft) => draft.type === input.type),
                    ]).slice(0, amount);
                }
            }
        } catch {
            // The first batch is still usable; a failed top-up only leaves the run short.
        }
        if (drafts.length < amount) {
            notice = mergeNotice(
                notice,
                `The AI wrote ${drafts.length} of the ${amount} questions you asked for. Generate again for the rest.`,
            );
        }
    }

    return { ok: true, drafts, tokensUsed, webSearchUsed, notice };
}

export async function generateCurriculumQuestions(
    input: CurriculumGenerationInput,
): Promise<GenerateResult> {
    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };

    const { config } = loaded;
    const perChapter = input.perChapter ?? null;

    if (!perChapter) {
        const batch = await runChapterBatch(
            config,
            input,
            input.chapters,
            clampGenerationAmount(input.amount),
        );
        if (!batch.ok) {
            return {
                ok: false,
                error: batch.error,
                provider: config.provider,
                model: config.model,
            };
        }

        const placed: GeneratedDraft[] = batch.drafts.map((draft) => ({
            ...draft,
            chapterId: resolveChapterRef(input.chapters, draft.chapterRef),
        }));

        return {
            ok: true,
            drafts: shuffleBoxes(
                spreadCorrectOptions(
                    withDifficulty(placed, input.difficulty ?? "AUTO"),
                ),
                input.questionType,
            ),
            provider: config.provider,
            model: config.model,
            tokensUsed: batch.tokensUsed,
            webSearchUsed: batch.webSearchUsed,
            notice: batch.notice,
        };
    }

    // One call per chapter keeps every reply inside the provider's output cap
    // and files each question under the chapter it was written for.
    const size = clampGenerationAmount(perChapter);
    const collected: GeneratedDraft[] = [];
    const missingChapters: string[] = [];
    let firstError: string | null = null;
    let tokensUsed: number | null = null;
    let webSearchUsed = false;
    let notice: string | undefined;

    for (let idx = 0; idx < input.chapters.length; idx++) {
        const chapter = input.chapters[idx];
        const chapterTitle = chapter.titleBn?.trim() || chapter.title;
        const batch = await runChapterBatch(config, input, [chapter], size);
        if (!batch.ok) {
            firstError ??= batch.error;
            missingChapters.push(chapterTitle);
            await input.onProgress?.({
                chapterIndex: idx + 1,
                totalChapters: input.chapters.length,
                produced: collected.length,
                chapterTitle,
            });
            continue;
        }
        collected.push(
            ...batch.drafts.map((draft) => ({ ...draft, chapterId: chapter.id })),
        );
        webSearchUsed = webSearchUsed || batch.webSearchUsed;
        notice = mergeNotice(notice, batch.notice);
        if (batch.tokensUsed !== null || tokensUsed !== null) {
            tokensUsed = (tokensUsed ?? 0) + (batch.tokensUsed ?? 0);
        }
        await input.onProgress?.({
            chapterIndex: idx + 1,
            totalChapters: input.chapters.length,
            produced: collected.length,
            chapterTitle,
        });
    }

    if (collected.length === 0) {
        return {
            ok: false,
            error:
                firstError ??
                `The AI did not return any ${input.type} questions. Try again.`,
            provider: config.provider,
            model: config.model,
        };
    }

    if (missingChapters.length > 0) {
        notice = mergeNotice(
            notice,
            `No questions came back for ${missingChapters.join(", ")}. Generate that chapter again.`,
        );
    }

    return {
        ok: true,
        drafts: shuffleBoxes(
            spreadCorrectOptions(
                withDifficulty(uniqueDrafts(collected), input.difficulty ?? "AUTO"),
            ),
            input.questionType,
        ),
        provider: config.provider,
        model: config.model,
        tokensUsed,
        webSearchUsed,
        notice,
    };
}

export async function generateQuestions(
    input: GenerationInput,
): Promise<GenerateResult> {
    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };

    const { config } = loaded;
    const amount = clampGenerationAmount(input.amount);

    let text: string;
    let tokensUsed: number | null;
    try {
        const call = await callProvider(config, {
            prompt: buildGenerationPrompt({ ...input, amount }),
        });
        if (!call.ok) {
            return {
                ok: false,
                error: call.error,
                provider: config.provider,
                model: config.model,
            };
        }
        text = call.text;
        tokensUsed = call.tokensUsed;
    } catch (error) {
        return {
            ok: false,
            error: describeTransportError(error),
            provider: config.provider,
            model: config.model,
        };
    }

    const parsed = readDrafts(text, input.language);
    if (!parsed) {
        return {
            ok: false,
            error: "The AI reply was not valid JSON. Try the same chapters again.",
            provider: config.provider,
            model: config.model,
        };
    }

    const drafts = spreadCorrectOptions(
        parsed.filter((draft) => draft.type === input.type).slice(0, amount),
    );
    if (drafts.length === 0) {
        return {
            ok: false,
            error: `The AI reply did not contain any ${input.type} questions. Try again with fewer chapters.`,
            provider: config.provider,
            model: config.model,
        };
    }

    return {
        ok: true,
        drafts,
        provider: config.provider,
        model: config.model,
        tokensUsed,
    };
}

/* ------------------------------------------------------------------ */
/* Primary (class 1–5) section items                                   */
/* ------------------------------------------------------------------ */

export type GroupGenerationInput = {
    groupKind: string;
    className: string;
    classNameBn?: string | null;
    subjectName: string;
    subjectNameBn?: string | null;
    count: number;
    language: QuestionLanguageValue;
    /** Prompts the paper already uses; the model must not repeat them. */
    avoid?: string[];
    /** The registry definition; resolved from groupKind when omitted. */
    def?: GroupKindDef | null;
    /** Curriculum chapters the items must come from, and be filed under. */
    chapters?: CurriculumChapterPrompt[];
    /** Write a model answer for every item, even a written one. */
    withAnswers?: boolean;
};

export type GroupGenerateResult =
    | {
          ok: true;
          items: GroupItem[];
          provider: string;
          model: string;
          tokensUsed: number | null;
      }
    | { ok: false; error: string; provider?: string; model?: string };

export function groupSample(def: GroupKindDef, withAnswers = false) {
    switch (def.shape) {
        case "mcq":
            return '[{"prompt":"the question","options":["first option","second option","third option","fourth option"],"correctIndex":1}]';
        case "matching":
            return '[{"prompt":"left-column word","answer":"the word from the right column that matches it"}]';
        case "table":
            return '[{"prompt":"the field printed on the form","answer":"what the pupil should write there"}]';
        case "topic":
            return withAnswers
                ? '[{"prompt":"the title or topic to write about","answer":"what a good answer must cover, as a few marking points"}]'
                : '[{"prompt":"the title or topic to write about","answer":""}]';
        default:
            return '[{"prompt":"the word, letter group or sentence exactly as it should print","answer":"the expected answer"}]';
    }
}

function groupShapeRules(def: GroupKindDef, withAnswers = false) {
    switch (def.shape) {
        case "mcq":
            return `- Each item has exactly four options, all four filled in, and exactly one correct answer. Set "correctIndex" to 0, 1, 2 or 3.
- Spread the correct answers over the four positions; do not always put the answer first.
- Never use "all of the above", "none of the above" or an option that refers to the others.`;
        case "matching":
            return `- Each item's "prompt" is a word or phrase for the left column and "answer" is its match for the right column.
- No two answers may be the same.
- Keep both columns short, as they print on a primary paper.`;
        case "table":
            return `- Each item's "prompt" is one field or heading of the form and "answer" is what the pupil writes there.
- Keep every answer to a few words.`;
        case "topic":
            return withAnswers
                ? `- Each item's "prompt" is the title or topic the pupil writes about.
- Fill "answer" with the points a marker looks for: what a good answer must mention, in a few short lines.
- Give ${def.key === "poem" ? "poem titles that suit the class" : "topics that suit the class and the subject"}.`
                : `- Each item's "prompt" is the title or topic the pupil writes about.
- Leave "answer" empty: the teacher marks a written piece, so there is no single correct answer.
- Give ${def.key === "poem" ? "poem titles that suit the class" : "topics that suit the class and the subject"}.`;
        default:
            return `- Each item's "prompt" is the short piece the pupil answers and "answer" is the expected answer.
- Keep both the prompt and the answer short, as they print on a primary paper.
- Never add numbering, lettering or bullet marks to the prompt; the paper adds those.`;
    }
}

export function buildGroupPrompt(input: GroupGenerationInput) {
    const def = input.def ?? groupKindDef(input.groupKind);
    if (!def) return "";
    const amount = clampGenerationAmount(input.count);
    const withAnswers = input.withAnswers === true;
    const avoid = (input.avoid ?? [])
        .map((prompt) => prompt.replace(/\s+/g, " ").trim().slice(0, 160))
        .filter(Boolean)
        .slice(0, 120);
    const chapters = input.chapters ?? [];
    const chapterList = chapters
        .map((chapter, index) => {
            const title = bothNames(chapter.title, chapter.titleBn);
            const lessons = (chapter.lessons ?? [])
                .map((lesson) => lesson.trim())
                .filter(Boolean);
            return `${index + 1}. ${title}${lessons.length ? ` — lessons: ${lessons.join("; ")}` : ""}`;
        })
        .join("\n");

    return `You write the items of one section of a Bangladeshi primary school exam paper, for ${bothNames(
        `Class ${input.className}`,
        input.classNameBn && `Class ${input.classNameBn}`,
    )}, subject ${bothNames(input.subjectName, input.subjectNameBn)}.

The section is "${def.labelBn}" (${def.label}): ${def.instructionBn}
${chapters.length > 0 ? `\nCover only these chapters:\n${chapterList}\n` : ""}
Return one JSON object and nothing else:
{"items":${groupSample(def, withAnswers)}}

Write exactly ${amount} item${amount === 1 ? "" : "s"} that fit a class ${input.className} pupil${chapters.length > 0 ? " and come only from the chapters listed above" : " following the NCTB primary syllabus"}, and nothing else.
${avoid.length > 0 ? `\nThe section already holds these items — write ${amount} new ones and repeat none of them:\n${avoid.map((prompt, index) => `${index + 1}. ${prompt}`).join("\n")}\n` : ""}
Rules:
- The "items" array must hold exactly ${amount} item object${amount === 1 ? "" : "s"}. Count them before you reply and do not stop early.
- No two items may ask the same thing.
- ${CURRICULUM_LANGUAGE_RULE[input.language]}
- Match the class: use words and concepts a class ${input.className} pupil knows from the textbook.
${chapters.length > 0 ? `- Spread the items across the chapters and set "chapter" to the number of the chapter each item comes from.\n` : ""}- Use plain text, no HTML except <sub>...</sub> and <sup>...</sup>.
${groupShapeRules(def, withAnswers)}`;
}

export async function generateGroupItems(
    input: GroupGenerationInput,
): Promise<GroupGenerateResult> {
    const def = input.def ?? groupKindDef(input.groupKind);
    if (!def) return { ok: false, error: "That section type is not available." };

    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };

    const { config } = loaded;
    const amount = clampGenerationAmount(input.count);

    let text: string;
    let tokensUsed: number | null;
    try {
        const call = await callProvider(config, {
            prompt: buildGroupPrompt({ ...input, count: amount }),
        });
        if (!call.ok) {
            return {
                ok: false,
                error: call.error,
                provider: config.provider,
                model: config.model,
            };
        }
        text = call.text;
        tokensUsed = call.tokensUsed;
    } catch (error) {
        return {
            ok: false,
            error: describeTransportError(error),
            provider: config.provider,
            model: config.model,
        };
    }

    const items = readGroupItems(readJson(text), def, amount, {
        chapters: input.chapters,
    });
    if (items.length === 0) {
        return {
            ok: false,
            error: `The AI did not return any ${def.label} items. Try again.`,
            provider: config.provider,
            model: config.model,
        };
    }

    return {
        ok: true,
        items,
        provider: config.provider,
        model: config.model,
        tokensUsed,
    };
}
