export const STAFF_CATEGORIES = [
  "ADMINISTRATION",
  "TEACHER",
  "ACCOUNTANT",
  "OFFICE_STAFF",
  "LIBRARIAN",
  "LAB_ASSISTANT",
  "PEON",
  "SECURITY",
  "CLEANER",
  "DRIVER",
  "OTHER",
] as const;

export type StaffCategoryValue = (typeof STAFF_CATEGORIES)[number];

export const STAFF_STATUSES = ["ACTIVE", "ON_LEAVE", "INACTIVE"] as const;

export type StaffStatusValue = (typeof STAFF_STATUSES)[number];

export const STAFF_CATEGORY_META: Record<
  StaffCategoryValue,
  {
    labelEn: string;
    labelBn: string;
    defaultDesignationEn: string;
    defaultDesignationBn: string;
    badgeClass: string;
  }
> = {
  ADMINISTRATION: {
    labelEn: "Administration",
    labelBn: "প্রশাসন",
    defaultDesignationEn: "Principal / Admin",
    defaultDesignationBn: "প্রধান শিক্ষক / প্রশাসক",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200/80",
  },
  TEACHER: {
    labelEn: "Teacher",
    labelBn: "শিক্ষক",
    defaultDesignationEn: "Assistant Teacher",
    defaultDesignationBn: "সহকারী শিক্ষক",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  },
  ACCOUNTANT: {
    labelEn: "Accountant",
    labelBn: "হিসাবরক্ষক",
    defaultDesignationEn: "Accounts Officer",
    defaultDesignationBn: "হিসাবরক্ষক",
    badgeClass: "bg-teal-50 text-teal-700 border-teal-200/80",
  },
  OFFICE_STAFF: {
    labelEn: "Office Staff",
    labelBn: "অফিস সহকারী",
    defaultDesignationEn: "Office Assistant",
    defaultDesignationBn: "অফিস সহকারী",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200/80",
  },
  LIBRARIAN: {
    labelEn: "Librarian",
    labelBn: "গ্রন্থাগারিক",
    defaultDesignationEn: "Librarian",
    defaultDesignationBn: "গ্রন্থাগারিক",
    badgeClass: "bg-violet-50 text-violet-700 border-violet-200/80",
  },
  LAB_ASSISTANT: {
    labelEn: "Lab Assistant",
    labelBn: "ল্যাব সহকারী",
    defaultDesignationEn: "Lab Assistant",
    defaultDesignationBn: "ল্যাব সহকারী",
    badgeClass: "bg-cyan-50 text-cyan-700 border-cyan-200/80",
  },
  PEON: {
    labelEn: "Peon / MLSS",
    labelBn: "পিয়ন / দপ্তরি",
    defaultDesignationEn: "Office Peon",
    defaultDesignationBn: "অফিস পিয়ন",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200/80",
  },
  SECURITY: {
    labelEn: "Security Guard",
    labelBn: "নিরাপত্তা প্রহরী",
    defaultDesignationEn: "Security Guard",
    defaultDesignationBn: "নিরাপত্তা প্রহরী",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200/80",
  },
  CLEANER: {
    labelEn: "Cleaner / Aya",
    labelBn: "পরিচ্ছন্নতাকর্মী / আয়া",
    defaultDesignationEn: "Cleaner / Aya",
    defaultDesignationBn: "পরিচ্ছন্নতাকর্মী / আয়া",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200/80",
  },
  DRIVER: {
    labelEn: "Driver",
    labelBn: "ড্রাইভার",
    defaultDesignationEn: "School Driver",
    defaultDesignationBn: "ড্রাইভার",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200/80",
  },
  OTHER: {
    labelEn: "Other Staff",
    labelBn: "অন্যান্য কর্মচারী",
    defaultDesignationEn: "Support Staff",
    defaultDesignationBn: "সহায়ক কর্মী",
    badgeClass: "bg-neutral-100 text-neutral-700 border-neutral-200/80",
  },
};

export type StaffMemberItem = {
  id: string;
  membershipId: string | null;
  membershipRoleName: string | null;
  employeeCode: string;
  name: string;
  nameBn: string | null;
  category: StaffCategoryValue;
  designation: string | null;
  designationBn: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  joiningDate: string | null;
  monthlySalary: number | null;
  status: StaffStatusValue;
  note: string | null;
};
