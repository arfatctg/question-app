import "dotenv/config";
import { PrismaClient, type StaffCategory } from "@prisma/client";

const prisma = new PrismaClient();

type DemoStaff = {
  employeeCode: string;
  name: string;
  nameBn: string;
  category: StaffCategory;
  designation: string;
  designationBn: string;
  phone: string;
  email?: string;
  joiningDate: string;
  monthlySalary: number;
  note?: string;
};

const DEMO_STAFF: DemoStaff[] = [
  {
    employeeCode: "STF-001",
    name: "Ayesha Rahman",
    nameBn: "আয়েশা রহমান",
    category: "ADMINISTRATION",
    designation: "Principal",
    designationBn: "প্রধান শিক্ষক",
    phone: "01711-000001",
    email: "head@sunrise.edu",
    joiningDate: "2020-01-15",
    monthlySalary: 45000,
  },
  {
    employeeCode: "STF-002",
    name: "Tanvir Ahmed",
    nameBn: "তানভীর আহমেদ",
    category: "TEACHER",
    designation: "Mathematics Teacher",
    designationBn: "সহকারী শিক্ষক (গণিত)",
    phone: "01711-112233",
    email: "teacher@sunrise.edu",
    joiningDate: "2021-03-01",
    monthlySalary: 28000,
  },
  {
    employeeCode: "STF-003",
    name: "Farhana Yasmin",
    nameBn: "ফারহানা ইয়াসমিন",
    category: "TEACHER",
    designation: "Assistant Teacher (Bangla)",
    designationBn: "সহকারী শিক্ষক (বাংলা)",
    phone: "01711-223344",
    email: "farhana@sunrise.edu",
    joiningDate: "2021-07-10",
    monthlySalary: 26000,
  },
  {
    employeeCode: "STF-004",
    name: "Mahmudul Hasan",
    nameBn: "মাহমুদুল হাসান",
    category: "TEACHER",
    designation: "Assistant Teacher (English)",
    designationBn: "সহকারী শিক্ষক (ইংরেজি)",
    phone: "01812-334455",
    joiningDate: "2022-01-05",
    monthlySalary: 27000,
  },
  {
    employeeCode: "STF-005",
    name: "Nusrat Jahan",
    nameBn: "নুসরাত জাহান",
    category: "TEACHER",
    designation: "Science Teacher",
    designationBn: "সহকারী শিক্ষক (বিজ্ঞান)",
    phone: "01913-445566",
    joiningDate: "2022-06-01",
    monthlySalary: 26500,
  },
  {
    employeeCode: "STF-006",
    name: "Kamrul Islam",
    nameBn: "কামরুল ইসলাম",
    category: "ACCOUNTANT",
    designation: "Accounts Officer",
    designationBn: "হিসাবরক্ষক",
    phone: "01714-556677",
    email: "accounts@sunrise.edu",
    joiningDate: "2021-01-12",
    monthlySalary: 22000,
  },
  {
    employeeCode: "STF-007",
    name: "Shafiqul Alam",
    nameBn: "শফিকুল আলম",
    category: "OFFICE_STAFF",
    designation: "Office Assistant",
    designationBn: "অফিস সহকারী",
    phone: "01815-667788",
    joiningDate: "2022-04-18",
    monthlySalary: 18000,
  },
  {
    employeeCode: "STF-008",
    name: "Sabina Akter",
    nameBn: "সাবিনা আক্তার",
    category: "LIBRARIAN",
    designation: "School Librarian",
    designationBn: "গ্রন্থাগারিক",
    phone: "01716-778899",
    joiningDate: "2023-01-08",
    monthlySalary: 19000,
  },
  {
    employeeCode: "STF-009",
    name: "Rashed Mia",
    nameBn: "রাশেদ মিয়া",
    category: "LAB_ASSISTANT",
    designation: "Science Lab Assistant",
    designationBn: "ল্যাব সহকারী",
    phone: "01917-889900",
    joiningDate: "2023-05-15",
    monthlySalary: 16500,
  },
  {
    employeeCode: "STF-010",
    name: "Abdul Karim",
    nameBn: "আব্দুল করিম",
    category: "PEON",
    designation: "Office Peon",
    designationBn: "দপ্তরি / অফিস পিয়ন",
    phone: "01718-990011",
    joiningDate: "2020-02-01",
    monthlySalary: 12000,
    note: "Morning & office support",
  },
  {
    employeeCode: "STF-011",
    name: "Mizanur Rahman",
    nameBn: "মিজানুর রহমান",
    category: "PEON",
    designation: "Class & Bell Peon",
    designationBn: "পিয়ন",
    phone: "01819-112233",
    joiningDate: "2022-08-01",
    monthlySalary: 11500,
  },
  {
    employeeCode: "STF-012",
    name: "Jalal Uddin",
    nameBn: "জালাল উদ্দিন",
    category: "SECURITY",
    designation: "Main Gate Security Guard",
    designationBn: "নিরাপত্তা প্রহরী (দিন)",
    phone: "01720-223344",
    joiningDate: "2020-06-10",
    monthlySalary: 13000,
    note: "Day shift (7:00 AM – 7:00 PM)",
  },
  {
    employeeCode: "STF-013",
    name: "Harun-or-Rashid",
    nameBn: "হারুন-অর-রশিদ",
    category: "SECURITY",
    designation: "Night Guard",
    designationBn: "নৈশ প্রহরী",
    phone: "01821-334455",
    joiningDate: "2021-11-01",
    monthlySalary: 12500,
    note: "Night shift (7:00 PM – 7:00 AM)",
  },
  {
    employeeCode: "STF-014",
    name: "Rina Begum",
    nameBn: "রিনা বেগম",
    category: "CLEANER",
    designation: "Cleaner / Aya",
    designationBn: "আয়া / পরিচ্ছন্নতাকর্মী",
    phone: "01922-445566",
    joiningDate: "2021-04-01",
    monthlySalary: 10500,
  },
  {
    employeeCode: "STF-015",
    name: "Sohel Rana",
    nameBn: "সোহেল রানা",
    category: "DRIVER",
    designation: "School Van Driver",
    designationBn: "স্কুল ভ্যান ড্রাইভার",
    phone: "01723-556677",
    joiningDate: "2023-02-12",
    monthlySalary: 15000,
  },
];

