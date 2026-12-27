import { PrismaClient, type PermissionScope } from "@prisma/client";
import { hash } from "bcryptjs";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "ChangeMe123!";

const systemRoles = {
  platformSuperAdmin: "role_system_platform_admin",
  platformSupport: "role_system_platform_support",
  platformFinance: "role_system_platform_finance",
  platformContent: "role_system_platform_content",
  schoolAdmin: "role_system_school_admin",
  teacher: "role_system_teacher",
} as const;

const teacherPermissions: Record<string, PermissionScope> = {
  "institution.view": "ALL",
  "staff.view": "ALL",
  "role.view": "ALL",
  "taxonomy.view": "ALL",
  "question.view": "ASSIGNED",
  "question.create": "OWN",
  "question.update": "OWN",
  "question.delete": "OWN",
  "question.import": "OWN",
  "exam.view": "ALL",
  "exam.create": "OWN",
  "exam.update": "OWN",
  "paper.view": "ASSIGNED",
  "paper.create": "OWN",
  "paper.update": "OWN",
  "paper.delete": "OWN",
  "paper.export": "OWN",
  "library.view": "ALL",
  "library.manage": "OWN",
  "book.view": "ALL",
  "book.report": "OWN",
  "subscription.view": "ALL",
  "settings.view": "ALL",
};

const classes = [
  { level: 1, name: "Class 1", nameBn: "প্রথম শ্রেণি" },
  { level: 2, name: "Class 2", nameBn: "দ্বিতীয় শ্রেণি" },
  { level: 3, name: "Class 3", nameBn: "তৃতীয় শ্রেণি" },
  { level: 4, name: "Class 4", nameBn: "চতুর্থ শ্রেণি" },
  { level: 5, name: "Class 5", nameBn: "পঞ্চম শ্রেণি" },
  { level: 6, name: "Class 6", nameBn: "ষষ্ঠ শ্রেণি" },
  { level: 7, name: "Class 7", nameBn: "সপ্তম শ্রেণি" },
  { level: 8, name: "Class 8", nameBn: "অষ্টম শ্রেণি" },
  { level: 9, name: "Class 9", nameBn: "নবম শ্রেণি" },
  { level: 10, name: "Class 10", nameBn: "দশম শ্রেণি" },
  { level: 11, name: "Class 11", nameBn: "একাদশ শ্রেণি" },
  { level: 12, name: "Class 12", nameBn: "দ্বাদশ শ্রেণি" },
];

