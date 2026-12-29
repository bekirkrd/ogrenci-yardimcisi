import { TicketCategory, TicketPriority, TicketState } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

function normalize(value: unknown) {
  return typeof value === 'string' ? value.normalize('NFKC').trim() : value;
}
const plain = /^(?:[^\p{Cc}<>\u202a-\u202e\u2066-\u2069]|[\t\r\n])+$/u;

export class MessageDto {
  @IsUUID('4') clientId!: string;
  @Transform(({ value }) => normalize(value))
  @IsString()
  @Length(1, 2000)
  @Matches(plain)
  text!: string;
}
export class TicketDto extends MessageDto {
  @Transform(({ value }) => normalize(value))
  @IsString()
  @Length(1, 120)
  @Matches(plain)
  subject!: string;
  @IsEnum(TicketCategory) category!: TicketCategory;
  @IsEnum(TicketPriority) priority!: TicketPriority;
}
export class PageDto {
  @IsOptional() @IsUUID() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
export class AssignmentDto {
  @IsUUID() agentId!: string;
}
export class StateDto {
  @IsEnum(TicketState) status!: TicketState;
}
export class RatingDto {
  @IsInt() @Min(1) @Max(5) rating!: number;
}