async function main() {
  const inst = await prisma.institution.findUnique({
    where: { code: "SHS001" },
    select: { id: true, name: true, code: true },
  });
  if (!inst) {
    console.error("Institution SHS001 not found.");
    process.exit(1);
  }

  const memberships = await prisma.membership.findMany({
    where: { institutionId: inst.id },
    select: {
      id: true,
      user: { select: { email: true } },
    },
  });
  const membershipByEmail = new Map(
    memberships.map((m) => [m.user.email.toLowerCase(), m.id]),
  );

  let createdOrUpdated = 0;
  for (const item of DEMO_STAFF) {
    const linkedMembershipId = item.email
      ? (membershipByEmail.get(item.email.toLowerCase()) ?? null)
      : null;

    await prisma.staffMember.upsert({
      where: {
        institutionId_employeeCode: {
          institutionId: inst.id,
          employeeCode: item.employeeCode,
        },
      },
      create: {
        institutionId: inst.id,
        membershipId: linkedMembershipId,
        employeeCode: item.employeeCode,
        name: item.name,
        nameBn: item.nameBn,
        category: item.category,
        designation: item.designation,
        designationBn: item.designationBn,
        phone: item.phone,
        email: item.email ?? null,
        joiningDate: new Date(`${item.joiningDate}T00:00:00.000Z`),
        monthlySalary: item.monthlySalary,
        status: "ACTIVE",
        note: item.note ?? null,
      },
      update: {
        membershipId: linkedMembershipId,
        name: item.name,
        nameBn: item.nameBn,
        category: item.category,
        designation: item.designation,
        designationBn: item.designationBn,
        phone: item.phone,
        email: item.email ?? null,
        joiningDate: new Date(`${item.joiningDate}T00:00:00.000Z`),
        monthlySalary: item.monthlySalary,
        status: "ACTIVE",
        note: item.note ?? null,
        deletedAt: null,
      },
    });
    createdOrUpdated += 1;
  }

  console.log(
    `Seeded ${createdOrUpdated} demo staff members for ${inst.name} (${inst.code}).`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
