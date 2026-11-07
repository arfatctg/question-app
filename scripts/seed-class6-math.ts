import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { validateQuestionDraft } from "../src/lib/questions";
import { buildFingerprint } from "../src/lib/question-fingerprint";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = new PrismaClient();

const CLASS = "Class 6";
const SUBJECT = "Mathematics";
const SOURCE = "Demo set · Class 6 Mathematics";

type Difficulty = "EASY" | "MEDIUM" | "HARD";

type Mcq = {
  lesson: string;
  difficulty: Difficulty;
  stem: string;
  options: [string, string, string, string];
  answer: string;
  explanation: string;
};

type Cq = {
  lesson: string;
  difficulty: Difficulty;
  stem: string;
  parts: { text: string; marks: number; answer: string }[];
};

const mcqs: Mcq[] = [
  // Place Value
  { lesson: "Place Value", difficulty: "EASY", stem: "৫৮৪২ সংখ্যাটিতে ৮ অঙ্কটির স্থানীয় মান কত?", options: ["৮", "৮০", "৮০০", "৮০০০"], answer: "৮০০", explanation: "৮ শতক স্থানে আছে, তাই স্থানীয় মান ৮ × ১০০ = ৮০০।" },
  { lesson: "Place Value", difficulty: "EASY", stem: "৭০৫৩ সংখ্যাটিতে অঙ্কগুলোর মুখ্য মানের যোগফল কত?", options: ["১৫", "১৬", "১৪", "১৭"], answer: "১৫", explanation: "৭ + ০ + ৫ + ৩ = ১৫।" },
  { lesson: "Place Value", difficulty: "MEDIUM", stem: "৩০৯৬ সংখ্যাটিতে ৩-এর স্থানীয় মান ও মুখ্য মানের পার্থক্য কত?", options: ["২৯৯৭", "৩০০৩", "২৯৯৩", "৩০৯৬"], answer: "২৯৯৭", explanation: "স্থানীয় মান ৩০০০, মুখ্য মান ৩; পার্থক্য ৩০০০ − ৩ = ২৯৯৭।" },
  { lesson: "Place Value", difficulty: "MEDIUM", stem: "নিচের কোন সংখ্যায় ৪ অঙ্কটির স্থানীয় মান ৪০০?", options: ["২৪৫৬", "৪২৫৬", "২৫৪৬", "২৫৬৪"], answer: "২৪৫৬", explanation: "২৪৫৬-এ ৪ শতক স্থানে আছে, তাই মান ৪০০।" },
  { lesson: "Place Value", difficulty: "EASY", stem: "ছয় অঙ্কের বৃহত্তম স্বাভাবিক সংখ্যা কোনটি?", options: ["৯৯৯৯৯৯", "১০০০০০", "৯৯৯৯৯", "৯৯৯৯৯৯৯"], answer: "৯৯৯৯৯৯", explanation: "৬ অঙ্কের সর্বোচ্চ সংখ্যায় প্রতিটি স্থানে ৯ বসে, অর্থাৎ ৯৯৯৯৯৯।" },
  { lesson: "Place Value", difficulty: "EASY", stem: "৫০০০ + ৩০০ + ২০ + ৭ যোগ করলে কত হয়?", options: ["৫৩২৭", "৫৩০৭", "৫৩২০", "৫৩২৭০"], answer: "৫৩২৭", explanation: "অংশগুলো যোগ করলে ৫৩২৭।" },

  // Number Line
  { lesson: "Number Line", difficulty: "EASY", stem: "সংখ্যারেখায় ০ থেকে ১০ পর্যন্ত সমান দূরত্বে ৬টি বিন্দু (০ ও ১০ সহ) বসানো হলো। পাশাপাশি দুই বিন্দুর দূরত্ব কত একক?", options: ["১", "২", "২.৫", "৫"], answer: "২", explanation: "৫টি সমান ভাগে ১০ একক, প্রতিটি ভাগ ১০ ÷ ৫ = ২ একক।" },
  { lesson: "Number Line", difficulty: "EASY", stem: "সংখ্যারেখায় ৩ বিন্দু থেকে ডানে ৪ ধাপ গেলে কোন সংখ্যায় পৌঁছানো যায়?", options: ["৭", "৮", "১", "৪"], answer: "৭", explanation: "ডানে গেলে যোগ হয়: ৩ + ৪ = ৭।" },
  { lesson: "Number Line", difficulty: "EASY", stem: "সংখ্যারেখায় ২ ও ৯ বিন্দুর মধ্যে দূরত্ব কত একক?", options: ["৭", "৬", "৯", "১১"], answer: "৭", explanation: "৯ − ২ = ৭ একক।" },
  { lesson: "Number Line", difficulty: "MEDIUM", stem: "সংখ্যারেখায় ৬ বিন্দুর বামে ৪ একক দূরে কোন সংখ্যা আছে?", options: ["২", "৩", "১০", "১"], answer: "২", explanation: "বামে গেলে বিয়োগ হয়: ৬ − ৪ = ২।" },
  { lesson: "Number Line", difficulty: "MEDIUM", stem: "২.৫ সংখ্যাটি সংখ্যারেখায় কোন দুই পূর্ণসংখ্যার মাঝখানে অবস্থিত?", options: ["২ ও ৩", "১ ও ২", "৩ ও ৪", "০ ও ২"], answer: "২ ও ৩", explanation: "২ < ২.৫ < ৩, তাই এটি ২ ও ৩-এর মাঝে।" },

  // Rounding Numbers
  { lesson: "Rounding Numbers", difficulty: "EASY", stem: "৪৭৬-কে নিকটতম দশকে আসন্ন মান করলে কত হয়?", options: ["৪৮০", "৪৭০", "৫০০", "৪৭৬"], answer: "৪৮০", explanation: "একক স্থানে ৬ ≥ ৫, তাই দশক স্থান ১ বাড়ে: ৪৮০।" },
  { lesson: "Rounding Numbers", difficulty: "EASY", stem: "৩৮৫-কে নিকটতম শতকে আসন্ন মান কত?", options: ["৪০০", "৩০০", "৩৯০", "৩৮৫"], answer: "৪০০", explanation: "দশক স্থানে ৮ ≥ ৫, তাই শতক স্থান ১ বাড়ে: ৪০০।" },
  { lesson: "Rounding Numbers", difficulty: "MEDIUM", stem: "৭২৪৫-কে নিকটতম হাজারে আসন্ন মান কত?", options: ["৭০০০", "৮০০০", "৭২০০", "৭৩০০"], answer: "৭০০০", explanation: "শতক স্থানে ২ < ৫, তাই হাজার স্থান অপরিবর্তিত: ৭০০০।" },
  { lesson: "Rounding Numbers", difficulty: "MEDIUM", stem: "২৯৫০-কে নিকটতম হাজারে আসন্ন মান কত?", options: ["৩০০০", "২০০০", "২৯০০", "২৯৫০"], answer: "৩০০০", explanation: "শতক স্থানে ৯ ≥ ৫, তাই হাজার স্থান ১ বাড়ে: ৩০০০।" },
  { lesson: "Rounding Numbers", difficulty: "HARD", stem: "৬৪৯-এর নিকটতম দশক ও নিকটতম শতকের আসন্ন মানের পার্থক্য কত?", options: ["৫০", "৪০", "৬০", "১০"], answer: "৫০", explanation: "দশকে ৬৫০, শতকে ৬০০; পার্থক্য ৬৫০ − ৬০০ = ৫০।" },

  // Equivalent Fractions
  { lesson: "Equivalent Fractions", difficulty: "EASY", stem: "৩/৪ ভগ্নাংশের সমতুল্য ভগ্নাংশ কোনটি?", options: ["৬/৮", "৫/৮", "৭/৮", "৯/১০"], answer: "৬/৮", explanation: "লব ও হর উভয়কে ২ দিয়ে গুণ করলে ৩/৪ = ৬/৮।" },
  { lesson: "Equivalent Fractions", difficulty: "EASY", stem: "২/৫ = ?/১৫ — শূন্যস্থানে কত বসবে?", options: ["৬", "৫", "৪", "১০"], answer: "৬", explanation: "৫ × ৩ = ১৫, তাই লবও ২ × ৩ = ৬।" },
  { lesson: "Equivalent Fractions", difficulty: "MEDIUM", stem: "১২/১৮-কে লঘিষ্ঠ আকারে প্রকাশ করলে কত হয়?", options: ["২/৩", "৩/৪", "৪/৬", "৬/৯"], answer: "২/৩", explanation: "লব ও হরের গসাগু ৬; ১২ ÷ ৬ = ২, ১৮ ÷ ৬ = ৩।" },
  { lesson: "Equivalent Fractions", difficulty: "MEDIUM", stem: "৪/৬-এর সমতুল্য ভগ্নাংশ কোনটি?", options: ["৮/১২", "৫/৮", "৯/১২", "৬/১০"], answer: "৮/১২", explanation: "লব ও হর উভয়কে ২ দিয়ে গুণ করলে ৮/১২।" },
  { lesson: "Equivalent Fractions", difficulty: "EASY", stem: "৫/৭-এর লব ও হর উভয়কে ৩ দিয়ে গুণ করলে ভগ্নাংশটি হয় —", options: ["১৫/২১", "১৫/৭", "৫/২১", "৮/১০"], answer: "১৫/২১", explanation: "৫ × ৩ = ১৫ এবং ৭ × ৩ = ২১।" },
  { lesson: "Equivalent Fractions", difficulty: "HARD", stem: "নিচের কোন জোড়া সমতুল্য ভগ্নাংশ?", options: ["৩/৪ ও ৯/১২", "২/৩ ও ৪/৯", "১/২ ও ২/৩", "৪/৫ ও ৮/১৫"], answer: "৩/৪ ও ৯/১২", explanation: "৩ × ৪ = ১২ এবং ৯ × ৪ = ৩৬; ক্রস গুণে ৩ × ১২ = ৩৬ = ৪ × ৯।" },

  // Addition and Subtraction
  { lesson: "Addition and Subtraction", difficulty: "EASY", stem: "২/৭ + ৩/৭ = কত?", options: ["৫/৭", "৫/১৪", "৬/৭", "১/৭"], answer: "৫/৭", explanation: "হর সমান, তাই লব যোগ হয়: (২ + ৩)/৭ = ৫/৭।" },
  { lesson: "Addition and Subtraction", difficulty: "EASY", stem: "৭/৯ − ৪/৯ = কত?", options: ["১/৩", "১/৯", "২/৯", "৪/৯"], answer: "১/৩", explanation: "(৭ − ৪)/৯ = ৩/৯ = ১/৩।" },
  { lesson: "Addition and Subtraction", difficulty: "MEDIUM", stem: "১/২ + ১/৩ = কত?", options: ["৫/৬", "২/৫", "১/৬", "২/৬"], answer: "৫/৬", explanation: "সমহর ৬-এ প্রকাশ: ৩/৬ + ২/৬ = ৫/৬।" },
  { lesson: "Addition and Subtraction", difficulty: "MEDIUM", stem: "৩/৪ − ১/২ = কত?", options: ["১/৪", "১/২", "২/৪", "১/৮"], answer: "১/৪", explanation: "১/২ = ২/৪; ৩/৪ − ২/৪ = ১/৪।" },
  { lesson: "Addition and Subtraction", difficulty: "HARD", stem: "২ ১/৩ + ১ ২/৩ = কত?", options: ["৪", "৩ ১/৩", "৩ ২/৩", "৪ ১/৩"], answer: "৪", explanation: "৭/৩ + ৫/৩ = ১২/৩ = ৪।" },
  { lesson: "Addition and Subtraction", difficulty: "MEDIUM", stem: "৫/৬ − ২/৩ = কত?", options: ["১/৬", "১/২", "১/৩", "১/১২"], answer: "১/৬", explanation: "২/৩ = ৪/৬; ৫/৬ − ৪/৬ = ১/৬।" },

  // Multiplication and Division
  { lesson: "Multiplication and Division", difficulty: "EASY", stem: "২/৩ × ৩/৪ = কত?", options: ["১/২", "২/৩", "৩/৪", "১/৪"], answer: "১/২", explanation: "(২ × ৩)/(৩ × ৪) = ৬/১২ = ১/২।" },
  { lesson: "Multiplication and Division", difficulty: "MEDIUM", stem: "৫/৬ ÷ ২/৩ = কত?", options: ["১ ১/৪", "৫/৯", "১ ১/৩", "২/৫"], answer: "১ ১/৪", explanation: "৫/৬ × ৩/২ = ১৫/১২ = ৫/৪ = ১ ১/৪।" },
  { lesson: "Multiplication and Division", difficulty: "EASY", stem: "৪ ÷ ১/২ = কত?", options: ["৮", "২", "৪", "১/৮"], answer: "৮", explanation: "৪ × ২/১ = ৮।" },
  { lesson: "Multiplication and Division", difficulty: "EASY", stem: "৩/৫ × ১০ = কত?", options: ["৬", "৩", "১০", "১৫"], answer: "৬", explanation: "(৩ × ১০)/৫ = ৩০/৫ = ৬।" },
  { lesson: "Multiplication and Division", difficulty: "MEDIUM", stem: "২/৭ ÷ ৪ = কত?", options: ["১/১৪", "৮/৭", "৯/৭", "১/২৮"], answer: "১/১৪", explanation: "২/৭ × ১/৪ = ২/২৮ = ১/১৪।" },
  { lesson: "Multiplication and Division", difficulty: "HARD", stem: "১ ১/২ × ২ ২/৩ = কত?", options: ["৪", "৩", "৫", "৬"], answer: "৪", explanation: "৩/২ × ৮/৩ = ২৪/৬ = ৪।" },

  // Lines and Angles
  { lesson: "Lines and Angles", difficulty: "EASY", stem: "সমকোণের পরিমাপ কত?", options: ["৯০°", "১৮০°", "৪৫°", "৩৬০°"], answer: "৯০°", explanation: "সমকোণের পরিমাপ সর্বদা ৯০°।" },
  { lesson: "Lines and Angles", difficulty: "EASY", stem: "৪৫° পরিমাপের কোণটি কোন ধরনের?", options: ["সূক্ষ্মকোণ", "স্থূলকোণ", "সমকোণ", "সরলকোণ"], answer: "সূক্ষ্মকোণ", explanation: "৯০°-এর কম পরিমাপের কোণ সূক্ষ্মকোণ।" },
  { lesson: "Lines and Angles", difficulty: "EASY", stem: "১২০° পরিমাপের কোণটি কোন ধরনের?", options: ["স্থূলকোণ", "সূক্ষ্মকোণ", "সমকোণ", "প্রবৃদ্ধ কোণ"], answer: "স্থূলকোণ", explanation: "৯০°-এর বেশি কিন্তু ১৮০°-এর কম, তাই স্থূলকোণ।" },
  { lesson: "Lines and Angles", difficulty: "MEDIUM", stem: "দুইটি সরলরেখা পরস্পরকে ছেদ করলে বিপ্রতীপ কোণদ্বয়ের সম্পর্ক কী?", options: ["সমান", "পরস্পর পূরক", "পরস্পর সম্পূরক", "যোগফল ৩৬০°"], answer: "সমান", explanation: "ছেদবিন্দুতে বিপ্রতীপ কোণদ্বয় সর্বদা সমান।" },
  { lesson: "Lines and Angles", difficulty: "EASY", stem: "একটি সরলকোণের পরিমাপ কত?", options: ["১৮০°", "৯০°", "৩৬০°", "২৭০°"], answer: "১৮০°", explanation: "সরলরেখার উপর অবস্থিত কোণ সরলকোণ, যার পরিমাপ ১৮০°।" },
  { lesson: "Lines and Angles", difficulty: "MEDIUM", stem: "দুইটি সন্নিহিত কোণের সমষ্টি ৯০° হলে কোণ দুটি পরস্পরের কী?", options: ["পূরক কোণ", "সম্পূরক কোণ", "বিপ্রতীপ কোণ", "সরল কোণ"], answer: "পূরক কোণ", explanation: "যে দুইটি কোণের সমষ্টি ৯০°, তারা পূরক কোণ।" },

  // Triangles
  { lesson: "Triangles", difficulty: "EASY", stem: "ত্রিভুজের তিনটি কোণের সমষ্টি কত?", options: ["১৮০°", "৯০°", "৩৬০°", "২৭০°"], answer: "১৮০°", explanation: "যেকোনো ত্রিভুজের তিন কোণের সমষ্টি ১৮০°।" },
  { lesson: "Triangles", difficulty: "EASY", stem: "সমবাহু ত্রিভুজের প্রতিটি কোণের পরিমাপ কত?", options: ["৬০°", "৯০°", "৪৫°", "৭২°"], answer: "৬০°", explanation: "তিন কোণ সমান; ১৮০° ÷ ৩ = ৬০°।" },
  { lesson: "Triangles", difficulty: "MEDIUM", stem: "ত্রিভুজের যেকোনো দুই বাহুর দৈর্ঘ্যের সমষ্টি তৃতীয় বাহুর চেয়ে —", options: ["বড়", "ছোট", "সমান", "কোনো সম্পর্ক নেই"], answer: "বড়", explanation: "ত্রিভুজ অসমতার শর্ত অনুযায়ী দুই বাহুর সমষ্টি তৃতীয় বাহুর চেয়ে বড়।" },
  { lesson: "Triangles", difficulty: "MEDIUM", stem: "সমদ্বিবাহু ত্রিভুজের সমান বাহু দুটির বিপরীত কোণদ্বয় —", options: ["সমান", "অসম", "সমকোণ", "স্থূলকোণ"], answer: "সমান", explanation: "সমান বাহুর বিপরীত কোণসমূহও সমান।" },
  { lesson: "Triangles", difficulty: "MEDIUM", stem: "একটি ত্রিভুজের দুটি কোণ ৫০° ও ৬০° হলে তৃতীয় কোণটি কত?", options: ["৭০°", "৬০°", "৮০°", "৯০°"], answer: "৭০°", explanation: "১৮০° − (৫০° + ৬০°) = ৭০°।" },

  // Circles
  { lesson: "Circles", difficulty: "EASY", stem: "বৃত্তের কেন্দ্র থেকে পরিধির যেকোনো বিন্দুর দূরত্বকে কী বলে?", options: ["ব্যাসার্ধ", "ব্যাস", "জ্যা", "চাপ"], answer: "ব্যাসার্ধ", explanation: "কেন্দ্র থেকে পরিধির দূরত্বই ব্যাসার্ধ।" },
  { lesson: "Circles", difficulty: "EASY", stem: "ব্যাস ও ব্যাসার্ধের সম্পর্ক কোনটি?", options: ["ব্যাস = ২ × ব্যাসার্ধ", "ব্যাস = ব্যাসার্ধ ÷ ২", "ব্যাস = ব্যাসার্ধ", "ব্যাস = ৪ × ব্যাসার্ধ"], answer: "ব্যাস = ২ × ব্যাসার্ধ", explanation: "ব্যাস কেন্দ্র দিয়ে যায় এবং দুইটি ব্যাসার্ধের সমান।" },
  { lesson: "Circles", difficulty: "EASY", stem: "বৃত্তের ব্যাসার্ধ ৭ সেমি হলে ব্যাস কত?", options: ["১৪ সেমি", "৭ সেমি", "২১ সেমি", "৩.৫ সেমি"], answer: "১৪ সেমি", explanation: "ব্যাস = ২ × ৭ = ১৪ সেমি।" },
  { lesson: "Circles", difficulty: "MEDIUM", stem: "বৃত্তের বৃহত্তম জ্যা কোনটি?", options: ["ব্যাস", "ব্যাসার্ধ", "চাপ", "পরিধি"], answer: "ব্যাস", explanation: "কেন্দ্র দিয়ে যাওয়া জ্যা সবচেয়ে বড়, সেটিই ব্যাস।" },
  { lesson: "Circles", difficulty: "MEDIUM", stem: "π = ৩.১৪ নিয়ে ব্যাসার্ধ ৫ সেমি বৃত্তের পরিধি কত?", options: ["৩১.৪ সেমি", "১৫.৭ সেমি", "৭৮.৫ সেমি", "১০ সেমি"], answer: "৩১.৪ সেমি", explanation: "পরিধি = ২πr = ২ × ৩.১৪ × ৫ = ৩১.৪ সেমি।" },
];

