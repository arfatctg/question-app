import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";
import {
  sectionMarks,
  type GroupItem,
  type GroupShape,
} from "../src/lib/group-kinds";
import { clampItemMarks } from "../src/lib/paper-utils";
import { buildFingerprint } from "../src/lib/question-fingerprint";
import {
  buildSearchText,
  parseQuestionPayload,
  type QuestionLanguageValue,
} from "../src/lib/questions";

const prisma = new PrismaClient();

type ChapterSpec = { order: number; title: string; titleBn: string };
type SeedItem = Omit<GroupItem, "chapterId"> & { chapterOrder: number };
type SectionSeed = {
  groupKind: string;
  items: SeedItem[];
};
type SubjectKey = "bangla" | "english" | "math";
type ClassKey = "play" | "nursery";

const SVG_SHAPES = {
  square:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72"><rect x="6" y="6" width="60" height="60" fill="none" stroke="#111827" stroke-width="2.5"/></svg>',
    ),
  rectangle:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="104" height="68" viewBox="0 0 104 68"><rect x="6" y="6" width="92" height="56" fill="none" stroke="#111827" stroke-width="2.5"/></svg>',
    ),
  triangle:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="88" height="72" viewBox="0 0 88 72"><polygon points="44,6 82,66 6,66" fill="none" stroke="#111827" stroke-width="2.5"/></svg>',
    ),
  circle:
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72"><circle cx="36" cy="36" r="30" fill="none" stroke="#111827" stroke-width="2.5"/></svg>',
    ),
};

const CHAPTERS: Record<ClassKey, Record<SubjectKey, ChapterSpec[]>> = {
  play: {
    bangla: [
      { order: 1, title: "Vowels (অ – ঔ)", titleBn: "স্বরবর্ণ (অ – ঔ)" },
      { order: 2, title: "Consonants (ক – ঁ)", titleBn: "ব্যঞ্জনবর্ণ (ক – ঁ)" },
      { order: 3, title: "Fill in the Gaps & Rearrange", titleBn: "খালিঘর পূরণ ও সাজিয়ে লেখা" },
      { order: 4, title: "Letter Recognition & Matching", titleBn: "বর্ণ চেনা ও মিলকরণ" },
      { order: 5, title: "Rhymes & Oral Topics", titleBn: "ছড়া ও মৌখিক (মাস, ফুল, ফল, পশু-পাখি)" },
    ],
    english: [
      { order: 1, title: "Capital Letters (A – Z)", titleBn: "বড় হাতের অক্ষর (A – Z)" },
      { order: 2, title: "Small Letters (a – z)", titleBn: "ছোট হাতের অক্ষর (a – z)" },
      { order: 3, title: "Fill in the Gaps & Rearrange", titleBn: "খালিঘর পূরণ ও সাজিয়ে লেখা" },
      { order: 4, title: "Matching & Words with Letters", titleBn: "মিলকরণ ও বর্ণ দিয়ে শব্দ" },
      { order: 5, title: "Rhymes, Names & Oral Questions", titleBn: "ছড়া, নাম ও মৌখিক প্রশ্ন" },
    ],
    math: [
      { order: 1, title: "Bangla Numbers (১ – ৩০)", titleBn: "বাংলা সংখ্যা (১ – ৩০)" },
      { order: 2, title: "English Numbers (1 – 20)", titleBn: "ইংরেজি সংখ্যা (1 – 20)" },
      { order: 3, title: "Missing Numbers & Rearrange", titleBn: "খালিঘর পূরণ ও সাজিয়ে লেখা" },
      { order: 4, title: "Line Matching & Shapes", titleBn: "দাগ টেনে মিলকরণ ও আকৃতি" },
      { order: 5, title: "Oral Number Reading & Math Units", titleBn: "সংখ্যা চেনা ও গাণিতিক একক (মৌখিক)" },
    ],
  },
  nursery: {
    bangla: [
      { order: 1, title: "Vowels & Consonants (অ – ঁ)", titleBn: "স্বরবর্ণ ও ব্যঞ্জনবর্ণ (অ – ঁ)" },
      { order: 2, title: "Vowel Signs & Two-Letter Words", titleBn: "কার-চিহ্ন ও দুই অক্ষরের শব্দ" },
      { order: 3, title: "Fill in the Gaps & Rearrange", titleBn: "খালিঘর পূরণ ও এলোমেলো বর্ণ সাজানো" },
      { order: 4, title: "Letter & Word Matching", titleBn: "বর্ণ ও শব্দ মিলকরণ" },
      { order: 5, title: "Rhymes & Oral General Knowledge", titleBn: "ছড়া ও সাধারণ জ্ঞান (মৌখিক)" },
    ],
    english: [
      { order: 1, title: "Alphabet (A–Z, a–z) & Writing", titleBn: "বর্ণমালা (A–Z, a–z) ও লেখা" },
      { order: 2, title: "Fill in the Gaps & Rearrange Letters", titleBn: "খালিঘর পূরণ ও সাজিয়ে লেখা" },
      { order: 3, title: "Words with A–Z & Matching", titleBn: "বর্ণ দিয়ে শব্দ ও মিলকরণ" },
      { order: 4, title: "Rhymes & Oral Names", titleBn: "ছড়া ও নাম বলা" },
      { order: 5, title: "Simple Oral & Short Q&A", titleBn: "সহজ মৌখিক ও সংক্ষিপ্ত প্রশ্নোত্তর" },
    ],
    math: [
      { order: 1, title: "Bangla Numbers (১ – ৫০) & Words", titleBn: "বাংলা সংখ্যা (১ – ৫০) ও কথায় লেখা" },
      { order: 2, title: "English Numbers (1 – 50) & Words", titleBn: "ইংরেজি সংখ্যা (1 – 50) ও কথায় লেখা" },
      { order: 3, title: "Missing Numbers & Rearrange", titleBn: "খালিঘর পূরণ ও সাজিয়ে লেখা" },
      { order: 4, title: "Simple Addition & Subtraction", titleBn: "সহজ যোগ ও বিয়োগ" },
      { order: 5, title: "Matching, Shapes & Math Units", titleBn: "মিলকরণ, আকৃতি ও গাণিতিক একক" },
    ],
  },
};

function blanks(n: number) {
  return Array.from({ length: n }, () => "");
}