const subjects = [
  { code: "bangla", name: "Bangla", nameBn: "বাংলা" },
  { code: "english", name: "English", nameBn: "ইংরেজি" },
  // Classes 6–10 read Bangla and English as two papers each; classes 1–5 and
  // 11–12 keep the merged subjects.
  { code: "bangla_1st", name: "Bangla 1st Paper", nameBn: "বাংলা ১ম পত্র" },
  { code: "bangla_2nd", name: "Bangla 2nd Paper", nameBn: "বাংলা ২য় পত্র" },
  { code: "english_1st", name: "English 1st Paper", nameBn: "ইংরেজি ১ম পত্র" },
  { code: "english_2nd", name: "English 2nd Paper", nameBn: "ইংরেজি ২য় পত্র" },
  { code: "mathematics", name: "Mathematics", nameBn: "গণিত" },
  { code: "science", name: "Science", nameBn: "বিজ্ঞান" },
  {
    code: "bgs",
    name: "Bangladesh and Global Studies",
    nameBn: "বাংলাদেশ ও বিশ্বপরিচয়",
  },
  {
    code: "ict",
    name: "Information and Communication Technology",
    nameBn: "তথ্য ও যোগাযোগ প্রযুক্তি",
  },
  {
    code: "islam",
    name: "Islam and Moral Education",
    nameBn: "ইসলাম ও নৈতিক শিক্ষা",
  },
  {
    code: "hindu",
    name: "Hindu Religion and Moral Education",
    nameBn: "হিন্দুধর্ম ও নৈতিক শিক্ষা",
  },
  {
    code: "buddhist",
    name: "Buddhist Religion and Moral Education",
    nameBn: "বৌদ্ধধর্ম ও নৈতিক শিক্ষা",
  },
  {
    code: "christian",
    name: "Christian Religion and Moral Education",
    nameBn: "খ্রিষ্টধর্ম ও নৈতিক শিক্ষা",
  },
  {
    code: "physical",
    name: "Physical Education",
    nameBn: "শারীরিক শিক্ষা",
  },
  { code: "arts", name: "Arts and Crafts", nameBn: "চারু ও কারুকলা" },
  {
    code: "work",
    name: "Work and Life Oriented Education",
    nameBn: "কর্ম ও জীবনমুখী শিক্ষা",
  },
  { code: "agriculture", name: "Agriculture Studies", nameBn: "কৃষিশিক্ষা" },
  { code: "physics", name: "Physics", nameBn: "পদার্থবিজ্ঞান" },
  { code: "chemistry", name: "Chemistry", nameBn: "রসায়ন" },
  { code: "biology", name: "Biology", nameBn: "জীববিজ্ঞান" },
  { code: "higher-math", name: "Higher Mathematics", nameBn: "উচ্চতর গণিত" },
  { code: "accounting", name: "Accounting", nameBn: "হিসাববিজ্ঞান" },
  {
    code: "business",
    name: "Business Entrepreneurship",
    nameBn: "ব্যবসায় উদ্যোগ",
  },
  {
    code: "finance",
    name: "Finance, Banking and Insurance",
    nameBn: "ফিন্যান্স, ব্যাংকিং ও বীমা",
  },
  {
    code: "production",
    name: "Production Management and Marketing",
    nameBn: "উৎপাদন ব্যবস্থাপনা ও বিপণন",
  },
  { code: "economics", name: "Economics", nameBn: "অর্থনীতি" },
  {
    code: "civics",
    name: "Civics and Good Governance",
    nameBn: "পৌরনীতি ও সুশাসন",
  },
  {
    code: "geography",
    name: "Geography and Environment",
    nameBn: "ভূগোল ও পরিবেশ",
  },
  { code: "history", name: "History", nameBn: "ইতিহাস" },
  {
    code: "islamic-history",
    name: "Islamic History and Culture",
    nameBn: "ইসলামের ইতিহাস ও সংস্কৃতি",
  },
  { code: "logic", name: "Logic", nameBn: "যুক্তিবিদ্যা" },
  { code: "psychology", name: "Psychology", nameBn: "মনোবিজ্ঞান" },
  { code: "sociology", name: "Sociology", nameBn: "সমাজবিজ্ঞান" },
  { code: "statistics", name: "Statistics", nameBn: "পরিসংখ্যান" },
];

const examTypes = [
  { code: "first-terminal", name: "First Terminal", nameBn: "প্রথম সাময়িক", order: 1 },
  { code: "second-terminal", name: "Second Terminal", nameBn: "দ্বিতীয় সাময়িক", order: 2 },
  { code: "third-terminal", name: "Third Terminal", nameBn: "তৃতীয় সাময়িক", order: 3 },
  { code: "half-yearly", name: "Half Yearly", nameBn: "অর্ধবার্ষিক", order: 4 },
  { code: "annual", name: "Annual", nameBn: "বার্ষিক", order: 5 },
  { code: "class-test", name: "Class Test", nameBn: "শ্রেণি পরীক্ষা", order: 6 },
  { code: "model-test", name: "Model Test", nameBn: "মডেল টেস্ট", order: 7 },
  { code: "practice", name: "Practice", nameBn: "অনুশীলন", order: 8 },
];

