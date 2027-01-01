import type { AttendanceStatus } from "@/lib/api";

export interface QueuedMark {
  owner: string; // session.owner() of the teacher who made the mark
  classId: string;
  date: string; // YYYY-MM-DD
  studentId: string;
  status: AttendanceStatus;
  idempotencyKey: string;
  queuedAt: number; // epoch ms
}