const cqs: Cq[] = [
  // Place Value
  { lesson: "Place Value", difficulty: "MEDIUM", stem: "সানরাইজ হাই স্কুলের গ্রন্থাগারে ৪২,৫৭৫টি বই রয়েছে।", parts: [
    { text: "সংখ্যাটিতে ৫ অঙ্কটির স্থানীয় মান কত?", marks: 1, answer: "৫০০" },
    { text: "৪ ও ২ অঙ্কের স্থানীয় মানের পার্থক্য নির্ণয় করো।", marks: 2, answer: "৪০০০০ − ২০০০ = ৩৮০০০" },
    { text: "সংখ্যাটিকে বিস্তৃত আকারে প্রকাশ করো।", marks: 3, answer: "৪০০০০ + ২০০০ + ৫০০ + ৭০ + ৫" },
    { text: "সংখ্যাটিতে ৭-এর স্থানীয় মান ৫-এর স্থানীয় মানের কত ভগ্নাংশ?", marks: 4, answer: "৭০/৫০০ = ৭/৫০" },
  ]},
  { lesson: "Place Value", difficulty: "MEDIUM", stem: "ছয় অঙ্কের একটি সংখ্যা ৭০৮৪৫।", parts: [
    { text: "সংখ্যাটিতে কোন অঙ্কটির স্থানীয় মান শূন্য?", marks: 1, answer: "০ অঙ্কটির, কারণ এটি সহস্র স্থানে আছে।" },
    { text: "৮ ও ৪ অঙ্কের স্থানীয় মান লেখো।", marks: 2, answer: "৮০০ এবং ৪০" },
    { text: "সংখ্যাটিকে অঙ্কগুলোর স্থানীয় মানের যোগফল হিসেবে প্রকাশ করো।", marks: 3, answer: "৭০০০০ + ০ + ৮০০ + ৪০ + ৫" },
    { text: "৭-এর স্থানীয় মান ৫-এর স্থানীয় মানের কত গুণ?", marks: 4, answer: "৭০০০০ ÷ ৫ = ১৪০০০ গুণ" },
  ]},
  { lesson: "Place Value", difficulty: "MEDIUM", stem: "একটি দোকানে একদিনে ৩০,৬৭২ টাকা বিক্রি হলো।", parts: [
    { text: "সংখ্যাটিতে ৬ অঙ্কটির স্থানীয় মান কত?", marks: 1, answer: "৬০০" },
    { text: "৩ ও ৭ অঙ্কের স্থানীয় মানের যোগফল নির্ণয় করো।", marks: 2, answer: "৩০০০০ + ৭০ = ৩০০৭০" },
    { text: "টাকার অঙ্কটিকে বিস্তৃত আকারে লেখো।", marks: 3, answer: "৩০০০০ + ০ + ৬০০ + ৭০ + ২" },
    { text: "৩-এর স্থানীয় মান ২-এর স্থানীয় মানের কত গুণ?", marks: 4, answer: "৩০০০০ ÷ ২ = ১৫০০০ গুণ" },
  ]},
  { lesson: "Place Value", difficulty: "HARD", stem: "৬, ০, ৪, ৯ অঙ্কগুলো প্রতিটি একবার ব্যবহার করে চার অঙ্কের সংখ্যা তৈরি করা হবে।", parts: [
    { text: "বৃহত্তম সংখ্যাটি লেখো।", marks: 1, answer: "৯৬৪০" },
    { text: "ক্ষুদ্রতম সংখ্যাটি লেখো।", marks: 2, answer: "৪০৬৯ (০ প্রথমে বসানো যায় না)" },
    { text: "সংখ্যা দুটির পার্থক্য নির্ণয় করো।", marks: 3, answer: "৯৬৪০ − ৪০৬৯ = ৫৫৭১" },
    { text: "বৃহত্তম সংখ্যাটিতে ৬-এর ও ৪-এর স্থানীয় মানের পার্থক্য কত?", marks: 4, answer: "৬০০ − ৪০ = ৫৬০" },
  ]},
  { lesson: "Place Value", difficulty: "EASY", stem: "একটি বাড়ির নম্বর ৫২০৮।", parts: [
    { text: "সংখ্যাটিতে ২ অঙ্কটির স্থানীয় মান কত?", marks: 1, answer: "২০০" },
    { text: "৫ ও ৮ অঙ্কের স্থানীয় মান লেখো।", marks: 2, answer: "৫০০০ ও ৮" },
    { text: "সংখ্যাটিকে বিস্তৃত আকারে প্রকাশ করো।", marks: 3, answer: "৫০০০ + ২০০ + ০ + ৮" },
    { text: "২-এর স্থানীয় মান ৮-এর স্থানীয় মানের কত গুণ?", marks: 4, answer: "২০০ ÷ ৮ = ২৫ গুণ" },
  ]},
  { lesson: "Place Value", difficulty: "MEDIUM", stem: "একটি মোবাইল ফোনের দাম ১৮,৩৫০ টাকা।", parts: [
    { text: "দামটিতে ৩ অঙ্কটির স্থানীয় মান কত?", marks: 1, answer: "৩০০" },
    { text: "১ ও ৫-এর স্থানীয় মানের পার্থক্য নির্ণয় করো।", marks: 2, answer: "১০০০০ − ৫০ = ৯৯৫০" },
    { text: "দামটিকে বিস্তৃত আকারে প্রকাশ করো।", marks: 3, answer: "১০০০০ + ৮০০০ + ৩০০ + ৫০ + ০" },
    { text: "সংখ্যাটিতে ৮-এর স্থানীয় মান ৫-এর স্থানীয় মানের কত গুণ?", marks: 4, answer: "৮০০০ ÷ ৫০ = ১৬০ গুণ" },
  ]},

  // Number Line
  { lesson: "Number Line", difficulty: "MEDIUM", stem: "সংখ্যারেখায় ০ থেকে ১০ পর্যন্ত সমান দূরত্বে ৬টি বিন্দু (০ ও ১০ সহ) বসানো হলো।", parts: [
    { text: "পাশাপাশি দুই বিন্দুর দূরত্ব কত একক?", marks: 1, answer: "২ একক" },
    { text: "বিন্দুগুলোতে কোন কোন সংখ্যা বসবে?", marks: 2, answer: "০, ২, ৪, ৬, ৮, ১০" },
    { text: "৭ সংখ্যাটি কোন দুই বিন্দুর মধ্যে পড়ে?", marks: 3, answer: "৬ ও ৮-এর মধ্যে" },
    { text: "১০ থেকে বামে ৩ ধাপ গেলে কোন সংখ্যায় পৌঁছানো যাবে?", marks: 4, answer: "১০ − ৩ × ২ = ৪" },
  ]},
  { lesson: "Number Line", difficulty: "MEDIUM", stem: "সংখ্যারেখায় ২ ও ৮ বিন্দু চিহ্নিত করা আছে।", parts: [
    { text: "দুই বিন্দুর দূরত্ব কত একক?", marks: 1, answer: "৬ একক" },
    { text: "দুই বিন্দুর মধ্যবিন্দুতে কোন সংখ্যা আছে?", marks: 2, answer: "৫" },
    { text: "৮ থেকে বামে ৫ ধাপ গেলে কোন সংখ্যায় পৌঁছানো যায়?", marks: 3, answer: "৩" },
    { text: "২ ও ৮-এর মধ্যবর্তী অংশকে সমান তিন ভাগে ভাগ করলে ভাগবিন্দু দুটির মান কত?", marks: 4, answer: "৪ ও ৬" },
  ]},
  { lesson: "Number Line", difficulty: "MEDIUM", stem: "একটি বাস সকালে যাত্রা শুরু করে প্রতি ঘণ্টায় ৪০ কিমি পথ চলে।", parts: [
    { text: "৩ ঘণ্টায় বাসটি কত কিমি পথ চলে?", marks: 1, answer: "১২০ কিমি" },
    { text: "২০০ কিমি যেতে কত ঘণ্টা লাগবে?", marks: 2, answer: "৫ ঘণ্টা" },
    { text: "সংখ্যারেখায় ১২০ ও ২০০-এর মধ্যে দূরত্ব কত?", marks: 3, answer: "৮০ একক" },
    { text: "২ ঘণ্টা পর ও ৫ ঘণ্টা পর বাসের অবস্থানের পার্থক্য কত কিমি?", marks: 4, answer: "(৫ − ২) × ৪০ = ১২০ কিমি" },
  ]},
  { lesson: "Number Line", difficulty: "MEDIUM", stem: "একটি সংখ্যারেখার ০ ও ১-এর মধ্যবর্তী অংশকে সমান চার ভাগে ভাগ করা হলো।", parts: [
    { text: "প্রতিটি ভাগের মান কত?", marks: 1, answer: "১/৪" },
    { text: "তৃতীয় ভাগবিন্দুতে কোন ভগ্নাংশ বসবে?", marks: 2, answer: "৩/৪" },
    { text: "১/২ ভগ্নাংশটি কোন ভাগবিন্দুতে অবস্থিত?", marks: 3, answer: "দ্বিতীয় ভাগবিন্দুতে" },
    { text: "১/৪ ও ৩/৪-এর মধ্যে দূরত্ব কত?", marks: 4, answer: "৩/৪ − ১/৪ = ১/২" },
  ]},
  { lesson: "Number Line", difficulty: "EASY", stem: "একটি লিফট ০ তলা থেকে যাত্রা শুরু করে প্রতি ৩ সেকেন্ডে এক তলা ওপরে ওঠে।", parts: [
    { text: "৬ সেকেন্ডে লিফট কত তলায় উঠবে?", marks: 1, answer: "২ তলা" },
    { text: "৫ তলায় পৌঁছাতে কত সেকেন্ড লাগবে?", marks: 2, answer: "১৫ সেকেন্ড" },
    { text: "৩ তলা ও ৭ তলার মধ্যে দূরত্ব কত তলা?", marks: 3, answer: "৪ তলা" },
    { text: "লিফটটি ৮ তলায় পৌঁছাতে কত সময় লাগবে এবং সংখ্যারেখায় এর অবস্থান ০ থেকে কত একক দূরে হবে?", marks: 4, answer: "২৪ সেকেন্ড; ৮ একক" },
  ]},

  // Rounding
  { lesson: "Rounding Numbers", difficulty: "MEDIUM", stem: "একটি শহরের জনসংখ্যা ৪৭,৮৬৩ জন।", parts: [
    { text: "জনসংখ্যাটিকে নিকটতম দশকে আসন্ন মান করলে কত হয়?", marks: 1, answer: "৪৭,৮৬০" },
    { text: "নিকটতম শতকে আসন্ন মান কত?", marks: 2, answer: "৪৭,৯০০" },
    { text: "নিকটতম হাজারে আসন্ন মান কত?", marks: 3, answer: "৪৮,০০০" },
    { text: "উপরের তিনটি আসন্ন মানের মধ্যে কোনটি মূল সংখ্যার সবচেয়ে কাছাকাছি?", marks: 4, answer: "৪৭,৮৬০; এটি মূল সংখ্যা থেকে মাত্র ৩ কম" },
  ]},
  { lesson: "Rounding Numbers", difficulty: "EASY", stem: "একটি বইয়ের মূল্য ২৮৫ টাকা।", parts: [
    { text: "মূল্যটিকে নিকটতম দশকে আসন্ন মান করলে কত হয়?", marks: 1, answer: "২৯০" },
    { text: "নিকটতম শতকে আসন্ন মান কত?", marks: 2, answer: "৩০০" },
    { text: "দুই আসন্ন মানের পার্থক্য কত?", marks: 3, answer: "৩০০ − ২৯০ = ১০" },
    { text: "২৫০ টাকা মূল্যের দুইটি বইয়ের মোট দামের নিকটতম শতক আসন্ন মান কত?", marks: 4, answer: "৫০০ টাকা" },
  ]},
  { lesson: "Rounding Numbers", difficulty: "MEDIUM", stem: "একটি গ্রন্থাগারে ১,৩৯৬টি বই আছে।", parts: [
    { text: "সংখ্যাটিকে নিকটতম দশকে আসন্ন মান করলে কত?", marks: 1, answer: "১,৪০০" },
    { text: "নিকটতম শতকে আসন্ন মান কত?", marks: 2, answer: "১,৪০০" },
    { text: "নিকটতম হাজারে আসন্ন মান কত?", marks: 3, answer: "১,০০০" },
    { text: "কোন দুইটি আসন্ন মান একই হলো এবং কেন?", marks: 4, answer: "দশক ও শতকের; দশক স্থানে ৯ থাকায় শতক স্থানে হাতে ১ যোগ হয়ে ১,৪০০ হয়" },
  ]},
  { lesson: "Rounding Numbers", difficulty: "HARD", stem: "দুইটি সংখ্যা ৪৫১ ও ৪৫৯।", parts: [
    { text: "৪৫১-এর নিকটতম দশক আসন্ন মান কত?", marks: 1, answer: "৪৫০" },
    { text: "৪৫৯-এর নিকটতম দশক আসন্ন মান কত?", marks: 2, answer: "৪৬০" },
    { text: "দুই সংখ্যার নিকটতম শতক আসন্ন মান কত?", marks: 3, answer: "দুইটিরই ৫০০" },
    { text: "কোন আসন্ন মানে দুই সংখ্যার পার্থক্য বোঝা যায় এবং কেন?", marks: 4, answer: "দশকের আসন্ন মানে (৪৫০ ও ৪৬০); শতকের আসন্ন মানে দুটিই ৫০০ হয়ে পার্থক্য হারিয়ে যায়" },
  ]},
  { lesson: "Rounding Numbers", difficulty: "MEDIUM", stem: "একটি দোকানে ৩৭৫টি কলম ও ২২৫টি পেন্সিল আছে।", parts: [
    { text: "৩৭৫-এর নিকটতম দশক আসন্ন মান কত?", marks: 1, answer: "৩৮০" },
    { text: "২২৫-এর নিকটতম দশক আসন্ন মান কত?", marks: 2, answer: "২৩০" },
    { text: "আসন্ন মান ব্যবহার করে মোট সংখ্যা কত?", marks: 3, answer: "৩৮০ + ২৩০ = ৬১০" },
    { text: "প্রকৃত মোটের সাথে আসন্ন মোটের পার্থক্য কত?", marks: 4, answer: "৬০০ − ৬১০ = −১০; আসন্ন মান প্রকৃত মোটের চেয়ে ১০ বেশি" },
  ]},

  // Equivalent Fractions
  { lesson: "Equivalent Fractions", difficulty: "MEDIUM", stem: "রহিম ১২টি আমের মধ্যে ৮টি খেয়েছে।", parts: [
    { text: "রহিম মোট আমের কত অংশ খেয়েছে?", marks: 1, answer: "৮/১২ বা ২/৩" },
    { text: "খাওয়া অংশকে লঘিষ্ঠ আকারে প্রকাশ করো।", marks: 2, answer: "২/৩" },
    { text: "বাকি থাকা আমের ভগ্নাংশ কত?", marks: 3, answer: "৪/১২ = ১/৩" },
    { text: "২/৩-এর সমতুল্য দুইটি ভগ্নাংশ লেখো।", marks: 4, answer: "৪/৬ ও ৮/১২" },
  ]},
  { lesson: "Equivalent Fractions", difficulty: "MEDIUM", stem: "একটি শ্রেণিতে ৪০ জন শিক্ষার্থীর মধ্যে ২৪ জন ছাত্রী।", parts: [
    { text: "ছাত্রীদের ভগ্নাংশ কত?", marks: 1, answer: "২৪/৪০" },
    { text: "ছাত্রীদের ভগ্নাংশকে লঘিষ্ঠ আকারে প্রকাশ করো।", marks: 2, answer: "৩/৫" },
    { text: "ছাত্রদের ভগ্নাংশ কত?", marks: 3, answer: "১৬/৪০ = ২/৫" },
    { text: "ছাত্রীদের ভগ্নাংশের সমতুল্য এমন একটি ভগ্নাংশ লেখো যার হর ২০।", marks: 4, answer: "১২/২০" },
  ]},
  { lesson: "Equivalent Fractions", difficulty: "MEDIUM", stem: "৩/৫ ও ৬/১০ দুইটি ভগ্নাংশ।", parts: [
    { text: "ভগ্নাংশ দুটি সমতুল্য কি না লেখো।", marks: 1, answer: "হ্যাঁ, সমতুল্য" },
    { text: "ক্রস গুণ করে যাচাই করো।", marks: 2, answer: "৩ × ১০ = ৩০ এবং ৫ × ৬ = ৩০, উভয় গুণফল সমান" },
    { text: "৩/৫-এর সমতুল্য ভগ্নাংশ লেখো যার হর ১৫।", marks: 3, answer: "৯/১৫" },
    { text: "৬/১০-কে লঘিষ্ঠ আকারে প্রকাশ করো।", marks: 4, answer: "৩/৫" },
  ]},
  { lesson: "Equivalent Fractions", difficulty: "EASY", stem: "একটি পিজ্জা ৮টি সমান টুকরায় ভাগ করা হলো। করিম ৩ টুকরা এবং রফিক ২ টুকরা নিল।", parts: [
    { text: "করিম পিজ্জার কত অংশ নিয়েছে?", marks: 1, answer: "৩/৮" },
    { text: "রফিক কত অংশ নিয়েছে?", marks: 2, answer: "২/৮ বা ১/৪" },
    { text: "দুইজনে একসাথে মোট কত অংশ নিয়েছে?", marks: 3, answer: "৫/৮" },
    { text: "করিম ও রফিকের অংশ সমতুল্য নয় কেন?", marks: 4, answer: "৩/৮ ও ২/৮-এর হর সমান কিন্তু লব ভিন্ন; সমান হর হলে লব সমান হলেই ভগ্নাংশ সমতুল্য হয়" },
  ]},
  { lesson: "Equivalent Fractions", difficulty: "HARD", stem: "১/২, ২/৩ এবং ৩/৪ তিনটি ভগ্নাংশ।", parts: [
    { text: "১/২-এর সমতুল্য ভগ্নাংশ লেখো যার হর ৮।", marks: 1, answer: "৪/৮" },
    { text: "২/৩-এর সমতুল্য ভগ্নাংশ লেখো যার হর ৯।", marks: 2, answer: "৬/৯" },
    { text: "৩/৪-এর সমতুল্য ভগ্নাংশ লেখো যার হর ১২।", marks: 3, answer: "৯/১২" },
    { text: "তিনটি ভগ্নাংশকে হর ১২-এ প্রকাশ করে ছোট থেকে বড় সাজাও।", marks: 4, answer: "৬/১২, ৮/১২, ৯/১২ অর্থাৎ ১/২ < ২/৩ < ৩/৪" },
  ]},
  { lesson: "Equivalent Fractions", difficulty: "MEDIUM", stem: "একটি বাগানের ৩/৭ অংশে ফুল এবং ২/৭ অংশে সবজি চাষ করা হয়েছে।", parts: [
    { text: "মোট কত অংশে চাষ করা হয়েছে?", marks: 1, answer: "৫/৭" },
    { text: "কোন অংশে চাষ হয়নি?", marks: 2, answer: "২/৭" },
    { text: "ফুলের অংশ সবজির অংশের চেয়ে কত বেশি?", marks: 3, answer: "১/৭" },
    { text: "৩/৭-এর সমতুল্য দুটি ভগ্নাংশ লেখো।", marks: 4, answer: "৬/১৪ ও ৯/২১" },
  ]},

  // Addition and Subtraction
  { lesson: "Addition and Subtraction", difficulty: "EASY", stem: "একটি ফিতার ১/৪ মিটার লাল এবং ৩/৪ মিটার নীল রঙের।", parts: [
    { text: "দুই রঙের ফিতার মোট দৈর্ঘ্য কত?", marks: 1, answer: "১ মিটার" },
    { text: "লাল ফিতা নীল ফিতার চেয়ে কত মিটার কম?", marks: 2, answer: "২/৪ = ১/২ মিটার" },
    { text: "মোট ফিতার অর্ধেক কত মিটার?", marks: 3, answer: "১/২ মিটার" },
    { text: "১/৪ + ৩/৪ = ১ হওয়ার কারণ ব্যাখ্যা করো।", marks: 4, answer: "লবগুলোর যোগফল ৪ এবং হর ৪; লব ও হর সমান হলে ভগ্নাংশের মান ১ হয়" },
  ]},
  { lesson: "Addition and Subtraction", difficulty: "MEDIUM", stem: "একটি পাত্রে ২/৫ লিটার দুধ আছে। আরও ১/৫ লিটার দুধ ঢালা হলো।", parts: [
    { text: "পাত্রে মোট কত লিটার দুধ হলো?", marks: 1, answer: "৩/৫ লিটার" },
    { text: "পাত্রের ধারণক্ষমতা ১ লিটার হলে আর কত লিটার দুধ ধরবে?", marks: 2, answer: "২/৫ লিটার" },
    { text: "আরও ২/৫ লিটার ঢাললে পাত্র ভরে যাবে কি? যুক্তি দাও।", marks: 3, answer: "হ্যাঁ; ৩/৫ + ২/৫ = ৫/৫ = ১ লিটার" },
    { text: "৩/৫ ও ২/৫-এর পার্থক্য কত?", marks: 4, answer: "১/৫" },
  ]},
  { lesson: "Addition and Subtraction", difficulty: "MEDIUM", stem: "একটি কাজের ১/২ অংশ রবিবার এবং ১/৩ অংশ সোমবার সম্পন্ন হলো।", parts: [
    { text: "দুই দিনে মোট কত অংশ কাজ সম্পন্ন হলো?", marks: 1, answer: "৫/৬" },
    { text: "কত অংশ কাজ বাকি আছে?", marks: 2, answer: "১/৬" },
    { text: "কোন দিনে বেশি কাজ হয়েছে এবং কত বেশি?", marks: 3, answer: "রবিবার; ১/২ − ১/৩ = ১/৬ অংশ বেশি" },
    { text: "১/২ ও ১/৩-কে সমহর ভগ্নাংশে প্রকাশ করো।", marks: 4, answer: "৩/৬ ও ২/৬" },
  ]},
  { lesson: "Addition and Subtraction", difficulty: "HARD", stem: "একটি দোকানে ২ ১/২ কেজি চাল ও ১ ৩/৪ কেজি ডাল আছে।", parts: [
    { text: "২ ১/২ ও ১ ৩/৪-কে অপ্রকৃত ভগ্নাংশে প্রকাশ করো।", marks: 1, answer: "৫/২ ও ৭/৪" },
    { text: "চাল ও ডালের মোট ওজন কত?", marks: 2, answer: "৪ ১/৪ কেজি" },
    { text: "চাল ডালের চেয়ে কত কেজি বেশি?", marks: 3, answer: "৩/৪ কেজি" },
    { text: "মোট ওজনের সমান দুইটি প্যাকেটে ভাগ করলে প্রতিটির ওজন কত?", marks: 4, answer: "৪ ১/৪ ÷ ২ = ২ ১/৮ কেজি" },
  ]},
  { lesson: "Addition and Subtraction", difficulty: "MEDIUM", stem: "একটি বইয়ের ৩/৭ অংশ গতকাল এবং ২/৭ অংশ আজ পড়া হলো।", parts: [
    { text: "দুই দিনে মোট কত অংশ পড়া হলো?", marks: 1, answer: "৫/৭" },
    { text: "কত অংশ পড়া বাকি?", marks: 2, answer: "২/৭" },
    { text: "গতকাল আজকের চেয়ে কত অংশ বেশি পড়া হয়েছে?", marks: 3, answer: "১/৭" },
    { text: "বইটির মোট ১৪০ পৃষ্ঠা হলে দুই দিনে কত পৃষ্ঠা পড়া হয়েছে?", marks: 4, answer: "১৪০ × ৫/৭ = ১০০ পৃষ্ঠা" },
  ]},
  { lesson: "Addition and Subtraction", difficulty: "EASY", stem: "একটি জলাধারের ১/৪ অংশ পানি দিয়ে পূর্ণ হয় ১ ঘণ্টায়।", parts: [
    { text: "৩ ঘণ্টায় কত অংশ পূর্ণ হবে?", marks: 1, answer: "৩/৪" },
    { text: "সম্পূর্ণ পূর্ণ হতে কত ঘণ্টা লাগবে?", marks: 2, answer: "৪ ঘণ্টা" },
    { text: "২ ঘণ্টা পর কত অংশ খালি থাকবে?", marks: 3, answer: "১/২" },
    { text: "১/৪ ও ৩/৪-এর যোগফল কত এবং তা কী বোঝায়?", marks: 4, answer: "১; জলাধার সম্পূর্ণ পূর্ণ হওয়া বোঝায়" },
  ]},

  // Multiplication and Division
  { lesson: "Multiplication and Division", difficulty: "MEDIUM", stem: "একটি বোতলে ১/২ লিটার পানি আছে। এর ২/৩ অংশ অন্য পাত্রে ঢালা হলো।", parts: [
    { text: "কত লিটার পানি ঢালা হলো?", marks: 1, answer: "১/২ × ২/৩ = ১/৩ লিটার" },
    { text: "বোতলে কত লিটার পানি রয়ে গেল?", marks: 2, answer: "১/২ − ১/৩ = ১/৬ লিটার" },
    { text: "ঢালা পানির পরিমাণ মোট পানির কত অংশ?", marks: 3, answer: "২/৩" },
    { text: "ঢালা পানি ও অবশিষ্ট পানির পরিমাণের পার্থক্য কত লিটার?", marks: 4, answer: "১/৩ − ১/৬ = ১/৬ লিটার" },
  ]},
  { lesson: "Multiplication and Division", difficulty: "MEDIUM", stem: "একটি প্যাকেটে ৩/৪ কেজি চিনি আছে। এর ২/৩ অংশ ব্যবহার করা হলো।", parts: [
    { text: "কত কেজি চিনি ব্যবহার করা হলো?", marks: 1, answer: "১/২ কেজি" },
    { text: "কত কেজি চিনি বাকি আছে?", marks: 2, answer: "১/৪ কেজি" },
    { text: "ব্যবহৃত ও অবশিষ্ট চিনির মোট ওজন কত?", marks: 3, answer: "৩/৪ কেজি" },
    { text: "৪টি এমন প্যাকেটের মোট চিনির ১/২ অংশ কত কেজি?", marks: 4, answer: "৪ × ৩/৪ = ৩ কেজি; তার ১/২ অংশ = ১ ১/২ কেজি" },
  ]},
  { lesson: "Multiplication and Division", difficulty: "MEDIUM", stem: "৬ মিটার দীর্ঘ একটি ফিতা থেকে প্রতিটি ১/৬ মিটার লম্বা টুকরা কাটা হবে।", parts: [
    { text: "একটি টুকরার দৈর্ঘ্য কত?", marks: 1, answer: "১/৬ মিটার" },
    { text: "মোট কতটি টুকরা পাওয়া যাবে?", marks: 2, answer: "৬ ÷ ১/৬ = ৩৬টি" },
    { text: "১২টি টুকরার মোট দৈর্ঘ্য কত?", marks: 3, answer: "২ মিটার" },
    { text: "৬ মিটার ফিতার ২/৩ অংশ দিয়ে কতটি টুকরা তৈরি হবে?", marks: 4, answer: "৪ মিটার ÷ ১/৬ = ২৪টি" },
  ]},
  { lesson: "Multiplication and Division", difficulty: "HARD", stem: "২ ১/২ কেজি চাল সমানভাবে ৫টি প্যাকেটে ভাগ করা হলো।", parts: [
    { text: "২ ১/২-কে অপ্রকৃত ভগ্নাংশে প্রকাশ করো।", marks: 1, answer: "৫/২" },
    { text: "প্রতিটি প্যাকেটে কত কেজি চাল থাকবে?", marks: 2, answer: "৫/২ ÷ ৫ = ১/২ কেজি" },
    { text: "৩টি প্যাকেটে মোট কত কেজি চাল থাকবে?", marks: 3, answer: "৩ × ১/২ = ১ ১/২ কেজি" },
    { text: "৪টি প্যাকেটের চাল মোট চালের কত অংশ?", marks: 4, answer: "৪/৫" },
  ]},
  { lesson: "Multiplication and Division", difficulty: "EASY", stem: "একটি ঝুড়িতে ১২টি কমলা আছে। এর ৩/৪ অংশ বিতরণ করা হলো।", parts: [
    { text: "কতটি কমলা বিতরণ করা হলো?", marks: 1, answer: "৯টি" },
    { text: "ঝুড়িতে কতটি কমলা রয়ে গেল?", marks: 2, answer: "৩টি" },
    { text: "বিতরণ করা কমলা মোট কমলার কত অংশ?", marks: 3, answer: "৩/৪" },
    { text: "বাকি কমলার ১/৩ অংশ কতটি?", marks: 4, answer: "১টি" },
  ]},
  { lesson: "Multiplication and Division", difficulty: "MEDIUM", stem: "একটি আয়তাকার বাগানের দৈর্ঘ্য ৪/৫ মিটার এবং প্রস্থ ৩/৪ মিটার।", parts: [
    { text: "দৈর্ঘ্য ও প্রস্থের লবগুলোর গুণফল কত?", marks: 1, answer: "৪ × ৩ = ১২" },
    { text: "হরগুলোর গুণফল কত?", marks: 2, answer: "৫ × ৪ = ২০" },
    { text: "বাগানের ক্ষেত্রফল কত বর্গমিটার?", marks: 3, answer: "১২/২০ বর্গমিটার" },
    { text: "ক্ষেত্রফলটিকে লঘিষ্ঠ আকারে প্রকাশ করো।", marks: 4, answer: "৩/৫ বর্গমিটার" },
  ]},

  // Lines and Angles
  { lesson: "Lines and Angles", difficulty: "MEDIUM", stem: "দুইটি পূরক কোণের একটি ৩৫°।", parts: [
    { text: "পূরক কোণ দুটির সমষ্টি কত?", marks: 1, answer: "৯০°" },
    { text: "অপর কোণটির পরিমাপ কত?", marks: 2, answer: "৫৫°" },
    { text: "৩৫° কোণটির সম্পূরক কোণ কত?", marks: 3, answer: "১৪৫°" },
    { text: "কোণটির পূরক ও সম্পূরক কোণের পার্থক্য নির্ণয় করো।", marks: 4, answer: "১৪৫° − ৫৫° = ৯০°" },
  ]},
  { lesson: "Lines and Angles", difficulty: "MEDIUM", stem: "দুইটি সরলরেখা পরস্পরকে ছেদ করেছে। ছেদবিন্দুতে একটি কোণের পরিমাপ ৬৫°।", parts: [
    { text: "এর বিপ্রতীপ কোণের পরিমাপ কত?", marks: 1, answer: "৬৫°" },
    { text: "এর সন্নিহিত কোণের পরিমাপ কত?", marks: 2, answer: "১৮০° − ৬৫° = ১১৫°" },
    { text: "চারটি কোণের সমষ্টি কত?", marks: 3, answer: "৩৬০°" },
    { text: "৬৫° ও ১১৫° কোণ দুটি পূরক নয় কেন?", marks: 4, answer: "পূরক কোণের সমষ্টি ৯০°; এদের সমষ্টি ১৮০°, তাই এরা সম্পূরক" },
  ]},
  { lesson: "Lines and Angles", difficulty: "EASY", stem: "তিনটি কোণের পরিমাপ ৪৫°, ৯০° ও ১২০°।", parts: [
    { text: "কোনটি সমকোণ?", marks: 1, answer: "৯০°" },
    { text: "কোনটি সূক্ষ্মকোণ?", marks: 2, answer: "৪৫°" },
    { text: "কোনটি স্থূলকোণ?", marks: 3, answer: "১২০°" },
    { text: "৪৫° কোণটির পূরক কোণ কত এবং তা কোন ধরনের কোণ?", marks: 4, answer: "৪৫°; সূক্ষ্মকোণ" },
  ]},
  { lesson: "Lines and Angles", difficulty: "MEDIUM", stem: "একটি ঘড়িতে সময় ৩টা।", parts: [
    { text: "৩টায় ঘণ্টা ও মিনিটের কাঁটার মধ্যবর্তী কোণ কত?", marks: 1, answer: "৯০°" },
    { text: "৬টায় কাঁটা দুটির মধ্যে কোণ কত?", marks: 2, answer: "১৮০°" },
    { text: "৯টায় কাঁটা দুটির মধ্যে কোণ কত?", marks: 3, answer: "৯০°" },
    { text: "৩টা ও ৬টার কোণ দুটির মধ্যে কোনটি সরলকোণ এবং কেন?", marks: 4, answer: "৬টার; কারণ ১৮০° পরিমাপের কোণই সরলকোণ" },
  ]},
  { lesson: "Lines and Angles", difficulty: "MEDIUM", stem: "একটি সরলরেখার উপর একটি রশ্মি দাঁড়িয়ে আছে। এক পাশের কোণ ১১০°।", parts: [
    { text: "সরলরেখার কোণ কত?", marks: 1, answer: "১৮০°" },
    { text: "অপর পাশের কোণ কত?", marks: 2, answer: "৭০°" },
    { text: "কোণ দুটির সমষ্টি কত?", marks: 3, answer: "১৮০°" },
    { text: "১১০° কোণটি কোন ধরনের এবং এর সম্পূরক কোণটি কোন ধরনের?", marks: 4, answer: "স্থূলকোণ; সম্পূরক ৭০° সূক্ষ্মকোণ" },
  ]},
  { lesson: "Lines and Angles", difficulty: "HARD", stem: "একটি ২৫° কোণ দেওয়া আছে।", parts: [
    { text: "এর পূরক কোণ কত?", marks: 1, answer: "৬৫°" },
    { text: "এর সম্পূরক কোণ কত?", marks: 2, answer: "১৫৫°" },
    { text: "পূরক ও সম্পূরক কোণের পার্থক্য কত?", marks: 3, answer: "১৫৫° − ৬৫° = ৯০°" },
    { text: "কোনো কোণের পূরক ও সম্পূরক কোণের পার্থক্য সর্বদা ৯০° হয় কেন?", marks: 4, answer: "(১৮০° − x) − (৯০° − x) = ৯০°" },
  ]},

  // Triangles
  { lesson: "Triangles", difficulty: "MEDIUM", stem: "একটি ত্রিভুজের দুইটি কোণ ৫০° ও ৬০°।", parts: [
    { text: "ত্রিভুজের তিন কোণের সমষ্টি কত?", marks: 1, answer: "১৮০°" },
    { text: "তৃতীয় কোণটির পরিমাপ কত?", marks: 2, answer: "৭০°" },
    { text: "ত্রিভুজটি কোন ধরনের?", marks: 3, answer: "সূক্ষ্মকোণী, কারণ তিনটি কোণই ৯০°-এর কম" },
    { text: "সবচেয়ে বড় কোণের বিপরীত বাহু সম্পর্কে কী বলা যায়?", marks: 4, answer: "সবচেয়ে বড় বাহুটি ৭০° কোণের বিপরীতে থাকে" },
  ]},
  { lesson: "Triangles", difficulty: "EASY", stem: "একটি সমবাহু ত্রিভুজের এক বাহুর দৈর্ঘ্য ৫ সেমি।", parts: [
    { text: "প্রতিটি কোণের পরিমাপ কত?", marks: 1, answer: "৬০°" },
    { text: "ত্রিভুজের পরিসীমা কত?", marks: 2, answer: "১৫ সেমি" },
    { text: "কোণ তিনটির মোট পরিমাপ কত?", marks: 3, answer: "১৮০°" },
    { text: "যেকোনো দুই বাহুর সমষ্টি তৃতীয় বাহুর চেয়ে বড় কি? যাচাই করো।", marks: 4, answer: "হ্যাঁ; ৫ + ৫ = ১০ > ৫" },
  ]},
  { lesson: "Triangles", difficulty: "MEDIUM", stem: "একটি সমদ্বিবাহু ত্রিভুজের শীর্ষকোণ ৪০°।", parts: [
    { text: "ভূমি কোণ দুটির সমষ্টি কত?", marks: 1, answer: "১৪০°" },
    { text: "প্রতিটি ভূমি কোণের পরিমাপ কত?", marks: 2, answer: "৭০°" },
    { text: "ভূমি কোণ দুটি সমান কেন?", marks: 3, answer: "সমদ্বিবাহু ত্রিভুজের সমান বাহু দুটির বিপরীত কোণ সমান" },
    { text: "শীর্ষকোণ ও একটি ভূমি কোণের পার্থক্য কত?", marks: 4, answer: "৭০° − ৪০° = ৩০°" },
  ]},
  { lesson: "Triangles", difficulty: "MEDIUM", stem: "একটি সমকোণী ত্রিভুজের একটি সূক্ষ্মকোণ ৩৫°।", parts: [
    { text: "সমকোণটির পরিমাপ কত?", marks: 1, answer: "৯০°" },
    { text: "অপর সূক্ষ্মকোণটির পরিমাপ কত?", marks: 2, answer: "৫৫°" },
    { text: "দুইটি সূক্ষ্মকোণের সমষ্টি কত?", marks: 3, answer: "৯০°" },
    { text: "সূক্ষ্মকোণ দুটি পরস্পরের পূরক — যুক্তিসহ লেখো।", marks: 4, answer: "৩৫° + ৫৫° = ৯০°, তাই এরা পূরক কোণ" },
  ]},
  { lesson: "Triangles", difficulty: "HARD", stem: "একটি ত্রিভুজের বাহুগুলোর দৈর্ঘ্য ৩ সেমি, ৪ সেমি ও ৫ সেমি।", parts: [
    { text: "ত্রিভুজের পরিসীমা কত?", marks: 1, answer: "১২ সেমি" },
    { text: "ক্ষুদ্রতম দুই বাহুর সমষ্টি কত?", marks: 2, answer: "৩ + ৪ = ৭ সেমি" },
    { text: "৩ + ৪ > ৫ শর্তটি যাচাই করো।", marks: 3, answer: "৭ > ৫, তাই এই বাহুগুলো দিয়ে ত্রিভুজ গঠন সম্ভব" },
    { text: "৫ সেমি বাহুর বিপরীত কোণটি সমকোণ কি না — ব্যাখ্যা করো।", marks: 4, answer: "৩² + ৪² = ৯ + ১৬ = ২৫ = ৫², তাই কোণটি সমকোণ" },
  ]},

  // Circles
  { lesson: "Circles", difficulty: "MEDIUM", stem: "একটি বৃত্তের ব্যাসার্ধ ৭ সেমি (π = ২২/৭)।", parts: [
    { text: "বৃত্তের ব্যাস কত?", marks: 1, answer: "১৪ সেমি" },
    { text: "পরিধি নির্ণয়ের সূত্র লেখো।", marks: 2, answer: "পরিধি = ২πr" },
    { text: "বৃত্তের পরিধি কত?", marks: 3, answer: "২ × ২২/৭ × ৭ = ৪৪ সেমি" },
    { text: "একই বৃত্তের পরিধি ও ব্যাসের অনুপাত কত?", marks: 4, answer: "৪৪ : ১৪ = ২২ : ৭, অর্থাৎ π" },
  ]},
  { lesson: "Circles", difficulty: "EASY", stem: "একটি বৃত্তের ব্যাস ২০ সেমি (π = ৩.১৪)।", parts: [
    { text: "ব্যাসার্ধ কত?", marks: 1, answer: "১০ সেমি" },
    { text: "ব্যাস ও ব্যাসার্ধের সম্পর্ক লেখো।", marks: 2, answer: "ব্যাস = ২ × ব্যাসার্ধ" },
    { text: "পরিধি কত?", marks: 3, answer: "২ × ৩.১৪ × ১০ = ৬২.৮ সেমি" },
    { text: "ব্যাসার্ধ অর্ধেক করলে পরিধি কত হবে?", marks: 4, answer: "৩১.৪ সেমি" },
  ]},
  { lesson: "Circles", difficulty: "HARD", stem: "একটি চাকার ব্যাসার্ধ ৩৫ সেমি (π = ২২/৭)।", parts: [
    { text: "চাকার ব্যাস কত?", marks: 1, answer: "৭০ সেমি" },
    { text: "এক পূর্ণ ঘূর্ণনে চাকাটি কত পথ চলে?", marks: 2, answer: "পরিধি = ২ × ২২/৭ × ৩৫ = ২২০ সেমি" },
    { text: "১০ ঘূর্ণনে চাকাটি কত পথ চলবে?", marks: 3, answer: "২২০০ সেমি বা ২২ মিটার" },
    { text: "চাকাটি ১১০ মিটার পথ যেতে কতবার ঘুরবে?", marks: 4, answer: "১১০০০ ÷ ২২০ = ৫০ বার" },
  ]},
  { lesson: "Circles", difficulty: "MEDIUM", stem: "একটি বৃত্তের কেন্দ্র O এবং পরিধিতে A, B বিন্দু আছে।", parts: [
    { text: "OA-কে কী বলে?", marks: 1, answer: "ব্যাসার্ধ" },
    { text: "A ও B বিন্দু যোগ করে যে রেখাংশ পাওয়া যায় তাকে কী বলে?", marks: 2, answer: "জ্যা" },
    { text: "বৃত্তের বৃহত্তম জ্যা কোনটি?", marks: 3, answer: "ব্যাস" },
    { text: "কেন্দ্র O থেকে জ্যা AB-এর উপর অঙ্কিত লম্ব জ্যাটিকে কী করে?", marks: 4, answer: "সমদ্বিখণ্ডিত করে" },
  ]},
  { lesson: "Circles", difficulty: "HARD", stem: "একটি বৃত্তের পরিধি ৪৪ সেমি (π = ২২/৭)।", parts: [
    { text: "পরিধির সূত্র লেখো।", marks: 1, answer: "পরিধি = ২πr" },
    { text: "ব্যাসার্ধ নির্ণয় করো।", marks: 2, answer: "২ × ২২/৭ × r = ৪৪ ⇒ r = ৭ সেমি" },
    { text: "ব্যাস কত?", marks: 3, answer: "১৪ সেমি" },
    { text: "পরিধি দ্বিগুণ হলে ব্যাসার্ধ কত গুণ হবে?", marks: 4, answer: "২ গুণ" },
  ]},
];

