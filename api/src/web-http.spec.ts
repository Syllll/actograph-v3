import { MinuteLimit, validateWebConfig } from './web-http';

describe('Web HTTP configuration', () => {
  const valid = {
    NODE_ENV: 'production',
    DB_TYPE: 'better-sqlite3',
    DB_NAME: 'isolated.sqlite',
    JWT_SECRET: 'test',
    FRONTEND_URL: 'https://app.example.org',
    ACTOGRAPH_SITE_API_URL: 'https://site.example.org/api',
  };

  it('requires a valid web configuration and a dedicated SQLite database', () => {
    expect(() => validateWebConfig(valid)).not.toThrow();
    for (const key of [
      'DB_TYPE',
      'DB_NAME',
      'FRONTEND_URL',
      'ACTOGRAPH_SITE_API_URL',
      'JWT_SECRET',
    ]) {
      expect(() => validateWebConfig({ ...valid, [key]: ' ' })).toThrow(key);
    }
    for (const value of [
      '*',
      'http://site.example.org',
      'https://site.example.org/path',
    ]) {
      expect(() =>
        validateWebConfig({ ...valid, FRONTEND_URL: value }),
      ).toThrow('FRONTEND_URL');
    }
    expect(() =>
      validateWebConfig({ ...valid, ACTOGRAPH_SITE_API_URL: 'http://site' }),
    ).toThrow('ACTOGRAPH_SITE_API_URL');
  });

  it('counts each key separately and clears counters on the next minute', () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(0);
    try {
      const limit = new MinuteLimit(1);
      limit.check(1);
      expect(() => limit.check(1)).toThrow('Too many requests');
      limit.check(2);
      clock.mockReturnValue(60_000);
      limit.check(1);
    } finally {
      clock.mockRestore();
    }
  });
});
