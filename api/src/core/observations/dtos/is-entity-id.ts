import { ValidateBy } from 'class-validator';
import { isWebMode } from 'config/mode';

// The desktop accepts SQLite numeric IDs. PostgreSQL SERIAL is a positive
// 32-bit integer, so reject out-of-range references before reaching SQL.
export function IsEntityId(each = false): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isEntityId',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'number' &&
          Number.isFinite(value) &&
          (!isWebMode() ||
            (Number.isInteger(value) && value > 0 && value <= 2147483647)),
        defaultMessage: () => '$property must be a valid ID',
      },
    },
    { each },
  );
}