const stageSubjects = {
  primary: [
    "bangla",
    "english",
    "mathematics",
    "science",
    "bgs",
    "islam",
    "hindu",
    "buddhist",
    "christian",
    "ict",
    "physical",
    "arts",
    "work",
  ],
  junior: [
    "bangla_1st",
    "bangla_2nd",
    "english_1st",
    "english_2nd",
    "mathematics",
    "science",
    "bgs",
    "islam",
    "hindu",
    "buddhist",
    "christian",
    "ict",
    "agriculture",
    "physical",
    "arts",
    "work",
  ],
  ssc: [
    "bangla_1st",
    "bangla_2nd",
    "english_1st",
    "english_2nd",
    "mathematics",
    "science",
    "bgs",
    "ict",
    "islam",
    "hindu",
    "buddhist",
    "christian",
    "physics",
    "chemistry",
    "biology",
    "higher-math",
    "accounting",
    "business",
    "finance",
    "production",
    "economics",
    "civics",
    "geography",
    "history",
    "islamic-history",
    "logic",
    "psychology",
    "sociology",
    "statistics",
    "agriculture",
  ],
  hsc: [
    "bangla",
    "english",
    "ict",
    "physics",
    "chemistry",
    "biology",
    "higher-math",
    "accounting",
    "business",
    "finance",
    "production",
    "economics",
    "civics",
    "geography",
    "history",
    "islamic-history",
    "logic",
    "psychology",
    "sociology",
    "statistics",
    "agriculture",
  ],
} as const;

const permissions = [
  ["institution.view", "View institution", "Institution"],
  ["institution.manage", "Manage institution", "Institution"],
  ["institution.password_manage", "Change institution & staff passwords", "Institution"],
  ["staff.view", "View staff", "Staff"],
  ["staff.manage", "Invite and manage staff", "Staff"],
  ["role.view", "View roles", "Roles"],
  ["role.manage", "Manage roles and permissions", "Roles"],
  ["taxonomy.view", "View class and subject taxonomy", "Taxonomy"],
  ["taxonomy.manage", "Manage class and subject taxonomy", "Taxonomy"],
  ["question.view", "View questions", "Questions"],
  ["question.create", "Create questions", "Questions"],
  ["question.update", "Edit questions", "Questions"],
  ["question.delete", "Delete questions", "Questions"],
  ["question.publish", "Publish questions", "Questions"],
  ["question.import", "Import questions", "Questions"],
  [
    "question.generate",
    "Generate questions with AI from textbook chapters",
    "Questions",
  ],
  ["exam.view", "View exams", "Exams"],
  ["exam.create", "Create exams", "Exams"],
  ["exam.update", "Edit exams", "Exams"],
  ["exam.delete", "Delete exams", "Exams"],
  ["student.view", "View students and enrollments", "Students"],
  ["student.manage", "Add, edit and promote students", "Students"],
  ["result.view", "View exam marks and result cards", "Results"],
  ["result.manage", "Enter marks and publish results", "Results"],
  ["paper.view", "View papers", "Papers"],
  ["paper.create", "Create papers", "Papers"],
  ["paper.update", "Edit papers", "Papers"],
  ["paper.delete", "Delete papers", "Papers"],
  ["paper.finalize", "Finalise papers", "Papers"],
  ["paper.export", "Export papers as PDF", "Papers"],
  ["library.view", "View institution library", "Library"],
  ["library.manage", "Manage institution library", "Library"],
  ["book.view", "View textbooks", "Books"],
  ["book.manage", "Manage and publish textbooks", "Books"],
  ["book.report", "Report textbook content issues", "Books"],
  ["subscription.view", "View subscription", "Billing"],
  ["subscription.manage", "Manage subscription", "Billing"],
  ["payment.view", "View payments", "Billing"],
  ["payment.manage", "Record and approve payments", "Billing"],
  ["audit.view", "View audit log", "Audit"],
  ["settings.view", "View settings", "Settings"],
  ["settings.manage", "Manage settings", "Settings"],
] as const;