const SECTIONS: Record<ClassKey, Record<SubjectKey, SectionSeed[]>> = {
  play: {
    bangla: [
      {
        groupKind: "writing_grid",
        items: [
          {
            chapterOrder: 1,
            prompt: "স্বরবর্ণগুলো লিখ (অ – ঔ) পর্যন্ত।",
            answer: "অ, আ, ই, ঈ, উ, ঊ, ঋ, এ, ঐ, ও, ঔ",
            writingGrid: { columns: 6, cells: blanks(11) },
          },
          {
            chapterOrder: 1,
            prompt: "স্বরবর্ণগুলো লিখ (অ – ঋ) পর্যন্ত।",
            answer: "অ, আ, ই, ঈ, উ, ঊ, ঋ",
            writingGrid: { columns: 7, cells: blanks(7) },
          },
          {
            chapterOrder: 2,
            prompt: "ব্যঞ্জনবর্ণগুলো লিখ (ক – ঁ) পর্যন্ত।",
            answer: "ক থেকে ঁ পর্যন্ত ৩৯টি ব্যঞ্জনবর্ণ",
            writingGrid: { columns: 8, cells: blanks(39) },
          },
          {
            chapterOrder: 2,
            prompt: "ব্যঞ্জনবর্ণগুলো লিখ (ক – ঞ) পর্যন্ত।",
            answer: "ক, খ, গ, ঘ, ঙ, চ, ছ, জ, ঝ, ঞ",
            writingGrid: { columns: 5, cells: blanks(10) },
          },
          {
            chapterOrder: 2,
            prompt: "ব্যঞ্জনবর্ণগুলো লিখ (ট – ন) পর্যন্ত।",
            answer: "ট, ঠ, ড, ঢ, ণ, ত, থ, দ, ধ, ন",
            writingGrid: { columns: 5, cells: blanks(10) },
          },
          {
            chapterOrder: 2,
            prompt: "ব্যঞ্জনবর্ণগুলো লিখ (প – ম) পর্যন্ত।",
            answer: "প, ফ, ব, ভ, ম",
            writingGrid: { columns: 5, cells: blanks(5) },
          },
        ],
      },
      {
        groupKind: "fill_gap_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (অ – ঔ)।",
            answer: "আ, ঈ, ঊ, এ, ও",
            writingGrid: {
              columns: 6,
              cells: ["অ", "", "ই", "", "উ", "", "ঋ", "", "ঐ", "", "ঔ"],
            },
          },
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (ক – ঁ)।",
            answer: "খ, ঘ, চ, জ, ঞ, ঠ, ঢ, ত, দ, ন, ফ, ভ, য, ল, ষ, হ, ঢ়, ৎ, ঃ",
            writingGrid: {
              columns: 8,
              cells: [
                "ক", "", "গ", "", "ঙ", "", "ছ", "",
                "ঝ", "", "ট", "", "ড", "", "ণ", "",
                "থ", "", "ধ", "", "প", "", "ব", "",
                "ম", "", "র", "", "শ", "", "স", "",
                "ড়", "", "য়", "", "ং", "", "ঁ",
              ],
            },
          },
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (ক – ঞ)।",
            answer: "খ, ঘ, চ, জ, ঞ",
            writingGrid: {
              columns: 5,
              cells: ["ক", "", "গ", "", "ঙ", "", "ছ", "", "ঝ", ""],
            },
          },
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (ট – ন)।",
            answer: "ঠ, ঢ, ত, দ, ন",
            writingGrid: {
              columns: 5,
              cells: ["ট", "", "ড", "", "ণ", "", "থ", "", "ধ", ""],
            },
          },
        ],
      },
      {
        groupKind: "rearrange_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "এলোমেলো স্বরবর্ণগুলো সাজিয়ে লিখ (আ – ঔ) পর্যন্ত।",
            answer: "আ, ই, ঈ, উ, ঊ, ঋ, এ, ঐ, ও, ঔ",
            writingGrid: {
              columns: 5,
              headerText: "ঐ, ঔ, ই, উ, ঋ, ও, এ, ঈ, আ, ঊ",
              cells: blanks(10),
            },
          },
          {
            chapterOrder: 3,
            prompt: "এলোমেলো ব্যঞ্জনবর্ণগুলো সাজিয়ে লিখ (স – ঃ) পর্যন্ত।",
            answer: "শ, ষ, স, হ, ড়, ঢ়, য়, ৎ, ং, ঃ",
            writingGrid: {
              columns: 5,
              headerText: "ঃ, ৎ, ষ, হ, ঢ়, য়, ং, ড়, শ, স",
              cells: blanks(10),
            },
          },
          {
            chapterOrder: 3,
            prompt: "এলোমেলো ব্যঞ্জনবর্ণগুলো সাজিয়ে লিখ (ক – ঞ) পর্যন্ত।",
            answer: "ক, খ, গ, ঘ, ঙ, চ, ছ, জ, ঝ, ঞ",
            writingGrid: {
              columns: 5,
              headerText: "গ, ক, ঙ, চ, খ, ঝ, ছ, ঘ, ঞ, জ",
              cells: blanks(10),
            },
          },
          {
            chapterOrder: 3,
            prompt: "এলোমেলো ব্যঞ্জনবর্ণগুলো সাজিয়ে লিখ (ট – ন) পর্যন্ত।",
            answer: "ট, ঠ, ড, ঢ, ণ, ত, থ, দ, ধ, ন",
            writingGrid: {
              columns: 5,
              headerText: "ড, ট, ণ, ত, ঠ, ধ, থ, ঢ, ন, দ",
              cells: blanks(10),
            },
          },
        ],
      },
      {
        groupKind: "line_matching",
        items: [
          { chapterOrder: 4, prompt: "অ", answer: "অ" },
          { chapterOrder: 4, prompt: "আ", answer: "আ" },
          { chapterOrder: 4, prompt: "ই", answer: "ই" },
          { chapterOrder: 4, prompt: "উ", answer: "উ" },
          { chapterOrder: 4, prompt: "এ", answer: "এ" },
          { chapterOrder: 4, prompt: "ক", answer: "ক" },
          { chapterOrder: 4, prompt: "গ", answer: "গ" },
          { chapterOrder: 4, prompt: "চ", answer: "চ" },
          { chapterOrder: 4, prompt: "ট", answer: "ট" },
          { chapterOrder: 4, prompt: "প", answer: "প" },
        ],
      },
      {
        groupKind: "oral_reading",
        items: [
          {
            chapterOrder: 4,
            prompt: "নিচের বর্ণগুলো মুখে বলো: শ, ল, ৎ, ঁ, ম, ন, স, ভ, ফ, হ, ং, ঢ়, র, ড়, ঃ",
          },
          {
            chapterOrder: 4,
            prompt: "নিচের স্বরবর্ণগুলো মুখে বলো: ঐ, ই, অ, ঔ, উ, ঋ, আ, ও, ঈ, এ, ঊ",
          },
          {
            chapterOrder: 4,
            prompt: "নিচের ব্যঞ্জনবর্ণগুলো মুখে বলো: ক, ঘ, চ, ঝ, ট, ড, ত, ধ, প, ব, য, ষ",
          },
        ],
      },
      {
        groupKind: "oral_naming",
        items: [
          { chapterOrder: 5, prompt: "বাংলায় বারো মাসের নাম বলো।", answer: "বৈশাখ, জ্যৈষ্ঠ, আষাঢ়, শ্রাবণ, ভাদ্র, আশ্বিন, কার্তিক, অগ্রহায়ণ, পৌষ, মাঘ, ফাল্গুন, চৈত্র" },
          { chapterOrder: 5, prompt: "সপ্তাহের সাত দিনের নাম বলো।", answer: "শনি, রবি, সোম, মঙ্গল, বুধ, বৃহস্পতি, শুক্র" },
          { chapterOrder: 5, prompt: "বাংলায় পাঁচটি ফলের নাম বলো।", answer: "আম, জাম, কাঁঠাল, লিচু, কলা" },
          { chapterOrder: 5, prompt: "বাংলায় পাঁচটি ফুলের নাম বলো।", answer: "শাপলা, গোলাপ, জবা, গাঁদা, বেলি" },
          { chapterOrder: 5, prompt: "বাংলায় পাঁচটি মাছের নাম বলো।", answer: "ইলিশ, রুই, কাতলা, কৈ, মাগুর" },
          { chapterOrder: 5, prompt: "বাংলায় পাঁচটি পাখির নাম বলো।", answer: "দোয়েল, টিয়া, ময়না, কোকিল, কাক" },
        ],
      },
      {
        groupKind: "rhyme_oral",
        items: [
          { chapterOrder: 5, prompt: "ঝুমকো জবা" },
          { chapterOrder: 5, prompt: "মৌমাছি" },
          { chapterOrder: 5, prompt: "আয় আয় চাঁদ মামা" },
          { chapterOrder: 5, prompt: "আতা গাছে তোতা পাখি" },
          { chapterOrder: 5, prompt: "নোটন নোটন পায়রাগুলো" },
          { chapterOrder: 5, prompt: "খোকন খোকন ডাক পাড়ি" },
        ],
      },
      {
        groupKind: "oral_qa",
        items: [
          { chapterOrder: 5, prompt: "তোমার নাম কী?" },
          { chapterOrder: 5, prompt: "তোমার বিদ্যালয়ের নাম কী?" },
          { chapterOrder: 5, prompt: "তুমি কোন শ্রেণিতে পড়ো?", answer: "প্লে শ্রেণিতে" },
          { chapterOrder: 5, prompt: "আমাদের দেশের নাম কী?", answer: "বাংলাদেশ" },
          { chapterOrder: 5, prompt: "আমাদের জাতীয় ফুলের নাম কী?", answer: "শাপলা" },
          { chapterOrder: 5, prompt: "আমাদের জাতীয় ফলের নাম কী?", answer: "কাঁঠাল" },
          { chapterOrder: 5, prompt: "আমাদের জাতীয় পাখির নাম কী?", answer: "দোয়েল" },
          { chapterOrder: 5, prompt: "আমাদের জাতীয় মাছের নাম কী?", answer: "ইলিশ" },
        ],
      },
    ],
    english: [
      {
        groupKind: "writing_grid",
        items: [
          {
            chapterOrder: 1,
            prompt: "Write Capital letters (A – Z).",
            answer: "A B C D E F G H I J K L M N O P Q R S T U V W X Y Z",
            writingGrid: { columns: 9, cells: blanks(26) },
          },
          {
            chapterOrder: 1,
            prompt: "Write Capital letters (A – M).",
            answer: "A B C D E F G H I J K L M",
            writingGrid: { columns: 7, cells: blanks(13) },
          },
          {
            chapterOrder: 1,
            prompt: "Write Capital letters (N – Z).",
            answer: "N O P Q R S T U V W X Y Z",
            writingGrid: { columns: 7, cells: blanks(13) },
          },
          {
            chapterOrder: 2,
            prompt: "Write the small letters (a – z).",
            answer: "a b c d e f g h i j k l m n o p q r s t u v w x y z",
            writingGrid: { columns: 9, cells: blanks(26) },
          },
          {
            chapterOrder: 2,
            prompt: "Write the small letters (a – m).",
            answer: "a b c d e f g h i j k l m",
            writingGrid: { columns: 7, cells: blanks(13) },
          },
          {
            chapterOrder: 2,
            prompt: "Write the small letters (n – z).",
            answer: "n o p q r s t u v w x y z",
            writingGrid: { columns: 7, cells: blanks(13) },
          },
        ],
      },
      {
        groupKind: "fill_gap_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "Fill in the gaps (a – z).",
            answer: "b, d, f, h, j, l, n, p, r, t, v, x, z",
            writingGrid: {
              columns: 9,
              cells: [
                "a", "", "c", "", "e", "", "g", "", "i",
                "", "k", "", "m", "", "o", "", "q", "",
                "s", "", "u", "", "w", "", "y", "",
              ],
            },
          },
          {
            chapterOrder: 3,
            prompt: "Fill in the gaps (A – Z).",
            answer: "B, D, F, H, J, L, N, P, R, T, V, X, Z",
            writingGrid: {
              columns: 9,
              cells: [
                "A", "", "C", "", "E", "", "G", "", "I",
                "", "K", "", "M", "", "O", "", "Q", "",
                "S", "", "U", "", "W", "", "Y", "",
              ],
            },
          },
          {
            chapterOrder: 3,
            prompt: "Fill in the gaps (A – J).",
            answer: "B, D, F, H, J",
            writingGrid: {
              columns: 5,
              cells: ["A", "", "C", "", "E", "", "G", "", "I", ""],
            },
          },
        ],
      },
      {
        groupKind: "rearrange_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "Rearrange the letters (m – v).",
            answer: "m, n, o, p, q, r, s, t, u, v",
            writingGrid: {
              columns: 10,
              headerText: "o, v, m, p, q, t, s, n, r, u",
              cells: blanks(10),
            },
          },
          {
            chapterOrder: 3,
            prompt: "Rearrange the letters (A – J).",
            answer: "A, B, C, D, E, F, G, H, I, J",
            writingGrid: {
              columns: 10,
              headerText: "D, A, F, B, H, C, J, E, I, G",
              cells: blanks(10),
            },
          },
          {
            chapterOrder: 3,
            prompt: "Rearrange the letters (a – j).",
            answer: "a, b, c, d, e, f, g, h, i, j",
            writingGrid: {
              columns: 10,
              headerText: "c, f, a, e, h, b, j, d, i, g",
              cells: blanks(10),
            },
          },
        ],
      },
      {
        groupKind: "line_matching",
        items: [
          { chapterOrder: 4, prompt: "z", answer: "z" },
          { chapterOrder: 4, prompt: "q", answer: "q" },
          { chapterOrder: 4, prompt: "e", answer: "e" },
          { chapterOrder: 4, prompt: "k", answer: "k" },
          { chapterOrder: 4, prompt: "h", answer: "h" },
          { chapterOrder: 4, prompt: "A", answer: "a" },
          { chapterOrder: 4, prompt: "B", answer: "b" },
          { chapterOrder: 4, prompt: "D", answer: "d" },
          { chapterOrder: 4, prompt: "G", answer: "g" },
          { chapterOrder: 4, prompt: "M", answer: "m" },
        ],
      },
      {
        groupKind: "oral_reading",
        items: [
          {
            chapterOrder: 4,
            prompt: "Say words by the letters: j, x, w, p, r, y, v, u, t, s, m, n",
          },
          {
            chapterOrder: 4,
            prompt: "Say words by the letters: A, B, C, D, E, F, G, H, I, K, L",
          },
          {
            chapterOrder: 4,
            prompt: "Read the letters aloud: Q, Z, W, V, X, J, Y, G, H, K",
          },
        ],
      },
      {
        groupKind: "oral_naming",
        items: [
          { chapterOrder: 5, prompt: "Say the name of 5 Fish.", answer: "Hilsha, Rui, Katla, Koi, Magur" },
          { chapterOrder: 5, prompt: "Say the name of 5 Animals.", answer: "Cow, Cat, Dog, Tiger, Lion" },
          { chapterOrder: 5, prompt: "Say the name of 5 Fruits.", answer: "Apple, Mango, Banana, Orange, Grape" },
          { chapterOrder: 5, prompt: "Say the name of 5 Flowers.", answer: "Rose, Lily, Lotus, Sunflower, Jasmine" },
          { chapterOrder: 5, prompt: "Say the name of 5 Birds.", answer: "Crow, Parrot, Pigeon, Peacock, Duck" },
          { chapterOrder: 5, prompt: "Say the name of 7 Days of the week.", answer: "Saturday, Sunday, Monday, Tuesday, Wednesday, Thursday, Friday" },
        ],
      },
      {
        groupKind: "rhyme_oral",
        items: [
          { chapterOrder: 5, prompt: "Thank You God" },
          { chapterOrder: 5, prompt: "Twinkle Twinkle Little Star" },
          { chapterOrder: 5, prompt: "Johnny Johnny Yes Papa" },
          { chapterOrder: 5, prompt: "Baa Baa Black Sheep" },
          { chapterOrder: 5, prompt: "Humpty Dumpty" },
          { chapterOrder: 5, prompt: "Rain Rain Go Away" },
        ],
      },
      {
        groupKind: "oral_qa",
        items: [
          { chapterOrder: 5, prompt: "What is your school's name?" },
          { chapterOrder: 5, prompt: "What class do you read in?", answer: "I read in class Play." },
          { chapterOrder: 5, prompt: "How old are you?" },
          { chapterOrder: 5, prompt: "What is your name?" },
          { chapterOrder: 5, prompt: "What is your father's name?" },
          { chapterOrder: 5, prompt: "What is your mother's name?" },
          { chapterOrder: 5, prompt: "What is the name of our country?", answer: "Bangladesh" },
          { chapterOrder: 5, prompt: "What is our national flower?", answer: "Water lily" },
        ],
      },
    ],
    math: [
      {
        groupKind: "writing_grid",
        items: [
          {
            chapterOrder: 1,
            prompt: "১ – ৩০ পর্যন্ত লিখ।",
            answer: "১ থেকে ৩০ পর্যন্ত",
            writingGrid: { columns: 8, cells: blanks(30) },
          },
          {
            chapterOrder: 1,
            prompt: "১ – ২০ পর্যন্ত লিখ।",
            answer: "১ থেকে ২০ পর্যন্ত",
            writingGrid: { columns: 10, cells: blanks(20) },
          },
          {
            chapterOrder: 1,
            prompt: "১ – ১০ পর্যন্ত লিখ।",
            answer: "১, ২, ৩, ৪, ৫, ৬, ৭, ৮, ৯, ১০",
            writingGrid: { columns: 5, cells: blanks(10) },
          },
          {
            chapterOrder: 2,
            prompt: "(1 – 20) পর্যন্ত লিখ।",
            answer: "1 to 20",
            writingGrid: { columns: 7, cells: blanks(20) },
          },
          {
            chapterOrder: 2,
            prompt: "(1 – 10) পর্যন্ত লিখ।",
            answer: "1, 2, 3, 4, 5, 6, 7, 8, 9, 10",
            writingGrid: { columns: 5, cells: blanks(10) },
          },
          {
            chapterOrder: 2,
            prompt: "(1 – 30) পর্যন্ত লিখ।",
            answer: "1 to 30",
            writingGrid: { columns: 8, cells: blanks(30) },
          },
        ],
      },
      {
        groupKind: "fill_gap_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (1 – 20)।",
            answer: "2, 4, 6, 8, 10, 12, 14, 16, 18, 20",
            writingGrid: {
              columns: 10,
              cells: [
                "1", "", "3", "", "5", "", "7", "", "9", "",
                "11", "", "13", "", "15", "", "17", "", "19", "",
              ],
            },
          },
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (১১ – ৩০)।",
            answer: "১২, ১৪, ১৬, ১৮, ২০, ২২, ২৪, ২৬, ২৮, ৩০",
            writingGrid: {
              columns: 10,
              cells: [
                "১১", "", "১৩", "", "১৫", "", "১৭", "", "১৯", "",
                "২১", "", "২৩", "", "২৫", "", "২৭", "", "২৯", "",
              ],
            },
          },
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (১ – ১০)।",
            answer: "২, ৪, ৬, ৮, ১০",
            writingGrid: {
              columns: 10,
              cells: ["১", "", "৩", "", "৫", "", "৭", "", "৯", ""],
            },
          },
        ],
      },
      {
        groupKind: "rearrange_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "এলোমেলো সংখ্যাগুলো সাজিয়ে লিখ (11 – 20) পর্যন্ত।",
            answer: "11, 12, 13, 14, 15, 16, 17, 18, 19, 20",
            writingGrid: {
              columns: 10,
              headerText: "14, 16, 12, 17, 15, 19, 20, 11, 13, 18",
              cells: blanks(10),
            },
          },
          {
            chapterOrder: 3,
            prompt: "এলোমেলো সংখ্যাগুলো সাজিয়ে লিখ (১ – ১০) পর্যন্ত।",
            answer: "১, ২, ৩, ৪, ৫, ৬, ৭, ৮, ৯, ১০",
            writingGrid: {
              columns: 10,
              headerText: "৫, ২, ৮, ১, ১০, ৪, ৭, ৩, ৯, ৬",
              cells: blanks(10),
            },
          },
          {
            chapterOrder: 3,
            prompt: "এলোমেলো সংখ্যাগুলো সাজিয়ে লিখ (১১ – ২০) পর্যন্ত।",
            answer: "১১, ১২, ১৩, ১৪, ১৫, ১৬, ১৭, ১৮, ১৯, ২০",
            writingGrid: {
              columns: 10,
              headerText: "১৫, ১২, ১৮, ১১, ২০, ১৪, ১৭, ১৩, ১৯, ১৬",
              cells: blanks(10),
            },
          },
        ],
      },
      {
        groupKind: "line_matching",
        items: [
          { chapterOrder: 4, prompt: "২২", answer: "২২" },
          { chapterOrder: 4, prompt: "২৭", answer: "২৭" },
          { chapterOrder: 4, prompt: "২৪", answer: "২৪" },
          { chapterOrder: 4, prompt: "২৬", answer: "২৬" },
          { chapterOrder: 4, prompt: "২৯", answer: "২৯" },
          { chapterOrder: 4, prompt: "12", answer: "12" },
          { chapterOrder: 4, prompt: "15", answer: "15" },
          { chapterOrder: 4, prompt: "18", answer: "18" },
          { chapterOrder: 4, prompt: "14", answer: "14" },
          { chapterOrder: 4, prompt: "20", answer: "20" },
        ],
      },
      {
        groupKind: "oral_reading",
        items: [
          {
            chapterOrder: 5,
            prompt: "এলোমেলোভাবে মুখে বলো: ২, ৭, ২৪, ১২, ২৭, ১৭, ২৫, ১৫, ২২, ৩০, ২৯, ১৮, ২৬, ১৬, ১৯",
          },
          {
            chapterOrder: 5,
            prompt: "মুখে বলো: 19, 7, 11, 15, 9, 6, 8, 13, 20, 12, 16",
          },
          {
            chapterOrder: 5,
            prompt: "সংখ্যাগুলো চিনে বলো: ৩, ৯, ১৪, ২১, ২৮, ৫, ১০, ২৩, ১৭, ৩০",
          },
        ],
      },
      {
        groupKind: "oral_qa",
        items: [
          { chapterOrder: 5, prompt: "১ মিনিট = কত সেকেন্ড?", answer: "৬০ সেকেন্ড" },
          { chapterOrder: 5, prompt: "৭ দিন = কত সপ্তাহ?", answer: "১ সপ্তাহ" },
          { chapterOrder: 5, prompt: "১ মাস = কত দিন?", answer: "৩০ দিন" },
          { chapterOrder: 5, prompt: "১ ঘণ্টা = কত মিনিট?", answer: "৬০ মিনিট" },
          { chapterOrder: 5, prompt: "১২ মাসে = কত বছর?", answer: "১ বছর" },
          { chapterOrder: 5, prompt: "১ হালি = কতটি?", answer: "৪টি" },
          { chapterOrder: 5, prompt: "১ ডজন = কতটি?", answer: "১২টি" },
          { chapterOrder: 5, prompt: "১ জোড়া = কতটি?", answer: "২টি" },
        ],
      },
      {
        groupKind: "draw_shapes",
        items: [
          { chapterOrder: 4, prompt: "বৃত্ত আঁকো এবং নাম লিখ।", answer: "বৃত্ত (Circle)", imageUrls: [SVG_SHAPES.circle] },
          { chapterOrder: 4, prompt: "ত্রিভুজ আঁকো এবং নাম লিখ।", answer: "ত্রিভুজ (Triangle)", imageUrls: [SVG_SHAPES.triangle] },
          { chapterOrder: 4, prompt: "বর্গ আঁকো এবং নাম লিখ।", answer: "বর্গ (Square)", imageUrls: [SVG_SHAPES.square] },
          { chapterOrder: 4, prompt: "আয়ত আঁকো এবং নাম লিখ।", answer: "আয়ত (Rectangle)", imageUrls: [SVG_SHAPES.rectangle] },
        ],
      },
      {
        groupKind: "numbers_to_words",
        items: [
          { chapterOrder: 1, prompt: "১", answer: "এক" },
          { chapterOrder: 1, prompt: "২", answer: "দুই" },
          { chapterOrder: 1, prompt: "৩", answer: "তিন" },
          { chapterOrder: 1, prompt: "৪", answer: "চার" },
          { chapterOrder: 1, prompt: "৫", answer: "পাঁচ" },
          { chapterOrder: 2, prompt: "1", answer: "One" },
          { chapterOrder: 2, prompt: "2", answer: "Two" },
          { chapterOrder: 2, prompt: "3", answer: "Three" },
          { chapterOrder: 2, prompt: "4", answer: "Four" },
          { chapterOrder: 2, prompt: "5", answer: "Five" },
        ],
      },
      {
        groupKind: "numbers_in_figures",
        items: [
          { chapterOrder: 1, prompt: "এক", answer: "১" },
          { chapterOrder: 1, prompt: "তিন", answer: "৩" },
          { chapterOrder: 1, prompt: "পাঁচ", answer: "৫" },
          { chapterOrder: 1, prompt: "সাত", answer: "৭" },
          { chapterOrder: 1, prompt: "দশ", answer: "১০" },
          { chapterOrder: 2, prompt: "One", answer: "1" },
          { chapterOrder: 2, prompt: "Two", answer: "2" },
          { chapterOrder: 2, prompt: "Four", answer: "4" },
          { chapterOrder: 2, prompt: "Six", answer: "6" },
          { chapterOrder: 2, prompt: "Ten", answer: "10" },
        ],
      },
      {
        groupKind: "addition",
        items: [
          { chapterOrder: 1, prompt: "১ + ১ =", answer: "২" },
          { chapterOrder: 1, prompt: "২ + ১ =", answer: "৩" },
          { chapterOrder: 1, prompt: "২ + ২ =", answer: "৪" },
          { chapterOrder: 1, prompt: "৩ + ২ =", answer: "৫" },
          { chapterOrder: 1, prompt: "৪ + ১ =", answer: "৫" },
          { chapterOrder: 2, prompt: "1 + 2 =", answer: "3" },
          { chapterOrder: 2, prompt: "2 + 3 =", answer: "5" },
          { chapterOrder: 2, prompt: "3 + 1 =", answer: "4" },
        ],
      },
      {
        groupKind: "subtraction",
        items: [
          { chapterOrder: 1, prompt: "২ - ১ =", answer: "১" },
          { chapterOrder: 1, prompt: "৩ - ১ =", answer: "২" },
          { chapterOrder: 1, prompt: "৪ - ২ =", answer: "২" },
          { chapterOrder: 1, prompt: "৫ - ২ =", answer: "৩" },
          { chapterOrder: 2, prompt: "3 - 1 =", answer: "2" },
          { chapterOrder: 2, prompt: "5 - 2 =", answer: "3" },
          { chapterOrder: 2, prompt: "4 - 1 =", answer: "3" },
        ],
      },
      {
        groupKind: "fill_blank_box",
        items: [
          { chapterOrder: 3, prompt: "১ + □ = ৩", answer: "২" },
          { chapterOrder: 3, prompt: "২ + □ = ৪", answer: "২" },
          { chapterOrder: 3, prompt: "□ + ১ = ৫", answer: "৪" },
          { chapterOrder: 3, prompt: "৪ - □ = ২", answer: "২" },
          { chapterOrder: 3, prompt: "৫ - □ = ৩", answer: "২" },
        ],
      },
      {
        groupKind: "add_subtract",
        items: [
          { chapterOrder: 1, prompt: "২ + ৩", answer: "৫", verticalMath: { numbers: ["২", "৩"], operator: "+" } },
          { chapterOrder: 1, prompt: "৪ + ১", answer: "৫", verticalMath: { numbers: ["৪", "১"], operator: "+" } },
          { chapterOrder: 1, prompt: "৩ + ৩", answer: "৬", verticalMath: { numbers: ["৩", "৩"], operator: "+" } },
          { chapterOrder: 1, prompt: "৫ - ২", answer: "৩", verticalMath: { numbers: ["৫", "২"], operator: "-" } },
          { chapterOrder: 1, prompt: "৪ - ১", answer: "৩", verticalMath: { numbers: ["৪", "১"], operator: "-" } },
        ],
      },
    ],
  },
  nursery: {
    bangla: [
      {
        groupKind: "writing_grid",
        items: [
          {
            chapterOrder: 1,
            prompt: "স্বরবর্ণগুলো লিখ (অ – ঔ) পর্যন্ত।",
            answer: "অ, আ, ই, ঈ, উ, ঊ, ঋ, এ, ঐ, ও, ঔ",
            writingGrid: { columns: 6, cells: blanks(11) },
          },
          {
            chapterOrder: 1,
            prompt: "ব্যঞ্জনবর্ণগুলো লিখ (ক – ঁ) পর্যন্ত।",
            answer: "ক থেকে ঁ পর্যন্ত ৩৯টি ব্যঞ্জনবর্ণ",
            writingGrid: { columns: 8, cells: blanks(39) },
          },
          {
            chapterOrder: 2,
            prompt: "কার-চিহ্নগুলো লিখ (া থেকে ৌ পর্যন্ত ১০টি)।",
            answer: "া, ি, ী, ু, ূ, ৃ, ে, ৈ, ো, ৌ",
            writingGrid: { columns: 5, cells: blanks(10) },
          },
          {
            chapterOrder: 2,
            prompt: "দুই অক্ষরের ৫টি শব্দ লিখ।",
            answer: "আম, বই, কল, ঘর, ফল",
            writingGrid: { columns: 5, cells: blanks(5) },
          },
        ],
      },
      {
        groupKind: "fill_gap_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (ক – ঁ)।",
            answer: "খ, ঘ, চ, জ, ঞ, ঠ, ঢ, ত, দ, ন, ফ, ভ, য, ল, ষ, হ, ঢ়, ৎ, ঃ",
            writingGrid: {
              columns: 8,
              cells: [
                "ক", "", "গ", "", "ঙ", "", "ছ", "",
                "ঝ", "", "ট", "", "ড", "", "ণ", "",
                "থ", "", "ধ", "", "প", "", "ব", "",
                "ম", "", "র", "", "শ", "", "স", "",
                "ড়", "", "য়", "", "ং", "", "ঁ",
              ],
            },
          },
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (অ – ঔ)।",
            answer: "আ, ঈ, ঊ, এ, ও",
            writingGrid: {
              columns: 6,
              cells: ["অ", "", "ই", "", "উ", "", "ঋ", "", "ঐ", "", "ঔ"],
            },
          },
          {
            chapterOrder: 2,
            prompt: "খালিঘরে বর্ণ বসিয়ে শব্দ গঠন কর।",
            answer: "আম, কলম, ঘর, ফল, বই",
            writingGrid: {
              columns: 6,
              cells: ["আ", "", "ক", "", "ঘ", "", "ফ", "", "ব", "", "জ", ""],
            },
          },
        ],
      },
      {
        groupKind: "rearrange_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "এলোমেলো স্বরবর্ণগুলো সাজিয়ে লিখ (অ – ঔ)।",
            answer: "অ, আ, ই, ঈ, উ, ঊ, ঋ, এ, ঐ, ও, ঔ",
            writingGrid: {
              columns: 6,
              headerText: "ই, অ, ঔ, উ, আ, ঋ, ঈ, এ, ও, ঊ, ঐ",
              cells: blanks(11),
            },
          },
          {
            chapterOrder: 3,
            prompt: "এলোমেলো ব্যঞ্জনবর্ণগুলো সাজিয়ে লিখ (প – ল)।",
            answer: "প, ফ, ব, ভ, ম, য, র, ল",
            writingGrid: {
              columns: 8,
              headerText: "ব, প, ম, ল, ফ, র, ভ, য",
              cells: blanks(8),
            },
          },
          {
            chapterOrder: 3,
            prompt: "এলোমেলো ব্যঞ্জনবর্ণগুলো সাজিয়ে লিখ (শ – ঁ)।",
            answer: "শ, ষ, স, হ, ড়, ঢ়, য়, ৎ, ং, ঃ, ঁ",
            writingGrid: {
              columns: 6,
              headerText: "হ, শ, ং, ষ, ড়, ঁ, স, ৎ, ঢ়, ঃ, য়",
              cells: blanks(11),
            },
          },
        ],
      },
      {
        groupKind: "line_matching",
        items: [
          { chapterOrder: 4, prompt: "অ", answer: "অজগর" },
          { chapterOrder: 4, prompt: "আ", answer: "আম" },
          { chapterOrder: 4, prompt: "ই", answer: "ইলিশ" },
          { chapterOrder: 4, prompt: "ক", answer: "কলম" },
          { chapterOrder: 4, prompt: "খ", answer: "খরগোশ" },
          { chapterOrder: 4, prompt: "ব", answer: "বই" },
          { chapterOrder: 4, prompt: "ফ", answer: "ফুল" },
          { chapterOrder: 4, prompt: "ম", answer: "মাছ" },
        ],
      },
      {
        groupKind: "oral_reading",
        items: [
          { chapterOrder: 2, prompt: "নিচের শব্দগুলো পড়ে শোনাও: আম, জাম, বই, কল, ঘর, ফুল, মাছ, পাখি, চাঁদ, সূর্য" },
          { chapterOrder: 1, prompt: "নিচের বর্ণগুলো মুখে বলো: ঙ, ঞ, ণ, ৎ, ং, ঃ, ঁ, ড়, ঢ়, য়, ক্ষ" },
        ],
      },
      {
        groupKind: "oral_naming",
        items: [
          { chapterOrder: 5, prompt: "বাংলা ছয় ঋতুর নাম বলো।", answer: "গ্রীষ্ম, বর্ষা, শরৎ, হেমন্ত, শীত, বসন্ত" },
          { chapterOrder: 5, prompt: "বাংলায় বারো মাসের নাম বলো।", answer: "বৈশাখ, জ্যৈষ্ঠ, আষাঢ়, শ্রাবণ, ভাদ্র, আশ্বিন, কার্তিক, অগ্রহায়ণ, পৌষ, মাঘ, ফাল্গুন, চৈত্র" },
          { chapterOrder: 5, prompt: "পাঁচটি গৃহপালিত পশুর নাম বলো।", answer: "গরু, ছাগল, বিড়াল, কুকুর, ভেড়া" },
          { chapterOrder: 5, prompt: "পাঁচটি শাকসবজির নাম বলো।", answer: "আলু, পটল, বেগুন, টমেটো, গাজর" },
        ],
      },
      {
        groupKind: "rhyme_oral",
        items: [
          { chapterOrder: 5, prompt: "আম পাতা জোড়া জোড়া" },
          { chapterOrder: 5, prompt: "হাট্টিমাটিম টিম" },
          { chapterOrder: 5, prompt: "ভোর হলো দোর খোলো" },
          { chapterOrder: 5, prompt: "কাঠবিড়ালী" },
          { chapterOrder: 5, prompt: "আয়রে আয় টিয়ে" },
        ],
      },
      {
        groupKind: "oral_qa",
        items: [
          { chapterOrder: 2, prompt: "অ – দিয়ে একটি শব্দ লিখ/বলো।", answer: "অজগর / অলি" },
          { chapterOrder: 2, prompt: "আ – দিয়ে একটি শব্দ লিখ/বলো।", answer: "আম / আতা" },
          { chapterOrder: 2, prompt: "ক – দিয়ে একটি শব্দ লিখ/বলো।", answer: "কলম / কলা" },
          { chapterOrder: 2, prompt: "ব – দিয়ে একটি শব্দ লিখ/বলো।", answer: "বই / বল" },
          { chapterOrder: 5, prompt: "বাংলাদেশের রাজধানীর নাম কী?", answer: "ঢাকা" },
          { chapterOrder: 5, prompt: "আমাদের জাতীয় পশুর নাম কী?", answer: "রয়েল বেঙ্গল টাইগার" },
          { chapterOrder: 5, prompt: "সপ্তাহে কত দিন?", answer: "৭ দিন" },
          { chapterOrder: 5, prompt: "এক বছরে কত মাস?", answer: "১২ মাস" },
        ],
      },
    ],
    english: [
      {
        groupKind: "writing_grid",
        items: [
          {
            chapterOrder: 1,
            prompt: "Write Capital letters (A – Z).",
            answer: "A to Z",
            writingGrid: { columns: 9, cells: blanks(26) },
          },
          {
            chapterOrder: 1,
            prompt: "Write Small letters (a – z).",
            answer: "a to z",
            writingGrid: { columns: 9, cells: blanks(26) },
          },
          {
            chapterOrder: 1,
            prompt: "Write the 5 Vowels (a, e, i, o, u).",
            answer: "a, e, i, o, u",
            writingGrid: { columns: 5, cells: blanks(5) },
          },
        ],
      },
      {
        groupKind: "fill_gap_grid",
        items: [
          {
            chapterOrder: 2,
            prompt: "Fill in the missing Capital letters (A – Z).",
            answer: "B, D, F, H, J, L, N, P, R, T, V, X, Z",
            writingGrid: {
              columns: 9,
              cells: [
                "A", "", "C", "", "E", "", "G", "", "I",
                "", "K", "", "M", "", "O", "", "Q", "",
                "S", "", "U", "", "W", "", "Y", "",
              ],
            },
          },
          {
            chapterOrder: 2,
            prompt: "Fill in the missing small letters (a – z).",
            answer: "a, c, e, g, i, k, m, o, q, s, u, w, y",
            writingGrid: {
              columns: 9,
              cells: [
                "", "b", "", "d", "", "f", "", "h", "",
                "j", "", "l", "", "n", "", "p", "", "r",
                "", "t", "", "v", "", "x", "", "z",
              ],
            },
          },
        ],
      },
      {
        groupKind: "rearrange_grid",
        items: [
          {
            chapterOrder: 2,
            prompt: "Rearrange the letters (K – T).",
            answer: "K, L, M, N, O, P, Q, R, S, T",
            writingGrid: {
              columns: 10,
              headerText: "M, K, P, L, S, N, T, O, R, Q",
              cells: blanks(10),
            },
          },
          {
            chapterOrder: 2,
            prompt: "Rearrange the letters (q – z).",
            answer: "q, r, s, t, u, v, w, x, y, z",
            writingGrid: {
              columns: 10,
              headerText: "t, q, w, r, y, s, z, u, x, v",
              cells: blanks(10),
            },
          },
        ],
      },
      {
        groupKind: "line_matching",
        items: [
          { chapterOrder: 3, prompt: "A", answer: "Apple" },
          { chapterOrder: 3, prompt: "B", answer: "Ball" },
          { chapterOrder: 3, prompt: "C", answer: "Cat" },
          { chapterOrder: 3, prompt: "D", answer: "Dog" },
          { chapterOrder: 3, prompt: "E", answer: "Egg" },
          { chapterOrder: 3, prompt: "F", answer: "Fish" },
          { chapterOrder: 3, prompt: "M", answer: "Mango" },
          { chapterOrder: 3, prompt: "S", answer: "Sun" },
        ],
      },
      {
        groupKind: "oral_reading",
        items: [
          { chapterOrder: 3, prompt: "Read the words aloud: Apple, Ball, Cat, Dog, Egg, Fish, Goat, Hen, Ink, Jug" },
          { chapterOrder: 3, prompt: "Read the words aloud: Kite, Lion, Moon, Nest, Owl, Pen, Queen, Rose, Sun, Tree" },
        ],
      },
      {
        groupKind: "oral_naming",
        items: [
          { chapterOrder: 4, prompt: "Say the name of 12 Months of the year.", answer: "January to December" },
          { chapterOrder: 4, prompt: "Say the name of 5 Colours.", answer: "Red, Blue, Green, Yellow, White" },
          { chapterOrder: 4, prompt: "Say the name of 5 Vegetables.", answer: "Potato, Tomato, Carrot, Brinjal, Pea" },
          { chapterOrder: 4, prompt: "Say the name of 5 Body Parts.", answer: "Head, Eye, Ear, Nose, Hand" },
        ],
      },
      {
        groupKind: "rhyme_oral",
        items: [
          { chapterOrder: 4, prompt: "Twinkle Twinkle Little Star" },
          { chapterOrder: 4, prompt: "Jack and Jill" },
          { chapterOrder: 4, prompt: "Hickory Dickory Dock" },
          { chapterOrder: 4, prompt: "One Two Buckle My Shoe" },
          { chapterOrder: 4, prompt: "Early to Bed" },
        ],
      },
      {
        groupKind: "oral_qa",
        items: [
          { chapterOrder: 3, prompt: "Write a word with A:", answer: "Apple" },
          { chapterOrder: 3, prompt: "Write a word with B:", answer: "Ball" },
          { chapterOrder: 3, prompt: "Write a word with C:", answer: "Cat" },
          { chapterOrder: 3, prompt: "Write a word with M:", answer: "Mango" },
          { chapterOrder: 5, prompt: "What is your name?" },
          { chapterOrder: 5, prompt: "What class do you read in?", answer: "I read in Nursery." },
          { chapterOrder: 5, prompt: "What is the capital of Bangladesh?", answer: "Dhaka" },
          { chapterOrder: 5, prompt: "How many days are there in a week?", answer: "7 days" },
        ],
      },
    ],
    math: [
      {
        groupKind: "writing_grid",
        items: [
          {
            chapterOrder: 1,
            prompt: "১ – ৫০ পর্যন্ত লিখ।",
            answer: "১ থেকে ৫০ পর্যন্ত",
            writingGrid: { columns: 10, cells: blanks(50) },
          },
          {
            chapterOrder: 1,
            prompt: "২১ – ৫০ পর্যন্ত লিখ।",
            answer: "২১ থেকে ৫০ পর্যন্ত",
            writingGrid: { columns: 10, cells: blanks(30) },
          },
          {
            chapterOrder: 2,
            prompt: "Write numbers (1 – 50).",
            answer: "1 to 50",
            writingGrid: { columns: 10, cells: blanks(50) },
          },
          {
            chapterOrder: 2,
            prompt: "Write numbers (21 – 50).",
            answer: "21 to 50",
            writingGrid: { columns: 10, cells: blanks(30) },
          },
        ],
      },
      {
        groupKind: "fill_gap_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "খালিঘর পূরণ কর (২১ – ৪০)।",
            answer: "২২, ২৪, ২৬, ২৮, ৩০, ৩২, ৩৪, ৩৬, ৩৮, ৪০",
            writingGrid: {
              columns: 10,
              cells: [
                "২১", "", "২৩", "", "২৫", "", "২৭", "", "২৯", "",
                "৩১", "", "৩৩", "", "৩৫", "", "৩৭", "", "৩৯", "",
              ],
            },
          },
          {
            chapterOrder: 3,
            prompt: "Fill in the gaps (21 – 40).",
            answer: "22, 24, 26, 28, 30, 32, 34, 36, 38, 40",
            writingGrid: {
              columns: 10,
              cells: [
                "21", "", "23", "", "25", "", "27", "", "29", "",
                "31", "", "33", "", "35", "", "37", "", "39", "",
              ],
            },
          },
        ],
      },
      {
        groupKind: "rearrange_grid",
        items: [
          {
            chapterOrder: 3,
            prompt: "এলোমেলো সংখ্যাগুলো সাজিয়ে লিখ (২১ – ৩০)।",
            answer: "২১, ২২, ২৩, ২৪, ২৫, ২৬, ২৭, ২৮, ২৯, ৩০",
            writingGrid: {
              columns: 10,
              headerText: "২৪, ২১, ২৭, ২২, ৩০, ২৫, ২৮, ২৩, ২৯, ২৬",
              cells: blanks(10),
            },
          },
          {
            chapterOrder: 3,
            prompt: "Rearrange the numbers (21 – 30).",
            answer: "21, 22, 23, 24, 25, 26, 27, 28, 29, 30",
            writingGrid: {
              columns: 10,
              headerText: "25, 22, 28, 21, 30, 24, 27, 23, 29, 26",
              cells: blanks(10),
            },
          },
        ],
      },
      {
        groupKind: "line_matching",
        items: [
          { chapterOrder: 5, prompt: "১১", answer: "এগারো" },
          { chapterOrder: 5, prompt: "১৫", answer: "পনেরো" },
          { chapterOrder: 5, prompt: "১৮", answer: "আঠারো" },
          { chapterOrder: 5, prompt: "২০", answer: "বিশ" },
          { chapterOrder: 5, prompt: "২৫", answer: "পঁচিশ" },
          { chapterOrder: 5, prompt: "10", answer: "Ten" },
          { chapterOrder: 5, prompt: "12", answer: "Twelve" },
          { chapterOrder: 5, prompt: "15", answer: "Fifteen" },
        ],
      },
      {
        groupKind: "numbers_to_words",
        items: [
          { chapterOrder: 1, prompt: "১১", answer: "এগারো" },
          { chapterOrder: 1, prompt: "১২", answer: "বারো" },
          { chapterOrder: 1, prompt: "১৫", answer: "পনেরো" },
          { chapterOrder: 1, prompt: "১৮", answer: "আঠারো" },
          { chapterOrder: 1, prompt: "২০", answer: "বিশ" },
          { chapterOrder: 2, prompt: "6", answer: "Six" },
          { chapterOrder: 2, prompt: "7", answer: "Seven" },
          { chapterOrder: 2, prompt: "8", answer: "Eight" },
          { chapterOrder: 2, prompt: "9", answer: "Nine" },
          { chapterOrder: 2, prompt: "10", answer: "Ten" },
          { chapterOrder: 2, prompt: "15", answer: "Fifteen" },
          { chapterOrder: 2, prompt: "20", answer: "Twenty" },
        ],
      },
      {
        groupKind: "numbers_in_figures",
        items: [
          { chapterOrder: 1, prompt: "এগারো", answer: "১১" },
          { chapterOrder: 1, prompt: "তেরো", answer: "১৩" },
          { chapterOrder: 1, prompt: "পনেরো", answer: "১৫" },
          { chapterOrder: 1, prompt: "উনিশ", answer: "১৯" },
          { chapterOrder: 1, prompt: "বিশ", answer: "২০" },
          { chapterOrder: 2, prompt: "Seven", answer: "7" },
          { chapterOrder: 2, prompt: "Eleven", answer: "11" },
          { chapterOrder: 2, prompt: "Fourteen", answer: "14" },
          { chapterOrder: 2, prompt: "Eighteen", answer: "18" },
          { chapterOrder: 2, prompt: "Twenty", answer: "20" },
        ],
      },
      {
        groupKind: "addition",
        items: [
          { chapterOrder: 4, prompt: "৩ + ৪ =", answer: "৭" },
          { chapterOrder: 4, prompt: "৫ + ২ =", answer: "৭" },
          { chapterOrder: 4, prompt: "৪ + ৫ =", answer: "৯" },
          { chapterOrder: 4, prompt: "৬ + ৩ =", answer: "৯" },
          { chapterOrder: 4, prompt: "৭ + ৩ =", answer: "১০" },
          { chapterOrder: 4, prompt: "5 + 4 =", answer: "9" },
          { chapterOrder: 4, prompt: "6 + 2 =", answer: "8" },
          { chapterOrder: 4, prompt: "4 + 4 =", answer: "8" },
        ],
      },
      {
        groupKind: "subtraction",
        items: [
          { chapterOrder: 4, prompt: "৬ - ২ =", answer: "৪" },
          { chapterOrder: 4, prompt: "৮ - ৩ =", answer: "৫" },
          { chapterOrder: 4, prompt: "৯ - ৪ =", answer: "৫" },
          { chapterOrder: 4, prompt: "১০ - ৩ =", answer: "৭" },
          { chapterOrder: 4, prompt: "7 - 2 =", answer: "5" },
          { chapterOrder: 4, prompt: "9 - 5 =", answer: "4" },
          { chapterOrder: 4, prompt: "10 - 4 =", answer: "6" },
        ],
      },
      {
        groupKind: "fill_blank_box",
        items: [
          { chapterOrder: 4, prompt: "৩ + □ = ৭", answer: "৪" },
          { chapterOrder: 4, prompt: "৫ + □ = ৯", answer: "৪" },
          { chapterOrder: 4, prompt: "□ + ৪ = ১০", answer: "৬" },
          { chapterOrder: 4, prompt: "৮ - □ = ৩", answer: "৫" },
          { chapterOrder: 4, prompt: "৯ - □ = ৪", answer: "৫" },
          { chapterOrder: 4, prompt: "১০ - □ = ৬", answer: "৪" },
        ],
      },
      {
        groupKind: "add_subtract",
        items: [
          { chapterOrder: 4, prompt: "১২ + ৫", answer: "১৭", verticalMath: { numbers: ["১২", "৫"], operator: "+" } },
          { chapterOrder: 4, prompt: "১৪ + ৩", answer: "১৭", verticalMath: { numbers: ["১৪", "৩"], operator: "+" } },
          { chapterOrder: 4, prompt: "১৫ + ৪", answer: "১৯", verticalMath: { numbers: ["১৫", "৪"], operator: "+" } },
          { chapterOrder: 4, prompt: "১৮ - ৫", answer: "১৩", verticalMath: { numbers: ["১৮", "৫"], operator: "-" } },
          { chapterOrder: 4, prompt: "১৬ - ৪", answer: "১২", verticalMath: { numbers: ["১৬", "৪"], operator: "-" } },
          { chapterOrder: 4, prompt: "১৯ - ৭", answer: "১২", verticalMath: { numbers: ["১৯", "৭"], operator: "-" } },
        ],
      },
      {
        groupKind: "draw_shapes",
        items: [
          { chapterOrder: 5, prompt: "বর্গ আঁকো এবং নাম লিখ।", answer: "বর্গ (Square)", imageUrls: [SVG_SHAPES.square] },
          { chapterOrder: 5, prompt: "আয়ত আঁকো এবং নাম লিখ।", answer: "আয়ত (Rectangle)", imageUrls: [SVG_SHAPES.rectangle] },
          { chapterOrder: 5, prompt: "ত্রিভুজ আঁকো এবং নাম লিখ।", answer: "ত্রিভুজ (Triangle)", imageUrls: [SVG_SHAPES.triangle] },
          { chapterOrder: 5, prompt: "বৃত্ত আঁকো এবং নাম লিখ।", answer: "বৃত্ত (Circle)", imageUrls: [SVG_SHAPES.circle] },
        ],
      },
      {
        groupKind: "oral_reading",
        items: [
          { chapterOrder: 5, prompt: "এলোমেলো সংখ্যাগুলো মুখে বলো: ২২, ৩৫, ৪১, ২৯, ৫০, ৩৮, ৪৪, ১৯, ৩৩, ৪৭" },
          { chapterOrder: 5, prompt: "Say the numbers aloud: 23, 31, 45, 28, 50, 39, 42, 18, 34, 49" },
        ],
      },
      {
        groupKind: "oral_qa",
        items: [
          { chapterOrder: 5, prompt: "১ মিনিট = কত সেকেন্ড?", answer: "৬০ সেকেন্ড" },
          { chapterOrder: 5, prompt: "১ ঘণ্টা = কত মিনিট?", answer: "৬০ মিনিট" },
          { chapterOrder: 5, prompt: "১ দিন = কত ঘণ্টা?", answer: "২৪ ঘণ্টা" },
          { chapterOrder: 5, prompt: "১ সপ্তাহ = কত দিন?", answer: "৭ দিন" },
          { chapterOrder: 5, prompt: "১ মাস = কত দিন?", answer: "৩০ দিন" },
          { chapterOrder: 5, prompt: "১ বছর = কত মাস?", answer: "১২ মাস" },
          { chapterOrder: 5, prompt: "১ ডজন = কতটি?", answer: "১২টি" },
          { chapterOrder: 5, prompt: "১ হালি = কতটি?", answer: "৪টি" },
        ],
      },
    ],
  },
};

