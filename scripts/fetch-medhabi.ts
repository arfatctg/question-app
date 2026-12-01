/**
 * Fetches the medhabi question bank for classes 6–10.
 *
 * Usage:
 *   npx tsx scripts/fetch-medhabi.ts probe
 *   npx tsx scripts/fetch-medhabi.ts discover [--out <path>] [--subjects-file <path>]
 *   npx tsx scripts/fetch-medhabi.ts fetch [--map <path>] [--dir <path>]
 *       [--level <n>] [--subject <name>] [--force]
 *
 * The bearer token is read from MEDHABI_TOKEN only. It is never printed.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

if (existsSync(".env")) process.loadEnvFile(".env");

const BASE = "https://api.medhabi.bd";
const PAGE_LIMIT = 100;
const PAGE_PAUSE_MS = 300;
const DEFAULT_MAP = "scripts/medhabi-subjects.json";
const DEFAULT_OUT_DIR = "D:\\Claude_Code\\Fetch_question\\medhabi";

const LEVEL_WORDS: Record<string, number[]> = {
  six: [6],
  seven: [7],
  eight: [8],
  nine: [9],
  ten: [10],
  ssc: [9, 10],
};

type SubjectDef = {
  slug: string;
  nameBn: string;
  /** Seed subject code in this app when the mapping is unambiguous. */
  appSubject: string | null;
};

const SUBJECT_DEFS: SubjectDef[] = [
  { slug: "bangla_1st", nameBn: "বাংলা ১ম পত্র", appSubject: "bangla_1st" },
  { slug: "bangla_1st_paper", nameBn: "বাংলা ১ম পত্র", appSubject: "bangla_1st" },
  { slug: "bangla_2nd", nameBn: "বাংলা ২য় পত্র", appSubject: "bangla_2nd" },
  { slug: "bangla_2nd_paper", nameBn: "বাংলা ২য় পত্র", appSubject: "bangla_2nd" },
  { slug: "english_1st", nameBn: "ইংরেজি ১ম পত্র", appSubject: "english_1st" },
  { slug: "english_1st_paper", nameBn: "ইংরেজি ১ম পত্র", appSubject: "english_1st" },
  { slug: "english_2nd", nameBn: "ইংরেজি ২য় পত্র", appSubject: "english_2nd" },
  { slug: "english_2nd_paper", nameBn: "ইংরেজি ২য় পত্র", appSubject: "english_2nd" },
  { slug: "math", nameBn: "গণিত", appSubject: "mathematics" },
  { slug: "mathematics", nameBn: "গণিত", appSubject: "mathematics" },
  { slug: "science", nameBn: "বিজ্ঞান", appSubject: "science" },
  { slug: "bgs", nameBn: "বাংলাদেশ ও বিশ্বপরিচয়", appSubject: "bgs" },
  {
    slug: "bangladesh_and_global_studies",
    nameBn: "বাংলাদেশ ও বিশ্বপরিচয়",
    appSubject: "bgs",
  },
  {
    slug: "ict",
    nameBn: "তথ্য ও যোগাযোগ প্রযুক্তি",
    appSubject: "ict",
  },
  { slug: "islam", nameBn: "ইসলাম শিক্ষা", appSubject: "islam" },
  { slug: "islam_education", nameBn: "ইসলাম শিক্ষা", appSubject: "islam" },
  {
    slug: "islam_and_moral",
    nameBn: "ইসলাম ও নৈতিক শিক্ষা",
    appSubject: "islam",
  },
  {
    slug: "islam_and_moral_education",
    nameBn: "ইসলাম ও নৈতিক শিক্ষা",
    appSubject: "islam",
  },
  { slug: "hindu", nameBn: "হিন্দুধর্ম শিক্ষা", appSubject: "hindu" },
  {
    slug: "hindu_religion_studies",
    nameBn: "হিন্দুধর্ম শিক্ষা",
    appSubject: "hindu",
  },
  {
    slug: "physical",
    nameBn: "শারীরিক শিক্ষা ও স্বাস্থ্য",
    appSubject: "physical",
  },
  {
    slug: "physical_education_and_health",
    nameBn: "শারীরিক শিক্ষা ও স্বাস্থ্য",
    appSubject: "physical",
  },
  {
    slug: "physical_education_health_and_sports",
    nameBn: "শারীরিক শিক্ষা, স্বাস্থ্য ও ক্রীড়া",
    appSubject: "physical",
  },
  {
    slug: "agriculture",
    nameBn: "কৃষিশিক্ষা",
    appSubject: "agriculture",
  },
  {
    slug: "agriculture_studies",
    nameBn: "কৃষিশিক্ষা",
    appSubject: "agriculture",
  },
  { slug: "home", nameBn: "গৃহবিজ্ঞান", appSubject: null },
  { slug: "home_science", nameBn: "গৃহবিজ্ঞান", appSubject: null },
  {
    slug: "higher_math",
    nameBn: "উচ্চতর গণিত",
    appSubject: "higher-math",
  },
  { slug: "physics", nameBn: "পদার্থবিজ্ঞান", appSubject: "physics" },
  { slug: "chemistry", nameBn: "রসায়ন", appSubject: "chemistry" },
  { slug: "biology", nameBn: "জীববিজ্ঞান", appSubject: "biology" },
  { slug: "accounting", nameBn: "হিসাববিজ্ঞান", appSubject: "accounting" },
  { slug: "economics", nameBn: "অর্থনীতি", appSubject: "economics" },
  {
    slug: "business",
    nameBn: "ব্যবসায় উদ্যোগ",
    appSubject: "business",
  },
  {
    slug: "business_entrepreneurship",
    nameBn: "ব্যবসায় উদ্যোগ",
    appSubject: "business",
  },
  {
    slug: "civics",
    nameBn: "পৌরনীতি ও নাগরিকতা",
    appSubject: "civics",
  },
  {
    slug: "civics_and_citizenship",
    nameBn: "পৌরনীতি ও নাগরিকতা",
    appSubject: "civics",
  },
  {
    slug: "geography",
    nameBn: "ভূগোল ও পরিবেশ",
    appSubject: "geography",
  },
  {
    slug: "geography_and_environment",
    nameBn: "ভূগোল ও পরিবেশ",
    appSubject: "geography",
  },
  {
    slug: "history",
    nameBn: "বাংলাদেশ ও বিশ্বসভ্যতার ইতিহাস",
    appSubject: "history",
  },
  {
    slug: "history_of_bangladesh_and_world_civilization",
    nameBn: "বাংলাদেশ ও বিশ্বসভ্যতার ইতিহাস",
    appSubject: "history",
  },
  {
    slug: "finance",
    nameBn: "ফিন্যান্স ও ব্যাংকিং",
    appSubject: "finance",
  },
  {
    slug: "finance_and_banking",
    nameBn: "ফিন্যান্স ও ব্যাংকিং",
    appSubject: "finance",
  },
];

