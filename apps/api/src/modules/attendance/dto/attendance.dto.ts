import {
  IsString,
  IsNotEmpty,
  IsISO8601,
  IsArray,
  IsOptional,
  IsIn,
  IsInt,
  Min,
  ValidateNested,
  ArrayMaxSize,
} from "class-validator";
import { Type } from "class-transformer";

export const ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "LATE", "EXCUSED"] as const;
export type AttendanceStatusValue = (typeof ATTENDANCE_STATUSES)[number];

export class AttendanceRecordItemDto {
  @IsString()
  @IsNotEmpty()
  studentId!: string;

  @IsIn(ATTENDANCE_STATUSES)
  status!: AttendanceStatusValue;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  /** How long before sending the mark was made. An age, not a time, so a wrong phone clock does not matter. */
  @IsOptional()
  @IsInt()
  @Min(0)
  markedAgoMs?: number;
}

export class MarkAttendanceDto {
  @IsString()
  @IsNotEmpty()
  classId!: string;

  @IsISO8601()
  date!: string;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AttendanceRecordItemDto)
  records!: AttendanceRecordItemDto[];
}