function detectClassKey(level: number): ClassKey | null {
  if (level === -1) return "play";
  if (level === 0) return "nursery";
  return null;
}

function detectSubjectKey(name: string, nameBn: string | null): SubjectKey | null {
  const n = name.toLowerCase();
  const bn = nameBn ?? "";
  if (n.includes("bangla") || n.includes("bengali") || bn.includes("বাংলা")) return "bangla";
  if (n.includes("english") || bn.includes("ইংরেজি")) return "english";
  if (n.includes("math") || bn.includes("গণিত")) return "math";
  return null;
}

const DB_SHAPE_TO_GROUP: Record<string, GroupShape> = {
  PAIR: "pair",
  TOPIC: "topic",
  MCQ: "mcq",
  MATCHING: "matching",
  TABLE: "table",
};

async function main() {
  const classSubjects = await prisma.classSubject.findMany({
    where: { class: { level: { lte: 0 } } },
    include: {
      class: { select: { id: true, name: true, level: true } },
      subject: { select: { id: true, name: true, nameBn: true } },
    },
    orderBy: [{ class: { level: "asc" } }, { subject: { name: "asc" } }],
  });

  const allSectionTypes = await prisma.primarySectionType.findMany({
    where: { isActive: true },
  });
  const typeByKey = new Map(allSectionTypes.map((st) => [st.key, st]));

  let chaptersCreated = 0;
  let sectionsCreated = 0;
  let totalItemsAdded = 0;

  for (const cs of classSubjects) {
    const classKey = detectClassKey(cs.class.level);
    const subjectKey = detectSubjectKey(cs.subject.name, cs.subject.nameBn);
    if (!classKey || !subjectKey) continue;

    const chapterSpecs = CHAPTERS[classKey][subjectKey];
    const chapterIdByOrder = new Map<number, string>();

    for (const spec of chapterSpecs) {
      const existing = await prisma.chapter.findUnique({
        where: {
          classSubjectId_order: {
            classSubjectId: cs.id,
            order: spec.order,
          },
        },
        select: { id: true },
      });
      if (existing) {
        chapterIdByOrder.set(spec.order, existing.id);
      } else {
        const created = await prisma.chapter.create({
          data: {
            classSubjectId: cs.id,
            order: spec.order,
            title: spec.title,
            titleBn: spec.titleBn,
          },
          select: { id: true },
        });
        chapterIdByOrder.set(spec.order, created.id);
        chaptersCreated += 1;
      }
    }

    const language: QuestionLanguageValue = subjectKey === "english" ? "EN" : "BN";
    const sectionSeeds = SECTIONS[classKey][subjectKey];

    for (const seed of sectionSeeds) {
      const st = typeByKey.get(seed.groupKind);
      if (!st) {
        console.warn(`Missing section type ${seed.groupKind}, skipping.`);
        continue;
      }

      const existingQ = await prisma.question.findFirst({
        where: {
          institutionId: null,
          classSubjectId: cs.id,
          type: "GROUP",
          groupKind: st.key,
          deletedAt: null,
          unlisted: false,
        },
        select: { id: true },
      });
      if (existingQ) continue;

      const items: GroupItem[] = seed.items.map(({ chapterOrder, ...rest }) => {
        const chapterId = chapterIdByOrder.get(chapterOrder);
        return {
          ...rest,
          ...(chapterId ? { chapterId } : {}),
        };
      });

      const payload = parseQuestionPayload({
        groupKind: st.key,
        items,
        perItemMarks: st.perItemMarks,
        choose: null,
        shape: DB_SHAPE_TO_GROUP[st.shape] ?? "topic",
        label: st.label,
        labelBn: st.labelBn,
        defaultInstruction: st.instruction,
        defaultInstructionBn: st.instructionBn,
      });
      if (!payload || !("groupKind" in payload)) continue;

      const marks = clampItemMarks(sectionMarks(payload));
      const fingerprint = buildFingerprint("GROUP", payload);
      const searchText = buildSearchText("GROUP", payload);

      await prisma.question.create({
        data: {
          institutionId: null,
          classId: cs.classId,
          subjectId: cs.subjectId,
          classSubjectId: cs.id,
          type: "GROUP",
          status: "PUBLISHED",
          language,
          marks,
          groupKind: st.key,
          source: "EDUnEXAM",
          unlisted: false,
          payload: payload as unknown as Prisma.InputJsonValue,
          fingerprint,
          searchText,
        },
      });
      sectionsCreated += 1;
      totalItemsAdded += items.length;
    }

    console.log(
      `Processed ${cs.class.name} · ${cs.subject.name}: ${chapterSpecs.length} chapters, ${sectionSeeds.length} section kinds`,
    );
  }

  console.log(
    `Done! Created ${chaptersCreated} chapters and ${sectionsCreated} global published sections (${totalItemsAdded} items).`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
