import {
  ArgumentMetadata,
  BadRequestException,
  PipeTransform,
} from '@nestjs/common';

export function webInteger(value: unknown, min: number, max: number): number {
  if (
    typeof value !== 'string' ||
    !/^(?:0|[1-9][0-9]{0,9})$/.test(value) ||
    Number(value) < min ||
    Number(value) > max
  ) {
    throw new BadRequestException('Invalid integer parameter');
  }
  return Number(value);
}

/** Les identifiants PostgreSQL de l'API sont des entiers positifs sur 32 bits.
 * Contrôler le texte d'origine avant la conversion du ValidationPipe de Nest. */
export class WebNumberPipe implements PipeTransform {
  transform(value: unknown, { type, metatype, data }: ArgumentMetadata) {
    if (
      (type === 'param' || type === 'query') &&
      metatype === Number &&
      (data === 'id' || data?.endsWith('Id'))
    ) {
      webInteger(value, 1, 2147483647);
    }
    return value;
  }
}
