import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";
import { TenantContext } from "../../core/tenant/tenant.context";
import type { RequestUser } from "../../core/auth/current-user.decorator";
import { computeSubjectResult } from "./score.util";
import { SaveScoresDto } from "./dto/assessment.dto";
import { resolveAssessmentTypes, resolveGradeBoundaries } from "./format-resolution";

@Injectable()
export class ScoresService {
  constructor(private prisma: PrismaService) {}

  private async assertContext(schoolId: string, classId: string, subjectId: string, termId: string) {
    const [klass, subject, term] = await Promise.all([
      this.prisma.class.findFirst({ where: { id: classId, schoolId } }),
      this.prisma.subject.findFirst({ where: { id: subjectId, schoolId } }),
      this.prisma.term.findFirst({ where: { id: termId, schoolId } }),
    ]);
    if (!klass) throw new NotFoundException("Class not found in this school.");
    if (!subject) throw new NotFoundException("Subject not found in this school.");
    if (!term) throw new NotFoundException("Term not found in this school.");
  }

  async getGradebook(classId: string, subjectId: string, termId: string) {
    const schoolId = TenantContext.schoolIdOrThrow();
    await this.assertContext(schoolId, classId, subjectId, termId);

    const klass = await this.prisma.class.findFirst({ where: { id: classId, schoolId }, select: { classLevelId: true } });
    const classLevelId = klass!.classLevelId;

    const [assessmentTypes, gradeBoundaries, enrollments] = await Promise.all([
      resolveAssessmentTypes(this.prisma, schoolId, classLevelId),
      resolveGradeBoundaries(this.prisma, schoolId, classLevelId),
      this.prisma.enrollment.findMany({
        where: { classId, termId },
        include: { student: { select: { id: true, firstName: true, lastName: true } } },
      }),
    ]);
    const typeIds = assessmentTypes.map((t) => t.id);
    const studentIds = enrollments.map((e) => e.studentId);
    const rows = await this.prisma.score.findMany({
      where: { schoolId, subjectId, termId, studentId: { in: studentIds } },
    });
    const byStudent = new Map<string, { assessmentTypeId: string; value: number }[]>();
    for (const r of rows) {
      const arr = byStudent.get(r.studentId) ?? [];
      arr.push({ assessmentTypeId: r.assessmentTypeId, value: r.value });
      byStudent.set(r.studentId, arr);
    }

    const students = enrollments.map((e) => {
      const cells = byStudent.get(e.studentId) ?? [];
      const result = computeSubjectResult(cells, typeIds, gradeBoundaries);
      const scoreMap: Record<string, number> = {};
      for (const c of cells) scoreMap[c.assessmentTypeId] = c.value;
      return {
        studentId: e.studentId,
        firstName: e.student.firstName,
        lastName: e.student.lastName,
        scores: scoreMap,
        ...result,
      };
    });

    return { assessmentTypes, gradeBoundaries, students };
  }

  /** Every gradebook the teacher is assigned this term, in one request, to save for offline use. */
  async getMyGradebooks(user: RequestUser) {
    const schoolId = TenantContext.schoolIdOrThrow();
    const [term, staffId] = await Promise.all([
      this.prisma.term.findFirst({ where: { schoolId, isCurrent: true } }),
      this.staffIdOf(user, schoolId),
    ]);
    if (!term || !staffId) return [];
    const assignments = await this.prisma.subjectAssignment.findMany({
      where: { schoolId, staffId, academicYearId: term.academicYearId },
    });
    const books = [];
    for (const { classId, subjectId } of assignments) {
      books.push({ classId, subjectId, termId: term.id, gradebook: await this.getGradebook(classId, subjectId, term.id) });
    }
    return books;
  }

  private async staffIdOf(user: RequestUser, schoolId: string): Promise<string | null> {
    if (user.identityType === "STAFF") return user.identityId ?? null;
    if (!user.personId) return null;
    const person = await this.prisma.person.findUnique({ where: { id: user.personId }, select: { email: true } });
    if (!person?.email) return null;
    const staff = await this.prisma.staff.findFirst({ where: { schoolId, email: person.email }, select: { id: true } });
    return staff?.id ?? null;
  }

  async saveScores(dto: SaveScoresDto, recordedBy: string) {
    const schoolId = TenantContext.schoolIdOrThrow();
    await this.assertContext(schoolId, dto.classId, dto.subjectId, dto.termId);
    const released = await this.prisma.release.findFirst({ where: { classId: dto.classId, termId: dto.termId, schoolId } });
    if (released) {
      throw new ConflictException("Results released for this class/term; correction required.");
    }

    const klassForSave = await this.prisma.class.findFirst({ where: { id: dto.classId, schoolId }, select: { classLevelId: true } });
    const types = await resolveAssessmentTypes(this.prisma, schoolId, klassForSave!.classLevelId);
    const maxById = new Map(types.map((t) => [t.id, t.maxScore]));
    const enrolled = new Set(
      (
        await this.prisma.enrollment.findMany({
          where: { classId: dto.classId, termId: dto.termId },
          select: { studentId: true },
        })
      ).map((e) => e.studentId),
    );

    for (const s of dto.scores) {
      const max = maxById.get(s.assessmentTypeId);
      if (max === undefined) throw new NotFoundException(`Unknown assessment type ${s.assessmentTypeId}.`);
      if (s.value !== null && (s.value < 0 || s.value > max)) {
        throw new BadRequestException(`Score ${s.value} exceeds max ${max} for this component.`);
      }
      if (!enrolled.has(s.studentId)) {
        throw new NotFoundException(`Student ${s.studentId} is not enrolled in this class/term.`);
      }
    }

    const existing = await this.prisma.score.findMany({
      where: { schoolId, subjectId: dto.subjectId, termId: dto.termId, studentId: { in: dto.scores.map((s) => s.studentId) } },
    });
    const currentByCell = new Map(existing.map((r) => [`${r.studentId}|${r.assessmentTypeId}`, r.value]));

    let saved = 0;
    const conflicts: { studentId: string; assessmentTypeId: string; current: number | null }[] = [];
    for (const s of dto.scores) {
      const { studentId, assessmentTypeId } = s;
      const current = currentByCell.get(`${studentId}|${assessmentTypeId}`) ?? null;
      if (s.base !== undefined && current !== s.base && current !== s.value) {
        conflicts.push({ studentId, assessmentTypeId, current });
        continue;
      }
      if (s.value === null) {
        await this.prisma.score.deleteMany({
          where: { schoolId, studentId, assessmentTypeId, subjectId: dto.subjectId, termId: dto.termId },
        });
        saved++;
        continue;
      }
      await this.prisma.score.upsert({
        where: {
          studentId_subjectId_assessmentTypeId_termId: {
            studentId: s.studentId,
            subjectId: dto.subjectId,
            assessmentTypeId: s.assessmentTypeId,
            termId: dto.termId,
          },
        },
        create: {
          schoolId,
          studentId: s.studentId,
          subjectId: dto.subjectId,
          classId: dto.classId,
          assessmentTypeId: s.assessmentTypeId,
          termId: dto.termId,
          value: s.value,
          recordedBy,
        },
        update: { value: s.value, classId: dto.classId, recordedBy },
      });
      saved++;
    }
    return { saved, conflicts };
  }
}
