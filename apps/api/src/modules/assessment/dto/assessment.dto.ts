import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";

export class AssessmentTypeItemDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsInt()
  @Min(1)
  @Max(100)
  maxScore!: number;

  @IsInt()
  @Min(0)
  order!: number;
}

export class CreateAssessmentTypeDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsInt()
  @Min(1)
  @Max(100)
  maxScore!: number;

  @IsInt()
  @Min(0)
  order!: number;

  @IsOptional()
  @IsString()
  classLevelId?: string;
}

export class ApplyAssessmentFormatsDto {
  @IsOptional()
  @IsString()
  sourceClassLevelId!: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  targetClassLevelIds!: string[];
}

export class ReplaceAssessmentTypesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AssessmentTypeItemDto)
  types!: AssessmentTypeItemDto[];
}

export class GradeBoundaryItemDto {
  @IsString()
  @IsNotEmpty()
  grade!: string;

  @IsInt()
  @Min(0)
  @Max(100)
  minScore!: number;

  @IsString()
  @IsNotEmpty()
  remark!: string;

  @IsInt()
  @Min(0)
  order!: number;
}

export class ReplaceGradeBoundariesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => GradeBoundaryItemDto)
  boundaries!: GradeBoundaryItemDto[];
}

export class ApplyTemplateDto {
  @IsIn(["WAEC", "NECO"])
  template!: "WAEC" | "NECO";
}

export class CreateGradeBoundaryDto {
  @IsString()
  @IsNotEmpty()
  grade!: string;

  @IsInt()
  @Min(0)
  @Max(100)
  minScore!: number;

  @IsString()
  @IsNotEmpty()
  remark!: string;

  @IsInt()
  @Min(0)
  order!: number;

  @IsOptional()
  @IsString()
  classLevelId?: string;
}

export class CreateSubjectAssignmentDto {
  @IsString()
  @IsNotEmpty()
  subjectId!: string;

  @IsString()
  @IsNotEmpty()
  classId!: string;

  @IsString()
  @IsNotEmpty()
  staffId!: string;

  @IsString()
  @IsNotEmpty()
  academicYearId!: string;
}

export class UpdateSubjectAssignmentDto {
  @IsString()
  @IsNotEmpty()
  staffId!: string;
}

export class ScoreItemDto {
  @IsString()
  @IsNotEmpty()
  studentId!: string;

  @IsString()
  @IsNotEmpty()
  assessmentTypeId!: string;

  /** null clears the score. */
  @ValidateIf((o: ScoreItemDto) => o.value !== null)
  @IsInt()
  @Min(0)
  value!: number | null;

  /** The score the teacher last saw (null = blank). When sent, a score changed since is not overwritten. */
  @IsOptional()
  @IsInt()
  base?: number | null;
}

export class SaveScoresDto {
  @IsString()
  @IsNotEmpty()
  classId!: string;

  @IsString()
  @IsNotEmpty()
  subjectId!: string;

  @IsString()
  @IsNotEmpty()
  termId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScoreItemDto)
  scores!: ScoreItemDto[];
}

export class CorrectScoreDto {
  @IsString() @IsNotEmpty() classId!: string;
  @IsString() @IsNotEmpty() termId!: string;
  @IsString() @IsNotEmpty() studentId!: string;
  @IsString() @IsNotEmpty() subjectId!: string;
  @IsString() @IsNotEmpty() assessmentTypeId!: string;
  @IsInt() @Min(0) newValue!: number;
  @IsString() @IsNotEmpty() reason!: string;
  @IsOptional() @IsString() otpCode?: string;
}

export class CorrectionConfigDto {
  @IsBoolean() requireCorrectionOtp!: boolean;
}
