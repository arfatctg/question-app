"use client";

import * as React from "react";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  GPA_SCALE,
  type GpaScaleBand,
  type StudentResultSummary,
} from "@/lib/results";
import {
  TRANSCRIPT_LABELS,
  type TranscriptLang,
} from "@/lib/transcript-labels";

export type { TranscriptLang };
export { TRANSCRIPT_LABELS };

export interface TranscriptStudentExtra {
  fatherName?: string | null;
  motherName?: string | null;
}

export function TranscriptCard({
  institution,
  exam,
  classNameLabel,
  summary,
  studentExtra,
  highestBySubject,
  gpaScale = GPA_SCALE,
  lang = "bn",
  compact = false,
}: {
  institution: {
    name: string;
    nameBn: string | null;
    address: string | null;
    principalName: string | null;
    logoUrl?: string | null;
  };
  exam: {
    name: string;
    nameBn?: string | null;
    academicYear: string;
  };
  classNameLabel: string;
  summary: StudentResultSummary;
  studentExtra?: TranscriptStudentExtra;
  highestBySubject: Record<string, number>;
  gpaScale?: GpaScaleBand[];
  lang?: TranscriptLang;
  compact?: boolean;
}) {
  const L = TRANSCRIPT_LABELS[lang];
  const n = (v: string | number) =>
    lang === "bn" ? toBengaliDigits(v) : String(v);

  const instName =
    lang === "bn" ? institution.nameBn || institution.name : institution.name;
  const examTitle =
    lang === "bn" ? exam.nameBn || exam.name : exam.name;
  const studentDisplayName =
    lang === "bn" ? summary.nameBn || summary.name : summary.name;

  const sortedScale = [...gpaScale].sort((a, b) => b.minPct - a.minPct);

  const remarkLine =
    lang === "bn"
      ? summary.passed
        ? `জিপিএ ${n(summary.gpa.toFixed(2))} (${summary.grade}) পেয়ে উত্তীর্ণ${
            summary.meritPosition != null
              ? `, মেধাস্থান ${n(summary.meritPosition)}`
              : ""
          }।`
        : `${n(summary.failedSubjects)}টি বিষয়ে অকৃতকার্য।`
      : summary.passed
        ? `Passed with GPA ${summary.gpa.toFixed(2)} (${summary.grade})${
            summary.meritPosition != null
              ? `, Merit Position #${summary.meritPosition}`
              : ""
          }.`
        : `Failed in ${summary.failedSubjects} subject(s).`;

  return (
    <div
      className={`border-2 border-[#7b7d5e] bg-white p-1 text-black break-inside-avoid ${
        lang === "bn" ? "font-bengali" : ""
      }`}
    >
      <div
        className={`relative overflow-hidden border border-[#c9cbb4] ${
          compact ? "p-2.5 text-[9.5px]" : "p-4 text-xs"
        }`}
      >
        {/* Centered Watermark */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center opacity-[0.08]"
        >
          {institution.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={institution.logoUrl}
              alt=""
              className={
                compact
                  ? "size-44 object-contain grayscale"
                  : "size-72 sm:size-80 object-contain grayscale"
              }
            />
          ) : (
            <span
              className={`-rotate-12 text-center font-bold tracking-wide text-neutral-700 select-none ${
                compact ? "text-3xl" : "text-5xl"
              }`}
            >
              {instName}
            </span>
          )}
        </div>
        {/* Header */}
        <div className="flex flex-col items-center border-b-2 border-double border-neutral-400 pb-2 text-center">
          <div className="flex items-center justify-center gap-3">
            {institution.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={institution.logoUrl}
                alt=""
                className={
                  compact
                    ? "size-9 object-contain"
                    : "size-12 object-contain"
                }
              />
            ) : null}
            <div>
              <h2
                className={`font-bold tracking-tight ${
                  compact ? "text-sm" : "text-lg"
                }`}
              >
                {instName}
              </h2>
              {institution.address ? (
                <p
                  className={`text-neutral-600 ${
                    compact ? "text-[9px]" : "text-[11px]"
                  }`}
                >
                  {institution.address}
                </p>
              ) : null}
            </div>
          </div>

          <div
            className={`mt-2 inline-block rounded-full bg-neutral-800 font-semibold text-white ${
              compact ? "px-3 py-0.5 text-[9.5px]" : "px-4 py-1 text-xs"
            }`}
          >
            {L.transcript}
          </div>
          <p
            className={`mt-1 font-semibold text-neutral-800 ${
              compact ? "text-[10px]" : "text-xs"
            }`}
          >
            {examTitle} · {n(exam.academicYear)}
          </p>
        </div>

        {/* Student Info Grid */}
        <table
          className={`mt-2.5 w-full border-collapse border border-neutral-300 ${
            compact ? "text-[9px]" : "text-[11px]"
          }`}
        >
          <tbody>
            <tr>
              <td className="w-[18%] border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                {L.studentName}
              </td>
              <td className="w-[34%] border border-neutral-300 px-2 py-1 font-semibold">
                {studentDisplayName}
              </td>
              <td className="w-[18%] border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                {L.studentId}
              </td>
              <td className="w-[30%] border border-neutral-300 px-2 py-1 font-mono font-medium">
                {n(summary.studentCode)}
              </td>
            </tr>
            <tr>
              <td className="border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                {L.fatherName}
              </td>
              <td className="border border-neutral-300 px-2 py-1">
                {studentExtra?.fatherName || "—"}
              </td>
              <td className="border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                {L.className}
              </td>
              <td className="border border-neutral-300 px-2 py-1 font-medium">
                {classNameLabel}
              </td>
            </tr>
            <tr>
              <td className="border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                {L.motherName}
              </td>
              <td className="border border-neutral-300 px-2 py-1">
                {studentExtra?.motherName || "—"}
              </td>
              <td className="border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                {L.section} / {L.rollNo}
              </td>
              <td className="border border-neutral-300 px-2 py-1 font-semibold">
                {summary.section ? `${summary.section} · ` : ""}
                {n(summary.rollNumber)}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Subject Marks Table */}
        <div className="mt-2.5">

          <table
            className={`relative z-10 w-full border-collapse border border-neutral-300 ${
              compact ? "text-[8.5px]" : "text-[11px]"
            }`}
          >
            <thead>
              <tr className="bg-neutral-100 text-neutral-700">
                <th className="border border-neutral-300 px-1.5 py-1 text-center">
                  {L.sl}
                </th>
                <th className="border border-neutral-300 px-2 py-1 text-left">
                  {L.subject}
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-center">
                  {L.fullMarks}
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-center">
                  {L.cq}
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-center">
                  {L.mcq}
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-center">
                  {L.practical}
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-center">
                  {L.total}
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-center">
                  {L.highest}
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-center">
                  {L.letterGrade}
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-center">
                  {L.gradePoint}
                </th>
                <th className="border border-neutral-300 px-2 py-1 text-center">
                  {L.gpa}
                </th>
              </tr>
            </thead>
            <tbody>
              {summary.subjects.map((sub, idx) => {
                const highest = highestBySubject[sub.subjectId];
                const subName =
                  lang === "bn"
                    ? sub.subjectNameBn || sub.subjectName
                    : sub.subjectName;
                return (
                  <tr key={sub.subjectId}>
                    <td className="border border-neutral-300 px-1.5 py-1 text-center tabular-nums">
                      {n(idx + 1)}
                    </td>
                    <td className="border border-neutral-300 px-2 py-1">
                      <span className="font-medium">{subName}</span>
                      {sub.isOptional ? (
                        <span className="ml-1.5 rounded border border-neutral-300 bg-neutral-100 px-1 py-0.2 text-[8.5px] text-neutral-700">
                          {L.optionalBadge}
                        </span>
                      ) : null}
                    </td>
                    <td className="border border-neutral-300 px-1.5 py-1 text-center tabular-nums">
                      {n(sub.fullMarks)}
                    </td>
                    <td className="border border-neutral-300 px-1.5 py-1 text-center tabular-nums">
                      {sub.cqMarks != null ? n(sub.cqMarks) : "—"}
                    </td>
                    <td className="border border-neutral-300 px-1.5 py-1 text-center tabular-nums">
                      {sub.mcqMarks != null ? n(sub.mcqMarks) : "—"}
                    </td>
                    <td className="border border-neutral-300 px-1.5 py-1 text-center tabular-nums">
                      {sub.practicalMarks != null ? n(sub.practicalMarks) : "—"}
                    </td>
                    <td className="border border-neutral-300 px-1.5 py-1 text-center font-semibold tabular-nums">
                      {sub.isAbsent ? L.absent : n(sub.obtainedMarks)}
                    </td>
                    <td className="border border-neutral-300 px-1.5 py-1 text-center text-neutral-600 tabular-nums">
                      {highest !== undefined ? n(highest) : "—"}
                    </td>
                    <td
                      className={`border border-neutral-300 px-1.5 py-1 text-center font-semibold ${
                        sub.passed ? "" : "text-red-700"
                      }`}
                    >
                      {sub.grade}
                    </td>
                    <td className="border border-neutral-300 px-1.5 py-1 text-center tabular-nums">
                      {n(sub.gpa.toFixed(2))}
                    </td>
                    {idx === 0 ? (
                      <td
                        rowSpan={summary.subjects.length}
                        className="border border-neutral-300 bg-neutral-50/70 px-2 py-1 text-center align-middle"
                      >
                        <div
                          className={`font-bold tabular-nums ${
                            compact ? "text-xs" : "text-base"
                          }`}
                        >
                          {n(summary.gpa.toFixed(2))}
                        </div>
                        <div
                          className={`font-semibold ${
                            summary.passed ? "text-neutral-800" : "text-red-700"
                          }`}
                        >
                          {summary.grade}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Summary Strip */}
        <div
          className={`mt-2.5 grid grid-cols-6 border border-neutral-300 bg-neutral-50/60 text-center ${
            compact ? "text-[8.5px]" : "text-[11px]"
          }`}
        >
          <div className="border-r border-neutral-300 px-1.5 py-1.5">
            <div className="text-[9px] text-neutral-600">{L.totalMarks}</div>
            <div className="font-bold tabular-nums">
              {n(summary.totalObtained)} / {n(summary.totalFullMarks)}
            </div>
          </div>
          <div className="border-r border-neutral-300 px-1.5 py-1.5">
            <div className="text-[9px] text-neutral-600">{L.gpa}</div>
            <div className="font-bold tabular-nums">
              {n(summary.gpa.toFixed(2))}
            </div>
          </div>
          <div className="border-r border-neutral-300 px-1.5 py-1.5">
            <div className="text-[9px] text-neutral-600">{L.letterGrade}</div>
            <div className="font-bold">{summary.grade}</div>
          </div>
          <div className="border-r border-neutral-300 px-1.5 py-1.5">
            <div className="text-[9px] text-neutral-600">{L.gpaWithout4th}</div>
            <div className="font-bold tabular-nums">
              {n(summary.gpaWithoutOptional.toFixed(2))}
            </div>
          </div>
          <div className="border-r border-neutral-300 px-1.5 py-1.5">
            <div className="text-[9px] text-neutral-600">{L.result}</div>
            <div
              className={`font-bold ${
                summary.passed ? "text-emerald-700" : "text-red-700"
              }`}
            >
              {summary.passed ? L.passed : L.failed}
            </div>
          </div>
          <div className="px-1.5 py-1.5">
            <div className="text-[9px] text-neutral-600">{L.merit}</div>
            <div className="font-bold tabular-nums">
              {summary.meritPosition != null ? n(summary.meritPosition) : "—"}
            </div>
          </div>
        </div>

        {/* Remarks + Compact GPA Scale */}
        <div
          className={`mt-2.5 grid gap-2.5 ${
            compact ? "grid-cols-1" : "sm:grid-cols-[1fr_1.2fr]"
          }`}
        >
          <div className="rounded border border-neutral-300 p-2">
            <div className="text-[10px] font-semibold text-neutral-700">
              {L.remarks}
            </div>
            <p className="mt-0.5 text-[10.5px] font-medium">{remarkLine}</p>
            <p className="mt-1 text-[9px] text-neutral-500">{L.highestNote}</p>
          </div>

          <div className="overflow-hidden rounded border border-neutral-300">
            <table className="w-full border-collapse text-center text-[9.5px]">
              <tbody>
                <tr className="border-b border-neutral-300 bg-neutral-50">
                  <th className="border-r border-neutral-300 px-1.5 py-1 text-left font-medium text-neutral-600">
                    {L.marksPct}
                  </th>
                  {sortedScale.map((b, i) => {
                    const max =
                      i === 0 ? 100 : Math.max(b.minPct, sortedScale[i - 1].minPct - 1);
                    return (
                      <td
                        key={`${i}-${b.grade}`}
                        className="border-r border-neutral-300 px-1 py-1 tabular-nums last:border-r-0"
                      >
                        {n(b.minPct)}–{n(max)}
                      </td>
                    );
                  })}
                </tr>
                <tr className="border-b border-neutral-300">
                  <th className="border-r border-neutral-300 bg-neutral-50 px-1.5 py-1 text-left font-medium text-neutral-600">
                    {L.letterGrade}
                  </th>
                  {sortedScale.map((b, i) => (
                    <td
                      key={`${i}-${b.grade}`}
                      className="border-r border-neutral-300 px-1 py-1 font-semibold last:border-r-0"
                    >
                      {b.grade}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th className="border-r border-neutral-300 bg-neutral-50 px-1.5 py-1 text-left font-medium text-neutral-600">
                    {L.gradePoint}
                  </th>
                  {sortedScale.map((b, i) => (
                    <td
                      key={`${i}-${b.grade}`}
                      className="border-r border-neutral-300 px-1 py-1 tabular-nums last:border-r-0"
                    >
                      {n(b.gpa.toFixed(2))}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Signatures */}
        <div
          className={`flex justify-between gap-4 ${
            compact ? "mt-6 text-[9px]" : "mt-10 text-[11px]"
          }`}
        >
          <span className="border-t border-neutral-600 px-3 pt-1">
            {L.classTeacher}
          </span>
          <span className="border-t border-neutral-600 px-3 pt-1">
            {L.guardian}
          </span>
          <span className="border-t border-neutral-600 px-3 pt-1">
            {institution.principalName || L.principal}
          </span>
        </div>
      </div>
    </div>
  );
}
