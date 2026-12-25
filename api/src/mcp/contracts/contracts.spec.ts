import { toUserId } from './context';
import { McpToolError, toToolErrorResult } from './errors';
import {
  formatChronicleId,
  formatInterventionId,
  parseChronicleId,
  parseInterventionId,
} from './ids';

const codeOf = (action: () => unknown) => {
  try {
    action();
  } catch (error) {
    if (error instanceof McpToolError) return error.code;
    throw error;
  }
  return 'none';
};

describe('MCP contracts', () => {
  it('accepts only a positive safe integer as a user id', () => {
    expect(toUserId(3)).toBe(3);
    for (const value of [
      undefined,
      null,
      0,
      -1,
      1.5,
      NaN,
      Infinity,
      2 ** 53,
      '1',
      true,
      {},
    ]) {
      expect(() => toUserId(value)).toThrow('Invalid MCP user id');
    }
  });

  it('round-trips ids and tells the two doors apart', () => {
    expect(formatChronicleId('desktop', 12)).toBe('desk-12');
    expect(formatInterventionId('web', 7)).toBe('web-i7');
    expect(parseChronicleId('desktop', 'desk-12')).toBe(12);
    expect(parseInterventionId('web', 'web-i7')).toBe(7);
    expect(codeOf(() => parseChronicleId('desktop', 'web-12'))).toBe(
      'WRONG_DOOR',
    );
    expect(codeOf(() => parseInterventionId('web', 'desk-i7'))).toBe(
      'WRONG_DOOR',
    );
  });

  it.each([
    '12',
    'desk-0',
    'desk-01',
    'desk--1',
    'desk-i12',
    'desk-1e3',
    'desk-12 ',
    'desk-12\n',
    'desk-2147483648',
    '',
    12,
    null,
    undefined,
  ])('refuses %p as a chronicle id', (value) => {
    expect(codeOf(() => parseChronicleId('desktop', value))).toBe('INVALID_ID');
  });

  it('does not take a chronicle id for an intervention id', () => {
    expect(codeOf(() => parseInterventionId('desktop', 'desk-12'))).toBe(
      'INVALID_ID',
    );
  });

  it('keeps the message of a tool error and hides any other', () => {
    expect(
      toToolErrorResult(
        new McpToolError('BAD_ROW', 'Row 3 has no name.', { index: 3 }),
        'web',
      ).structuredContent,
    ).toEqual({
      source: 'web',
      error: {
        code: 'BAD_ROW',
        message: 'Row 3 has no name.',
        details: { index: 3 },
      },
    });
    for (const secret of [
      new Error('SELECT * FROM users WHERE id = 1 -- /home/alice/x.db'),
      'SELECT secret',
      undefined,
    ]) {
      const text = JSON.stringify(toToolErrorResult(secret, 'web'));
      expect(text).toContain('INTERNAL_ERROR');
      expect(text).not.toMatch(/SELECT|alice|secret/);
    }
  });
});
