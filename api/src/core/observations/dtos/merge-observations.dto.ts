import { IsEntityId } from './is-entity-id';
import { isWebMode } from 'config/mode';
import { Type } from 'class-transformer';
import { IsNotEmpty, IsString, IsOptional } from 'class-validator';

export class MergeObservationsDto {
  @IsNotEmpty()
  @IsEntityId()
  @Type(() => (isWebMode() ? Object : Number))
  sourceObservationId1!: number;

  @IsNotEmpty()
  @IsEntityId()
  @Type(() => (isWebMode() ? Object : Number))
  sourceObservationId2!: number;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsOptional()
  description?: string;
}