const demoChapterSets = [
  {
    classLevel: 6,
    subjectCode: "mathematics",
    chapters: [
      {
        title: "Natural Numbers",
        titleBn: "স্বাভাবিক সংখ্যা",
        lessons: [
          { title: "Place Value", titleBn: "স্থানীয় মান" },
          { title: "Number Line", titleBn: "সংখ্যারেখা" },
          { title: "Rounding Numbers", titleBn: "সংখ্যা আসন্নীকরণ" },
        ],
      },
      {
        title: "Fractions",
        titleBn: "ভগ্নাংশ",
        lessons: [
          { title: "Equivalent Fractions", titleBn: "সমতুল্য ভগ্নাংশ" },
          { title: "Addition and Subtraction", titleBn: "যোগ ও বিয়োগ" },
          { title: "Multiplication and Division", titleBn: "গুণ ও ভাগ" },
        ],
      },
      {
        title: "Geometry",
        titleBn: "জ্যামিতি",
        lessons: [
          { title: "Lines and Angles", titleBn: "রেখা ও কোণ" },
          { title: "Triangles", titleBn: "ত্রিভুজ" },
          { title: "Circles", titleBn: "বৃত্ত" },
        ],
      },
    ],
  },
  {
    classLevel: 10,
    subjectCode: "bangla",
    chapters: [
      {
        title: "Prose",
        titleBn: "গদ্য",
        lessons: [
          { title: "Aam Aatir Bhepu", titleBn: "আম আঁটির ভেঁপু" },
          { title: "Upekkha", titleBn: "উপেক্ষা" },
          { title: "Mahajagatik Chithi", titleBn: "মহাজাগতিক চিঠি" },
        ],
      },
      {
        title: "Poetry",
        titleBn: "পদ্য",
        lessons: [
          { title: "Suryoday", titleBn: "সূর্যোদয়" },
          { title: "Kobita", titleBn: "কবিতা" },
          { title: "Shahoshi Janoni Bangla", titleBn: "সাহসী জননী বাংলা" },
        ],
      },
      {
        title: "Supplementary Reading",
        titleBn: "সহপাঠ",
        lessons: [
          { title: "Momatadi", titleBn: "মমতাদি" },
          { title: "Daam", titleBn: "দাম" },
          { title: "Amar Poth", titleBn: "আমার পথ" },
        ],
      },
    ],
  },
];

function stageForLevel(level: number): keyof typeof stageSubjects {
  if (level <= 5) return "primary";
  if (level <= 8) return "junior";
  if (level <= 10) return "ssc";
  return "hsc";
}

async function seedTaxonomy() {
  for (const item of classes) {
    await prisma.class.upsert({
      where: { level: item.level },
      update: { name: item.name, nameBn: item.nameBn },
      create: item,
    });
  }

  for (const item of subjects) {
    await prisma.subject.upsert({
      where: { code: item.code },
      update: { name: item.name, nameBn: item.nameBn },
      create: item,
    });
  }

  for (const item of examTypes) {
    await prisma.examType.upsert({
      where: { code: item.code },
      update: { name: item.name, nameBn: item.nameBn, order: item.order },
      create: item,
    });
  }

  const [dbClasses, dbSubjects] = await Promise.all([
    prisma.class.findMany(),
    prisma.subject.findMany(),
  ]);

  const subjectByCode = new Map(dbSubjects.map((item) => [item.code, item]));

  for (const dbClass of dbClasses) {
    const codes = stageSubjects[stageForLevel(dbClass.level)];

    for (const code of codes) {
      const subject = subjectByCode.get(code);
      if (!subject) continue;

      await prisma.classSubject.upsert({
        where: {
          classId_subjectId: {
            classId: dbClass.id,
            subjectId: subject.id,
          },
        },
        update: { isActive: true },
        create: { classId: dbClass.id, subjectId: subject.id },
      });
    }
  }

  return { dbClasses, subjectByCode };
}

