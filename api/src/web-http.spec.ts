import { All, Controller, Get, Logger, Post, Query } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { QueryFailedError } from 'typeorm';
import { configureWebHttp, MinuteLimit, validateWebConfig } from './web-http';

describe('Web HTTP configuration', () => {
  const valid = {
    NODE_ENV: 'production',
    DB_TYPE: 'postgres',
    DB_NAME: 'isolated',
    DB_USERNAME: 'actograph',
    DB_HOST: 'postgres',
    DB_PASSWORD: 'test',
    JWT_SECRET: 'x'.repeat(32),
    FRONTEND_URL: 'https://app.example.org',
    ACTOGRAPH_SITE_API_URL: 'https://site.example.org/api',
  };

  it('requires a valid web configuration and a dedicated PostgreSQL database', () => {
    expect(() => validateWebConfig(valid)).not.toThrow();
    for (const key of [
      'DB_TYPE',
      'DB_NAME',
      'DB_HOST',
      'DB_USERNAME',
      'DB_PASSWORD',
      'FRONTEND_URL',
      'ACTOGRAPH_SITE_API_URL',
      'JWT_SECRET',
    ]) {
      expect(() => validateWebConfig({ ...valid, [key]: ' ' })).toThrow(key);
    }
    for (const invalid of [
      { DB_TYPE: 'better-sqlite3' },
      { DB_PORT: '5432px' },
      { DB_PORT: '65536' },
      { DB_POOL_SIZE: '0' },
      { DB_POOL_SIZE: '51' },
      { DB_SSL: 'off' },
      { DB_SSL: 'false', DB_SSLCERT: 'cert' },
      { JWT_SECRET: 'short' },
    ]) {
      expect(() => validateWebConfig({ ...valid, ...invalid })).toThrow();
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

  it('refuses to start with MCP settings that would open something else', () => {
    const check = (env: object) => () =>
      validateWebConfig({ ...valid, ...env });
    for (const env of [
      { MCP_PUBLIC_URL: '' },
      {
        MCP_PUBLIC_URL: 'https://app.example.org/api',
        MCP_WEB_CLIENTS: 'known',
        MCP_ENTITLEMENT: 'all',
        MCP_WEB_MAX_IDLE_DAYS: '30',
      },
    ]) {
      expect(check(env)).not.toThrow();
    }
    for (const MCP_PUBLIC_URL of [
      'nonsense',
      'http://app.example.org/api',
      'https://other.example.org/api',
      'https://app.example.org/api/',
      'https://app.example.org/api?a=1',
      'https://user@app.example.org/api',
      'https://app.example.org/mcp',
    ]) {
      expect(check({ MCP_PUBLIC_URL })).toThrow('Invalid MCP_PUBLIC_URL');
    }
    for (const [key, value] of [
      ['MCP_WEB_CLIENTS', 'Known'],
      ['MCP_ENTITLEMENT', 'everyone'],
      ['MCP_WEB_MAX_IDLE_DAYS', '0'],
      ['MCP_WEB_MAX_IDLE_DAYS', '31'],
    ]) {
      expect(check({ [key]: value })).toThrow('Invalid ' + key);
    }
  });

  it('filters browser requests before parsing and redacts SQL errors', async () => {
    @Controller()
    class TestController {
      @Post('test')
      fail() {
        throw new QueryFailedError(
          'SELECT private_query',
          ['private_value'],
          Object.assign(new Error('private_details'), { code: '23505' }),
        );
      }

      @Get('query')
      query(@Query() query: object) {
        return query;
      }
    }

    const module = await Test.createTestingModule({
      controllers: [TestController],
    }).compile();
    const app = module.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureWebHttp(app, valid.FRONTEND_URL);
    await app.init();
    const log = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);
    const send = () => request(app.getHttpServer()).post('/test');
    try {
      await send().set('Origin', 'null').send({}).expect(403);
      await send()
        .set('Origin', valid.FRONTEND_URL + '.invalid')
        .send({})
        .expect(403);
      await send().type('form').send({ x: '1' }).expect(415);
      await send().set('Content-Encoding', 'gzip').send({}).expect(415);
      await send().attach('file', Buffer.from('hi'), 'foo').expect(415);
      // Les pipes doivent voir les valeurs imbriquées pour les refuser.
      await request(app.getHttpServer())
        .get('/query?a[b]=1&c[]=2')
        .expect(200, { a: { b: '1' }, c: ['2'] });
      expect(log).not.toHaveBeenCalled();
      const result = await send()
        .set('Origin', valid.FRONTEND_URL)
        .send({})
        .expect(500);
      expect(JSON.stringify([result.body, log.mock.calls])).not.toContain(
        'private_',
      );
      expect(log).toHaveBeenCalledWith(
        'Database error (SQLSTATE 23505)',
        'WebAPI',
      );
    } finally {
      log.mockRestore();
      await app.close();
    }
  });

  it('leaves only the exact download address out of the common rules', async () => {
    @Controller()
    class EchoController {
      @All('*path')
      echo() {
        return 'reached';
      }
    }
    const originalEnv = process.env;
    const counted = jest.spyOn(MinuteLimit.prototype, 'check');
    /** Adresses comptées par la limite commune, avec et sans porte MCP. */
    const commonFor = async (mcp: object, paths: string[]) => {
      process.env = {
        ...originalEnv,
        FRONTEND_URL: valid.FRONTEND_URL,
        ...mcp,
      };
      delete process.env.DEV_ELECTRON;
      const module = await Test.createTestingModule({
        controllers: [EchoController],
      }).compile();
      const app = module.createNestApplication<NestExpressApplication>({
        bodyParser: false,
      });
      configureWebHttp(app, valid.FRONTEND_URL);
      await app.init();
      try {
        const common = [];
        for (const path of paths) {
          counted.mockClear();
          await request(app.getHttpServer()).get(path).expect(200, 'reached');
          if (counted.mock.calls.length) common.push(path);
          // Une autre page n'y accède pas plus qu'ailleurs.
          await request(app.getHttpServer())
            .get(path)
            .set('Origin', 'https://other.example')
            .expect(403);
        }
        return common;
      } finally {
        await app.close();
      }
    };
    const exact = ['/mcp-files/abc/a.csv', '/MCP-Files/abc/a.csv/'];
    const neighbours = [
      '/mcp-files',
      '/mcp-files/abc',
      '/mcp-files/abc/',
      '/mcp-files/abc/a/b',
      '/mcp-filesx/abc/a.csv',
      '/x/mcp-files/abc/a.csv',
      '/mcp-admin/files/abc',
    ];
    try {
      const door = { MCP_PUBLIC_URL: valid.FRONTEND_URL + '/api' };
      const all = [...exact, ...neighbours];
      expect(await commonFor(door, all)).toEqual(neighbours);
      expect(await commonFor({ MCP_PUBLIC_URL: '' }, all)).toEqual(all);
    } finally {
      counted.mockRestore();
      process.env = originalEnv;
    }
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
