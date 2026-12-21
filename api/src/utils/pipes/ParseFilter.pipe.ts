import { isWebMode } from 'config/mode';

import {
  PipeTransform,
  BadRequestException,
  ArgumentMetadata,
} from '@nestjs/common';

export class ParseFilterPipe implements PipeTransform {
  private escapeLikeWildcards(value: string): string {
    return value.replace(/[\\%_]/g, (char) => `\\${char}`);
  }

  parseAndValidate(value: unknown, metadata: ArgumentMetadata) {
    if (typeof value !== 'string')
      throw new BadRequestException(
        `${metadata.data ?? '-'}: Given item must be a string.`,
      );

    return value;
  }

  transform(value: any, metadata: ArgumentMetadata) {
    if (value === undefined) return;

    const filter = this.parseAndValidate(value, metadata);
    if (isWebMode()) {
      if (filter.length > 512 || filter.includes('\0')) {
        throw new BadRequestException('Invalid search filter');
      }

      // Échapper les caractères SQL fournis avant de convertir uniquement
      // les jokers explicites aux extrémités du filtre.
      return this.escapeLikeWildcards(filter).replace(/^\*|\*$/g, '%');
    }

    const parsedValue = [...filter];

    if (parsedValue.length > 0) {
      if (parsedValue[0] === '*') parsedValue[0] = '%';

      const lastIndex = parsedValue.length - 1;
      if (parsedValue[lastIndex] === '*') parsedValue[lastIndex] = '%';
    }

    const joined = parsedValue.join('');
    if (joined === '%') {
      return joined;
    }

    return this.escapeLikeWildcards(joined);
  }
}
