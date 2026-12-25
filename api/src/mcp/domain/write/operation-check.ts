/**
 * Contrôle des opérations d'un appel, avant de les appliquer.
 *
 * Le SDK valide l'envoi contre le schéma publié, où une opération est l'une de
 * plusieurs formes (`anyOf`) : pour une seule faute, il rend les défauts de
 * toutes les formes, et le vrai se perd. La liste publiée laisse donc passer
 * tout objet (`operationList`), et la forme est vérifiée ici, d'après `op`.
 */
import { quote, quoteList } from '../read/names';
import { Problem, Problems } from './problems';

/** La part de JSON Schema qu'emploient nos outils. */
interface Schema {
  type?: string | readonly string[];
  enum?: readonly unknown[];
  description?: string;
  properties?: Record<string, Schema>;
  required?: readonly string[];
  additionalProperties?: boolean;
  items?: Schema;
  anyOf?: readonly Schema[];
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
}

const MAX_PER_CALL = 200;

/**
 * Lance `INVALID_INPUT`, avec tous les défauts, ou ne fait rien. `others` :
 * défauts trouvés ailleurs dans l'envoi, joints à ceux des opérations mais sans
 * effet si elles sont bien formées : `editProtocol` les annonce alors.
 */
export function checkOperations(
  operations: readonly unknown[],
  shapes: readonly Schema[],
  others: readonly Problem[] = [],
): void {
  const byName = new Map(
    shapes.map((shape) => [shape.properties?.op?.enum?.[0], shape]),
  );
  const problems = new Problems(others);
  const check = new Check(problems);
  operations.forEach((operation, index) => {
    const at = `operations[${index}]`;
    const op = (operation as { op?: unknown } | null)?.op;
    const shape = byName.get(op);
    if (shape) {
      check.value(operation, shape, at, String(op));
      return;
    }
    problems.add({
      field: `${at}.op`,
      code: 'UNKNOWN_OPERATION',
      message: `${at}.op: ${
        op === undefined
          ? 'it is missing'
          : `${quote(String(op))} is not an operation of this tool`
      }. Send one of ${quoteList([...byName.keys()].map(String), 20)}.`,
    });
  });
  if (problems.count > others.length) problems.throwIfAny();
}

class Check {
  private found = 0;

  constructor(private readonly problems: Problems) {}

  /** `op` : l'opération dont on parle, pour nommer ce qu'elle accepte. */
  value(value: unknown, schema: Schema, at: string, op?: string): void {
    // Un envoi de milliers de lignes toutes fausses : inutile de tout lire.
    if (this.found >= MAX_PER_CALL) return;
    if (schema.anyOf) {
      const fits = schema.anyOf.find((form) => hasType(value, form.type));
      if (fits) this.value(value, fits, at);
      else {
        this.refuse(
          at,
          `send ${schema.anyOf.map(({ type }) => typeName(type)).join(' or ')}`,
        );
      }
      return;
    }
    if (!hasType(value, schema.type)) {
      this.refuse(at, `send ${typeName(schema.type)}, not ${typeOf(value)}`);
      return;
    }
    if (schema.enum && !schema.enum.includes(value)) {
      this.refuse(
        at,
        `${quote(String(value))} is not accepted. Send one of ${quoteList(
          schema.enum.map(String),
          20,
        )}`,
      );
    } else if (typeof value === 'string') {
      if (value.length > (schema.maxLength ?? Infinity)) {
        this.refuse(at, `send at most ${schema.maxLength} characters`);
      }
    } else if (typeof value === 'number') {
      const { minimum = -Infinity, maximum = Infinity } = schema;
      if (value < minimum || value > maximum) {
        this.refuse(
          at,
          maximum === Infinity
            ? `send at least ${minimum}`
            : `send a number from ${minimum} to ${maximum}`,
        );
      }
    } else if (Array.isArray(value)) {
      this.list(value, schema, at);
    } else if (value !== null && typeof value === 'object') {
      this.object(value as Record<string, unknown>, schema, at, op);
    }
  }

  private list(value: unknown[], schema: Schema, at: string): void {
    const { minItems = 0, maxItems = Infinity, items } = schema;
    if (value.length < minItems || value.length > maxItems) {
      this.refuse(
        at,
        value.length < minItems
          ? `send at least ${minItems} item, or leave this field out`
          : `send at most ${maxItems} items`,
      );
    }
    if (!items) return;
    value.forEach((item, index) => this.value(item, items, `${at}[${index}]`));
  }

  private object(
    value: Record<string, unknown>,
    { properties = {}, required = [], additionalProperties }: Schema,
    at: string,
    op?: string,
  ): void {
    const what = op ? ` for ${quote(op)}` : '';
    for (const name of required) {
      if (value[name] !== undefined) continue;
      const { description } = properties[name] ?? {};
      this.refuse(
        `${at}.${name}`,
        `it is required${what}, and missing${
          description ? `. ${description.replace(/\.$/, '')}` : ''
        }`,
        'MISSING_FIELD',
      );
    }
    for (const [name, item] of Object.entries(value)) {
      if (item === undefined) continue;
      if (Object.prototype.hasOwnProperty.call(properties, name)) {
        this.value(item, properties[name], `${at}.${name}`);
      } else if (additionalProperties === false) {
        this.refuse(
          `${at}.${name.slice(0, 40)}`,
          `unknown field${what}. Accepted: ${quoteList(
            Object.keys(properties),
            20,
          )}`,
          'UNKNOWN_FIELD',
        );
      }
    }
  }

  private refuse(field: string, message: string, code = 'INVALID_VALUE'): void {
    this.found += 1;
    this.problems.add({ field, code, message: `${field}: ${message}.` });
  }
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return NAMES[typeof value] ?? typeof value;
}

const NAMES: Record<string, string> = {
  string: 'a string',
  number: 'a number',
  integer: 'a whole number',
  boolean: 'true or false',
  array: 'an array',
  object: 'an object',
  null: 'null',
};

const typeName = (type: Schema['type']): string =>
  [type ?? []]
    .flat()
    .map((name) => NAMES[name] ?? name)
    .join(' or ');

const hasType = (value: unknown, type: Schema['type']): boolean =>
  type === undefined ||
  [type].flat().some((name) => {
    if (name === 'null') return value === null;
    if (name === 'array') return Array.isArray(value);
    if (name === 'integer') return Number.isInteger(value);
    if (name === 'object') {
      return (
        value !== null && typeof value === 'object' && !Array.isArray(value)
      );
    }
    return typeof value === name;
  });