type TypeEntry = { type: string; count: number; marks: number | null; shape: string };
type Chapter = {
  id: string;
  name: string;
  subjectId: string;
  totalQuestions: number;
  scraped: boolean;
};
type Question = {
  id: string;
  chapterId: string | null;
  questionText: string | null;
  answerText: string | null;
  explanationText: string | null;
  options: { text: string; isCorrect: boolean }[] | null;
  questionType: string;
  questionLevel: string | null;
  mcqSolutionIndex: number | null;
  marks: number | null;
  hasImage: boolean;
};

type MapEntry = {
  subjectId: string;
  levels: number[];
  subject: string;
  nameBn: string;
  appSubject: string | null;
  questionCount: number;
  chapterCount: number;
};

type SubjectMap = {
  generatedAt: string;
  baseUrl: string;
  subjects: MapEntry[];
};

type FetchResult = {
  status: number;
  data: unknown;
  error?: string;
};

class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function sleep(ms: number) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function token() {
  const value = process.env.MEDHABI_TOKEN?.trim();
  if (!value) {
    throw new Error("MEDHABI_TOKEN is not set. Add it to the environment.");
  }
  return value;
}

async function apiGet(path: string): Promise<FetchResult> {
  const headers = {
    Authorization: `Bearer ${token()}`,
    Accept: "application/json",
    "User-Agent": "curl/8.0",
  };
  let lastError = "";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(`${BASE}${path}`, { headers });
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      await sleep(2_000 * (attempt + 1));
      continue;
    }
    if (response.status === 429 || response.status >= 500) {
      lastError = `HTTP ${response.status}`;
      await sleep(2_000 * (attempt + 1));
      continue;
    }
    if (!response.ok) {
      return { status: response.status, data: null, error: `HTTP ${response.status}` };
    }
    return { status: response.status, data: await response.json() };
  }
  throw new ApiError(`${path} failed after retries: ${lastError}`, 0);
}

