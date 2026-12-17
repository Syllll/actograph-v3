import { IsEntityId } from './is-entity-id';
import { isWebMode } from 'config/mode';
import { IsNotEmpty } from 'class-validator';
import { Type } from 'class-transformer';

export class CloneProtocolDto {
  @IsNotEmpty()
  @IsEntityId()
  @Type(() => (isWebMode() ? Object : Number))
  sourceObservationId!: number;

  @IsNotEmpty()
  @IsEntityId()
  @Type(() => (isWebMode() ? Object : Number))
  targetObservationId!: number;
}
