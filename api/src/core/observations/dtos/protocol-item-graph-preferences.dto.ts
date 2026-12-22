import {
  IsString,
  IsOptional,
  IsNumber,
  IsEnum,
  IsBoolean,
  Min,
  Max,
  ValidateIf,
} from 'class-validator';
import { BackgroundPatternEnum, DisplayModeEnum } from '@actograph/core';

export class UpdateProtocolItemGraphPreferencesDto {
  @IsString()
  @IsOptional()
  color?: string;

  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(10)
  strokeWidth?: number;

  @IsEnum(BackgroundPatternEnum)
  @IsOptional()
  backgroundPattern?: BackgroundPatternEnum;

  /** `verticalLine` : catégories ponctuelles seulement (sinon ramené à Normal). */
  @IsEnum(DisplayModeEnum)
  @IsOptional()
  displayMode?: DisplayModeEnum;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  supportCategoryId?: string | null;

  @IsBoolean()
  @IsOptional()
  visible?: boolean;

  /** Étiquette de l'observable dans sa frise (non défini = réglage global). */
  @IsBoolean()
  @IsOptional()
  showLabel?: boolean;

  /**
   * Arrière-plan ou trait vertical ciblant un groupe de catégories
   * (référence par nom).
   */
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  supportGroupName?: string | null;
}