async function seedDemoContent(
  dbClasses: Awaited<ReturnType<typeof prisma.class.findMany>>,
  subjectByCode: Map<string, { id: string }>,
) {
  for (const demo of demoChapterSets) {
    const dbClass = dbClasses.find((item) => item.level === demo.classLevel);
    const subject = subjectByCode.get(demo.subjectCode);
    if (!dbClass || !subject) continue;

    const classSubject = await prisma.classSubject.findUnique({
      where: {
        classId_subjectId: {
          classId: dbClass.id,
          subjectId: subject.id,
        },
      },
    });
    if (!classSubject) continue;

    for (const [chapterIndex, chapter] of demo.chapters.entries()) {
      const order = chapterIndex + 1;
      const dbChapter = await prisma.chapter.upsert({
        where: {
          classSubjectId_order: {
            classSubjectId: classSubject.id,
            order,
          },
        },
        update: { title: chapter.title, titleBn: chapter.titleBn },
        create: {
          classSubjectId: classSubject.id,
          title: chapter.title,
          titleBn: chapter.titleBn,
          order,
        },
      });

      for (const [lessonIndex, lesson] of chapter.lessons.entries()) {
        const lessonOrder = lessonIndex + 1;
        await prisma.lesson.upsert({
          where: {
            chapterId_order: {
              chapterId: dbChapter.id,
              order: lessonOrder,
            },
          },
          update: { title: lesson.title, titleBn: lesson.titleBn },
          create: {
            chapterId: dbChapter.id,
            title: lesson.title,
            titleBn: lesson.titleBn,
            order: lessonOrder,
          },
        });
      }
    }
  }
}

async function seedPermissions() {
  for (const [key, name, group] of permissions) {
    await prisma.permission.upsert({
      where: { key },
      update: { name, group },
      create: { key, name, group },
    });
  }
}

async function seedRoles() {
  const permissionRows = await prisma.permission.findMany({
    select: { id: true, key: true },
  });
  const permissionByKey = new Map(
    permissionRows.map((item) => [item.key, item.id]),
  );

  const allPermissions = Object.fromEntries(
    permissions.map(([key]) => [key, "ALL" as PermissionScope]),
  );

  // AI generation is granted per institution by its roles, never by default.
  const institutionPermissions = { ...allPermissions };
  delete institutionPermissions["question.generate"];

  const roleDefinitions = [
    {
      id: systemRoles.platformSuperAdmin,
      scope: "PLATFORM" as const,
      key: "platform_admin",
      name: "Platform Admin",
      description:
        "Full access to every institution. Intended for the platform owners.",
      scopes: allPermissions,
    },
    {
      id: systemRoles.platformSupport,
      scope: "PLATFORM" as const,
      key: "platform_support",
      name: "Platform Support",
      description:
        "Read-only visibility of institutions, subscriptions and the question bank.",
      scopes: {
        "institution.view": "ALL",
        "staff.view": "ALL",
        "role.view": "ALL",
        "taxonomy.view": "ALL",
        "question.view": "ALL",
        "book.view": "ALL",
        "subscription.view": "ALL",
        "payment.view": "ALL",
        "audit.view": "ALL",
        "settings.view": "ALL",
      } satisfies Record<string, PermissionScope>,
    },
    {
      id: systemRoles.platformFinance,
      scope: "PLATFORM" as const,
      key: "platform_finance",
      name: "Platform Finance",
      description:
        "Manages plans, subscriptions, invoices and recorded payments.",
      scopes: {
        "institution.view": "ALL",
        "subscription.view": "ALL",
        "subscription.manage": "ALL",
        "payment.view": "ALL",
        "payment.manage": "ALL",
        "audit.view": "ALL",
      } satisfies Record<string, PermissionScope>,
    },
    {
      id: systemRoles.platformContent,
      scope: "PLATFORM" as const,
      key: "platform_content",
      name: "Platform Content",
      description:
        "Maintains the shared taxonomy and the global question bank.",
      scopes: {
        "taxonomy.view": "ALL",
        "taxonomy.manage": "ALL",
        "question.view": "ALL",
        "question.create": "ALL",
        "question.update": "ALL",
        "question.delete": "ALL",
        "question.publish": "ALL",
        "question.import": "ALL",
        "book.view": "ALL",
        "book.manage": "ALL",
        "book.report": "ALL",
        "audit.view": "ALL",
      } satisfies Record<string, PermissionScope>,
    },
    {
      id: systemRoles.schoolAdmin,
      scope: "INSTITUTION" as const,
      key: "school_admin",
      name: "Institution Admin",
      description:
        "Full control of one institution, its staff, question bank and papers.",
      scopes: institutionPermissions,
    },
    {
      id: systemRoles.teacher,
      scope: "INSTITUTION" as const,
      key: "teacher",
      name: "Teacher",
      description:
        "Creates questions and papers, and sees the questions assigned to them.",
      scopes: teacherPermissions,
    },
  ];

  for (const definition of roleDefinitions) {
    const role = await prisma.role.upsert({
      where: { id: definition.id },
      update: {
        key: definition.key,
        name: definition.name,
        description: definition.description,
        scope: definition.scope,
        isSystem: true,
        institutionId: null,
      },
      create: {
        id: definition.id,
        key: definition.key,
        name: definition.name,
        description: definition.description,
        scope: definition.scope,
        isSystem: true,
      },
    });

    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });

    const entries = Object.entries(definition.scopes)
      .map(([key, scope]) => ({
        roleId: role.id,
        permissionId: permissionByKey.get(key),
        scope,
      }))
      .filter(
        (
          entry,
        ): entry is {
          roleId: string;
          permissionId: string;
          scope: PermissionScope;
        } => Boolean(entry.permissionId),
      );

    if (entries.length) {
      await prisma.rolePermission.createMany({ data: entries });
    }
  }

  return systemRoles;
}