async function questionTypes(subjectId: string): Promise<TypeEntry[]> {
  const result = await apiGet(
    `/api/academic/question-types?subjectId=${encodeURIComponent(subjectId)}`,
  );
  if (!Array.isArray(result.data)) {
    throw new ApiError(
      `question-types for ${subjectId} returned ${typeof result.data}`,
      result.status,
    );
  }
  return (result.data as TypeEntry[]).map((entry) => ({
    type: entry.type,
    count: entry.count,
    marks: entry.marks,
    shape: entry.shape,
  }));
}

async function chapters(subjectId: string): Promise<Chapter[]> {
  const result = await apiGet(
    `/api/academic/chapters?subjectId=${encodeURIComponent(subjectId)}`,
  );
  if (!Array.isArray(result.data)) {
    throw new ApiError(
      `chapters for ${subjectId} returned ${typeof result.data}`,
      result.status,
    );
  }
  return result.data as Chapter[];
}

async function questionsPage(subjectId: string, page: number) {
  const result = await apiGet(
    `/api/academic/questions?page=${page}&limit=${PAGE_LIMIT}&subjectId=${encodeURIComponent(subjectId)}`,
  );
  if (!result.data || typeof result.data !== "object") {
    throw new ApiError(`questions page ${page} for ${subjectId} was empty`, result.status);
  }
  return result.data as {
    items: Question[];
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

async function probe() {
  const me = await apiGet("/api/auth/me");
  const meShape =
    me.data && typeof me.data === "object" ? Object.keys(me.data).sort() : [];
  console.log(`/api/auth/me: ${me.status} keys=${meShape.join(",") || "(none)"}`);

  const subjectId = "ac_s_six_math";
  const types = await questionTypes(subjectId);
  console.log(
    `/api/academic/question-types (${subjectId}): ${types.length} entries, total=${types.reduce(
      (sum, entry) => sum + entry.count,
      0,
    )}`,
  );
  for (const entry of types.slice(0, 10)) {
    console.log(`  ${entry.count} × ${entry.type} · shape=${entry.shape} · marks=${entry.marks}`);
  }

  const chapterList = await chapters(subjectId);
  console.log(
    `/api/academic/chapters (${subjectId}): ${chapterList.length} chapters`,
  );
  for (const chapter of chapterList.slice(0, 5)) {
    console.log(`  ${chapter.id} · ${chapter.name} · ${chapter.totalQuestions}`);
  }
}

function defFor(slug: string): SubjectDef | undefined {
  return SUBJECT_DEFS.find((entry) => entry.slug === slug);
}

async function discover(outPath: string, subjectsFile: string | null) {
  const candidates: { subjectId: string; levels: number[]; slug: string }[] = [];

  if (subjectsFile) {
    type SubjectFileEntry = {
      subjectId: string;
      level?: number;
      levels?: number[];
      subject?: string;
    };
    const parsed = JSON.parse(readFileSync(subjectsFile, "utf8")) as
      | { subjects: SubjectFileEntry[] }
      | SubjectFileEntry[];
    const entries: SubjectFileEntry[] = Array.isArray(parsed)
      ? parsed
      : parsed.subjects;
    for (const entry of entries) {
      const levels = entry.levels ?? (entry.level ? [entry.level] : []);
      candidates.push({
        subjectId: entry.subjectId,
        levels,
        slug: entry.subject ?? entry.subjectId,
      });
    }
  } else {
    for (const [word, levels] of Object.entries(LEVEL_WORDS)) {
      for (const def of SUBJECT_DEFS) {
        candidates.push({
          subjectId: `ac_s_${word}_${def.slug}`,
          levels,
          slug: def.slug,
        });
      }
    }
  }

  const resolved: MapEntry[] = [];
  const unresolved: { subjectId: string; reason: string }[] = [];

  for (const candidate of candidates) {
    let types: TypeEntry[];
    try {
      types = await questionTypes(candidate.subjectId);
    } catch (error) {
      unresolved.push({
        subjectId: candidate.subjectId,
        reason: error instanceof Error ? error.message : String(error),
      });
      await sleep(100);
      continue;
    }
    const questionCount = types.reduce((sum, entry) => sum + entry.count, 0);
    if (questionCount === 0) {
      unresolved.push({ subjectId: candidate.subjectId, reason: "0 questions" });
      await sleep(100);
      continue;
    }
    let chapterList: Chapter[];
    try {
      chapterList = await chapters(candidate.subjectId);
    } catch (error) {
      unresolved.push({
        subjectId: candidate.subjectId,
        reason: `question-types ok, chapters failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      });
      await sleep(100);
      continue;
    }
    if (chapterList.length === 0) {
      unresolved.push({
        subjectId: candidate.subjectId,
        reason: `${questionCount} questions but no chapters`,
      });
      await sleep(100);
      continue;
    }
    const def = defFor(candidate.slug);
    resolved.push({
      subjectId: candidate.subjectId,
      levels: candidate.levels,
      subject: candidate.slug,
      nameBn: def?.nameBn ?? candidate.slug,
      appSubject: def?.appSubject ?? null,
      questionCount,
      chapterCount: chapterList.length,
    });
    await sleep(100);
  }

  const merged = new Map<string, MapEntry>();
  for (const entry of resolved) {
    const existing = merged.get(entry.subjectId);
    if (existing) {
      existing.levels = [...new Set([...existing.levels, ...entry.levels])].sort(
        (a, b) => a - b,
      );
      existing.questionCount = Math.max(
        existing.questionCount,
        entry.questionCount,
      );
      existing.chapterCount = Math.max(existing.chapterCount, entry.chapterCount);
    } else {
      merged.set(entry.subjectId, { ...entry });
    }
  }

  const subjects = [...merged.values()].sort(
    (a, b) => a.levels[0] - b.levels[0] || a.subject.localeCompare(b.subject),
  );

  console.log(
    `Resolved ${subjects.length} subject ids; ${unresolved.length} candidates did not resolve.`,
  );
  let currentLevels = "";
  for (const entry of subjects) {
    const levelLabel = `class ${entry.levels.join(", ")}`;
    if (levelLabel !== currentLevels) {
      currentLevels = levelLabel;
      console.log(`\n${levelLabel}`);
    }
    console.log(
      `  ${entry.subjectId} · ${entry.nameBn} · ${entry.subject} · ${entry.questionCount} questions · ${entry.chapterCount} chapters · app=${entry.appSubject ?? "(unmapped)"}`,
    );
  }

  const unresolvedReal = unresolved.filter((entry) => entry.reason !== "0 questions");
  if (unresolvedReal.length > 0) {
    console.log("\nUnresolved / ambiguous candidates:");
    for (const entry of unresolvedReal) {
      console.log(`  ${entry.subjectId} · ${entry.reason}`);
    }
  }

  const totalQuestions = subjects.reduce(
    (sum, entry) => sum + entry.questionCount,
    0,
  );
  console.log(`\nTotal questions across resolved subjects: ${totalQuestions}`);

  const map: SubjectMap = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE,
    subjects,
  };
  mkdirSync(dirname(resolve(outPath)), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(map, null, 2)}\n`, "utf8");
  console.log(`\nWrote mapping to ${resolve(outPath)}. Review it before running fetch.`);
}

function readMap(path: string): SubjectMap {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as SubjectMap;
  if (!Array.isArray(parsed.subjects)) {
    throw new Error(`${path} does not contain a subjects array`);
    }
  return parsed;
}

function levelLabel(levels: number[]) {
  return levels.length === 1 ? `level-${levels[0]}` : `level-${levels.join("-")}`;
}

async function fetchSubject(entry: MapEntry, outDir: string, force: boolean) {
  const folder = join(outDir, levelLabel(entry.levels));
  const file = join(folder, `${entry.subjectId}.json`);
  mkdirSync(folder, { recursive: true });

  if (!force && existsSync(file)) {
    try {
      const existing = JSON.parse(readFileSync(file, "utf8")) as {
        subjectId?: string;
        total?: number;
        unique?: number;
        items?: unknown[];
      };
      if (
        existing.subjectId === entry.subjectId &&
        existing.unique === existing.total &&
        existing.unique === (existing.items?.length ?? -1)
      ) {
        console.log(
          `  skip ${entry.subjectId}: already fetched ${existing.unique} items`,
        );
        return {
          subjectId: entry.subjectId,
          file,
          total: existing.total ?? 0,
          unique: existing.unique ?? 0,
          types: [] as TypeEntry[],
          skipped: true,
        };
      }
    } catch {
      // Unreadable output is refetched.
    }
  }

  const types = await questionTypes(entry.subjectId);
  await sleep(PAGE_PAUSE_MS);
  const chapterList = await chapters(entry.subjectId);
  await sleep(PAGE_PAUSE_MS);

  const first = await questionsPage(entry.subjectId, 1);
  const total = first.total ?? 0;
  const totalPages = first.totalPages ?? (total > 0 ? Math.ceil(total / PAGE_LIMIT) : 0);
  console.log(
    `  ${entry.subjectId}: total=${total} pages=${totalPages} chapters=${chapterList.length}`,
  );

  const items: Question[] = [];
  const seen = new Set<string>();
  let fetched = 0;
  for (const item of first.items ?? []) {
    fetched += 1;
    if (!seen.has(item.id)) {
      seen.add(item.id);
      items.push(item);
    }
  }

  if (totalPages > 1) {
    for (let page = 2; page <= totalPages; page += 1) {
      const data = await questionsPage(entry.subjectId, page);
      for (const item of data.items ?? []) {
        fetched += 1;
        if (!seen.has(item.id)) {
          seen.add(item.id);
          items.push(item);
        }
      }
      if (page % 10 === 0 || page === totalPages) {
        console.log(`    page ${page}/${totalPages}: ${items.length} unique`);
      }
      await sleep(PAGE_PAUSE_MS);
    }
  }

  if (items.length !== total) {
    console.log(
      `  WARN ${entry.subjectId}: unique ${items.length} !== reported total ${total}`,
    );
  }

  const output = {
    subjectId: entry.subjectId,
    levels: entry.levels,
    subject: entry.subject,
    nameBn: entry.nameBn,
    total,
    fetched,
    unique: items.length,
    chapters: chapterList,
    questionTypes: types,
    fetchedAt: new Date().toISOString(),
    items,
  };
  writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`  wrote ${file} (${items.length} items)`);

  return {
    subjectId: entry.subjectId,
    file,
    total,
    unique: items.length,
    types,
    skipped: false,
  };
}

async function runFetch(
  mapPath: string,
  outDir: string,
  level: number | null,
  subject: string | null,
  force: boolean,
) {
  const map = readMap(mapPath);
  const selected = map.subjects.filter((entry) => {
    if (level !== null && !entry.levels.includes(level)) return false;
    if (subject && entry.subject !== subject) return false;
    return true;
  });

  if (selected.length === 0) {
    console.log("No subjects matched the filters.");
    return;
  }

  console.log(
    `Fetching ${selected.length} subject(s) into ${resolve(outDir)}`,
  );
  const results = [];
  for (const entry of selected) {
    results.push(await fetchSubject(entry, outDir, force));
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE,
    mapFile: resolve(mapPath),
    subjects: results.map((result) => ({
      subjectId: result.subjectId,
      file: result.file,
      total: result.total,
      unique: result.unique,
      skipped: result.skipped,
      questionTypes: result.types,
    })),
  };
  const manifestPath = join(outDir, "manifest.json");
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(`\nWrote manifest to ${manifestPath}`);
  const mismatch = results.filter((result) => result.unique !== result.total);
  if (mismatch.length > 0) {
    console.log(`Subjects with unique !== total: ${mismatch.length}`);
    for (const result of mismatch) {
      console.log(
        `  ${result.subjectId}: ${result.unique}/${result.total}`,
      );
    }
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const flag = (name: string) => {
    const index = rest.indexOf(name);
    return index >= 0 ? rest[index + 1] ?? null : null;
  };
  const has = (name: string) => rest.includes(name);

  if (!command || !["probe", "discover", "fetch"].includes(command)) {
    console.log(
      "Usage: npx tsx scripts/fetch-medhabi.ts <probe|discover|fetch> [options]",
    );
    process.exitCode = 1;
    return;
  }

  if (command === "probe") {
    await probe();
    return;
  }

  if (command === "discover") {
    const outPath = flag("--out") ?? DEFAULT_MAP;
    const subjectsFile = flag("--subjects-file");
    await discover(outPath, subjectsFile);
    return;
  }

  const mapPath = flag("--map") ?? DEFAULT_MAP;
  const outDir = flag("--dir") ?? DEFAULT_OUT_DIR;
  const levelRaw = flag("--level");
  const level = levelRaw === null ? null : Number(levelRaw);
  if (level !== null && !Number.isInteger(level)) {
    throw new Error(`--level must be a number, got ${levelRaw}`);
  }
  await runFetch(mapPath, outDir, level, flag("--subject"), has("--force"));
}

main().catch((error) => {
  console.error("ERR", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