function seededShuffle<T>(items: T[], seed: string): T[] {
  let hash = 2166136261;
  for (const char of seed) {
    hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  }
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    hash = (Math.imul(hash ^ (hash >>> 15), 2246822507) >>> 0) >>> 0;
    const swap = hash % (index + 1);
    [out[index], out[swap]] = [out[swap], out[index]];
  }
  return out;
}

async function main() {
  const classSubject = await db.classSubject.findFirst({
    where: {
      class: { name: CLASS },
      subject: { name: SUBJECT },
    },
    select: { id: true, classId: true, subjectId: true },
  });
  if (!classSubject) throw new Error(`${CLASS} ${SUBJECT} was not found in the taxonomy.`);

  const lessons = await db.lesson.findMany({
    where: { chapter: { classSubjectId: classSubject.id } },
    select: { id: true, title: true },
  });
  const lessonIds = new Map(lessons.map((lesson) => [lesson.title, lesson.id]));

  const admin = await db.user.findFirst({
    where: { isPlatformAdmin: true },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });

  let created = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const item of mcqs) {
    const lessonId = lessonIds.get(item.lesson);
    if (!lessonId) {
      errors.push(`${item.lesson}: lesson not found`);
      continue;
    }

    const shuffled = seededShuffle(
      item.options.map((text) => ({ text, correct: text === item.answer })),
      item.stem,
    );
    const correctIndex = shuffled.findIndex((option) => option.correct);

    const validation = validateQuestionDraft({
      type: "MCQ",
      language: "BN",
      stem: item.stem,
      options: shuffled.map((option) => option.text),
      correctIndex,
      explanation: item.explanation,
      parts: [],
      marks: 1,
      source: "",
    });
    if (!validation.ok) {
      errors.push(`${item.stem}: ${validation.error}`);
      continue;
    }

    const fingerprint = buildFingerprint("MCQ", validation.payload);
    const duplicate = fingerprint
      ? await db.question.findFirst({
          where: {
            institutionId: null,
            classSubjectId: classSubject.id,
            type: "MCQ",
            fingerprint,
            deletedAt: null,
          },
          select: { id: true },
        })
      : null;
    if (duplicate) {
      skipped += 1;
      continue;
    }

    await db.question.create({
      data: {
        institutionId: null,
        classId: classSubject.classId,
        subjectId: classSubject.subjectId,
        classSubjectId: classSubject.id,
        chapterId: null,
        lessonId,
        type: "MCQ",
        status: "PUBLISHED",
        language: "BN",
        difficulty: item.difficulty,
        marks: validation.marks,
        payload: validation.payload,
        searchText: validation.searchText,
        fingerprint,
        source: SOURCE,
        createdById: admin?.id ?? null,
      },
    });
    created += 1;
  }

  for (const item of cqs) {
    const lessonId = lessonIds.get(item.lesson);
    if (!lessonId) {
      errors.push(`${item.lesson}: lesson not found`);
      continue;
    }

    const validation = validateQuestionDraft({
      type: "CQ",
      language: "BN",
      stem: item.stem,
      options: [],
      correctIndex: 0,
      explanation: "",
      parts: item.parts.map((part, index) => ({
        key: "abcd"[index],
        text: part.text,
        marks: part.marks,
        answer: part.answer,
        kind: "text" as const,
        options: [],
        correctIndex: -1,
      })),
      marks: null,
      source: "",
    });
    if (!validation.ok) {
      errors.push(`${item.stem}: ${validation.error}`);
      continue;
    }

    const fingerprint = buildFingerprint("CQ", validation.payload);
    const duplicate = fingerprint
      ? await db.question.findFirst({
          where: {
            institutionId: null,
            classSubjectId: classSubject.id,
            type: "CQ",
            fingerprint,
            deletedAt: null,
          },
          select: { id: true },
        })
      : null;
    if (duplicate) {
      skipped += 1;
      continue;
    }

    await db.question.create({
      data: {
        institutionId: null,
        classId: classSubject.classId,
        subjectId: classSubject.subjectId,
        classSubjectId: classSubject.id,
        chapterId: null,
        lessonId,
        type: "CQ",
        status: "PUBLISHED",
        language: "BN",
        difficulty: item.difficulty,
        marks: validation.marks,
        payload: validation.payload,
        searchText: validation.searchText,
        fingerprint,
        source: SOURCE,
        createdById: admin?.id ?? null,
      },
    });
    created += 1;
  }

  const counts = await db.question.groupBy({
    by: ["type"],
    where: {
      institutionId: null,
      classSubjectId: classSubject.id,
      deletedAt: null,
    },
    _count: { _all: true },
  });

  console.log(`Created ${created}, skipped ${skipped} duplicates.`);
  if (errors.length > 0) {
    console.log(`Errors (${errors.length}):`);
    for (const error of errors) console.log(`  - ${error}`);
  }
  console.log("Global Class 6 Mathematics bank:", counts);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
