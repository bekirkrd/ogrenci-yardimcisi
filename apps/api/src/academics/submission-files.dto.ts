import { Transform, type TransformFnParams, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  SUBMISSION_FILE_TYPES,
  type SubmissionFileMimeType,
} from './submission-file-policy';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class SubmissionUploadFileDto {
  @Transform(({ value }: TransformFnParams) => trimString(value))
  @IsString()
  @MaxLength(180)
  originalName!: string;

  @IsIn(Object.values(SUBMISSION_FILE_TYPES))
  contentType!: SubmissionFileMimeType;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes!: number;
}

export class CreateFileSubmissionDto {
  @IsOptional()
  @Transform(({ value }: TransformFnParams) => trimString(value))
  @IsString()
  @MaxLength(10000)
  description?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => SubmissionUploadFileDto)
  files!: SubmissionUploadFileDto[];
}
