-- AlterTable
ALTER TABLE "memberships" ADD COLUMN "canManageStaffAttendance" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "staff_attendance_sessions" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "takenById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_attendance_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_attendance_records" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT',
    "inTime" TEXT,
    "outTime" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_attendance_sessions_institutionId_date_key" ON "staff_attendance_sessions"("institutionId", "date");

-- CreateIndex
CREATE INDEX "staff_attendance_sessions_institutionId_date_idx" ON "staff_attendance_sessions"("institutionId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "staff_attendance_records_sessionId_staffId_key" ON "staff_attendance_records"("sessionId", "staffId");

-- CreateIndex
CREATE INDEX "staff_attendance_records_institutionId_date_idx" ON "staff_attendance_records"("institutionId", "date");

-- CreateIndex
CREATE INDEX "staff_attendance_records_staffId_date_idx" ON "staff_attendance_records"("staffId", "date");

-- AddForeignKey
ALTER TABLE "staff_attendance_sessions" ADD CONSTRAINT "staff_attendance_sessions_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance_sessions" ADD CONSTRAINT "staff_attendance_sessions_takenById_fkey" FOREIGN KEY ("takenById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance_sessions" ADD CONSTRAINT "staff_attendance_sessions_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance_records" ADD CONSTRAINT "staff_attendance_records_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance_records" ADD CONSTRAINT "staff_attendance_records_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "staff_attendance_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance_records" ADD CONSTRAINT "staff_attendance_records_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