async function seedDemoOrganisation() {
  const plan = await prisma.plan.upsert({
    where: { code: "annual-standard" },
    update: {
      name: "Annual Standard",
      description:
        "One year of unlimited question papers for a single institution.",
      priceBdt: 12000,
      durationDays: 365,
      trialDays: 14,
      maxQuestions: 5000,
      maxStaff: 25,
      features: {
        papers: "unlimited",
        subjects: "all",
        support: "email",
        aiScansPerMonth: 100,
        aiVoicePerMonth: 300,
      },
      isActive: true,
    },
    create: {
      code: "annual-standard",
      name: "Annual Standard",
      description:
        "One year of unlimited question papers for a single institution.",
      priceBdt: 12000,
      durationDays: 365,
      trialDays: 14,
      maxQuestions: 5000,
      maxStaff: 25,
      features: {
        papers: "unlimited",
        subjects: "all",
        support: "email",
        aiScansPerMonth: 100,
        aiVoicePerMonth: 300,
      },
      isActive: true,
    },
  });

  const sunrise = await prisma.institution.upsert({
    where: { code: "SHS001" },
    update: { name: "Sunrise High School", type: "SCHOOL" },
    create: {
      name: "Sunrise High School",
      slug: "sunrise-high-school",
      code: "SHS001",
      type: "SCHOOL",
      brandColor: "#276500",
      address: "12 Lake Circus, Kalabagan, Dhaka 1205",
      phone: "+880 1711 000001",
      email: "office@sunrise.edu",
      website: "https://sunrise.edu",
      principalName: "Ayesha Rahman",
      trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      subscriptionEndsAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    },
  });

  const chattogram = await prisma.institution.upsert({
    where: { code: "CCC002" },
    update: { name: "Chattogram Coaching Centre", type: "COACHING_CENTER" },
    create: {
      name: "Chattogram Coaching Centre",
      slug: "chattogram-coaching-centre",
      code: "CCC002",
      type: "COACHING_CENTER",
      brandColor: "#1d4ed8",
      address: "Agrabad Access Road, Chattogram 4100",
      phone: "+880 1811 000002",
      email: "office@ccc.edu",
      principalName: "Mahmudul Hasan",
      trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      subscriptionEndsAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    },
  });

  const passwordHash = await hash(DEMO_PASSWORD, 12);

  const platformAdmin = await prisma.user.upsert({
    where: { email: "admin@questionpaper.app" },
    update: {
      name: "Master Admin",
      isPlatformAdmin: true,
      platformRoleId: systemRoles.platformSuperAdmin,
      status: "ACTIVE",
    },
    create: {
      name: "Master Admin",
      email: "admin@questionpaper.app",
      passwordHash,
      status: "ACTIVE",
      isPlatformAdmin: true,
      platformRoleId: systemRoles.platformSuperAdmin,
      emailVerifiedAt: new Date(),
    },
  });

  const head = await prisma.user.upsert({
    where: { email: "head@sunrise.edu" },
    update: { name: "Ayesha Rahman", status: "ACTIVE" },
    create: {
      name: "Ayesha Rahman",
      email: "head@sunrise.edu",
      passwordHash,
      status: "ACTIVE",
      emailVerifiedAt: new Date(),
    },
  });

  const teacher = await prisma.user.upsert({
    where: { email: "teacher@sunrise.edu" },
    update: { name: "Tanvir Ahmed", status: "ACTIVE" },
    create: {
      name: "Tanvir Ahmed",
      email: "teacher@sunrise.edu",
      passwordHash,
      status: "ACTIVE",
      emailVerifiedAt: new Date(),
    },
  });

  await prisma.membership.upsert({
    where: {
      userId_institutionId: {
        userId: head.id,
        institutionId: sunrise.id,
      },
    },
    update: { roleId: systemRoles.schoolAdmin, status: "ACTIVE" },
    create: {
      userId: head.id,
      institutionId: sunrise.id,
      roleId: systemRoles.schoolAdmin,
      status: "ACTIVE",
      title: "Principal",
    },
  });

  await prisma.membership.upsert({
    where: {
      userId_institutionId: {
        userId: head.id,
        institutionId: chattogram.id,
      },
    },
    update: { roleId: systemRoles.schoolAdmin, status: "ACTIVE" },
    create: {
      userId: head.id,
      institutionId: chattogram.id,
      roleId: systemRoles.schoolAdmin,
      status: "ACTIVE",
      title: "Director",
    },
  });

  await prisma.membership.upsert({
    where: {
      userId_institutionId: {
        userId: teacher.id,
        institutionId: sunrise.id,
      },
    },
    update: { roleId: systemRoles.teacher, status: "ACTIVE" },
    create: {
      userId: teacher.id,
      institutionId: sunrise.id,
      roleId: systemRoles.teacher,
      status: "ACTIVE",
      title: "Mathematics Teacher",
    },
  });

  for (const institution of [sunrise, chattogram]) {
    const existing = await prisma.subscription.findFirst({
      where: {
        institutionId: institution.id,
        status: { in: ["TRIAL", "ACTIVE"] },
      },
      select: { id: true },
    });

    if (!existing) {
      await prisma.subscription.create({
        data: {
          institutionId: institution.id,
          planId: plan.id,
          status: "ACTIVE",
          trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(
            Date.now() + 365 * 24 * 60 * 60 * 1000,
          ),
          createdById: platformAdmin.id,
          notes: "Seeded demo subscription.",
        },
      });
    }
  }
}

async function main() {
  const { dbClasses, subjectByCode } = await seedTaxonomy();
  await seedDemoContent(dbClasses, subjectByCode);
  await seedPermissions();
  await seedRoles();
  await seedDemoOrganisation();

  console.log(
    `Seed complete: ${classes.length} classes, ${subjects.length} subjects, ${examTypes.length} exam types, ${permissions.length} permissions, ${Object.keys(systemRoles).length} system roles, 2 demo institutions.`,
  );
  console.log(
    `Demo sign-in: admin@questionpaper.app / head@sunrise.edu / teacher@sunrise.edu — password ${DEMO_PASSWORD}`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
