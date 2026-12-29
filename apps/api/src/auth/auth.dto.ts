import { Transform } from 'class-transformer';
import { normalizeEmail } from '../text-compat';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

function normalizeEmailInput(value: unknown): string {
  return typeof value === 'string' ? normalizeEmail(value) : '';
}

export class EmailPasswordDto {
  @Transform(({ value }) => normalizeEmailInput(value))
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;
}

export class LoginDto {
  @Transform(({ value }) => normalizeEmailInput(value))
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @Matches(/^\d{6}$/)
  mfaCode?: string;
}

export class EmailDto {
  @Transform(({ value }) => normalizeEmailInput(value))
  @IsEmail()
  @MaxLength(320)
  email!: string;
}

export class EmailChangeDto extends EmailDto {
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;
}

export class TokenDto {
  @IsString()
  @Length(32, 256)
  token!: string;
}

export class ResetPasswordDto extends TokenDto {
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;
}

export class MfaCodeDto {
  @Matches(/^\d{6}$/)
  code!: string;
}
