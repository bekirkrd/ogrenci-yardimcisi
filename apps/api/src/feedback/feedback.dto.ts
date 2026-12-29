import { FeedbackCategory, FeedbackKind, FeedbackStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

const plain = /^(?:[^\p{Cc}<>\u202a-\u202e\u2066-\u2069]|[\t\r\n])+$/u;
function normalize({ value }: { value: unknown }) {
  return typeof value === 'string' ? value.normalize('NFKC').trim() : value;
}
export class CreateFeedbackDto {
  @IsEnum(FeedbackKind) kind!: FeedbackKind;
  @IsEnum(FeedbackCategory) category!: FeedbackCategory;
  @IsBoolean() shareName = false;
  @Transform(normalize)
  @IsString()
  @Length(1, 3000)
  @Matches(plain)
  text!: string;
}
export class FeedbackNoteDto {
  @Transform(normalize)
  @IsString()
  @Length(1, 1500)
  @Matches(plain)
  text!: string;
}
export class FeedbackRatingDto {
  @IsInt() @Min(1) @Max(5) rating!: number;
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(normalize)
  @IsString()
  @Length(1, 500)
  @Matches(plain)
  comment?: string;
}
export class FeedbackReviewDto {
  @IsEnum(FeedbackStatus) status!: FeedbackStatus;
  @IsEnum(FeedbackCategory) category!: FeedbackCategory;
  @IsEnum(FeedbackStatus) previousStatus!: FeedbackStatus;
  @IsEnum(FeedbackCategory) previousCategory!: FeedbackCategory;
}
export class FeedbackPageDto {
  @IsOptional() @IsUUID('4') cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
export class FeedbackQueryDto extends FeedbackPageDto {
  @IsOptional() @IsEnum(FeedbackStatus) status?: FeedbackStatus;
}
