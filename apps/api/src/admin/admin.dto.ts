import { UserRole } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class AdminPage {
  @IsOptional() @IsUUID() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
export class UserSearch extends AdminPage {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(3, 100)
  @Matches(/^[^%\\\p{Cc}]+$/u)
  term!: string;
}
export class ChangeUser {
  @IsEnum(UserRole) role!: UserRole;
  @IsIn(['ACTIVE', 'SUSPENDED']) status!: 'ACTIVE' | 'SUSPENDED';
  @IsEnum(UserRole) previousRole!: UserRole;
  @IsIn(['ACTIVE', 'SUSPENDED']) previousStatus!: 'ACTIVE' | 'SUSPENDED';
}
export class ConfirmAdmin {
  @IsString() @Length(1, 128) password!: string;
}
export class AssignAgent {
  @IsUUID() agentId!: string;
}
