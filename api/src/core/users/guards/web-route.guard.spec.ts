import {
  Controller,
  Get,
  INestApplication,
  Param,
  Query,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { randomUUID } from 'crypto';
import { WebSessionController } from '@core/security/controllers/web-session.controller';
import { WebAccountService } from '@core/security/services/web-account.service';
import {
  WEB_AUDIENCE,
  WebSessionService,
} from '@core/security/services/web-session.service';
import { WebJwtStrategy } from '@core/security/web-jwt.strategy';
import { ISearchQueryParams, SearchQueryParams } from '@utils/decorators';
import { WebNumberPipe } from '@utils/pipes/web-number.pipe';
import { ParseEnumArrayPipe, ParseFilterPipe } from '@utils/pipes';
import { Roles } from '../utils/roles.decorator';
import { UserRoleEnum } from '../utils/user-role.enum';
import { JwtAuthGuard } from './jwt-auth.guard';
import { UserRolesGuard } from './user-roles.guard';
import { WebRouteGuard } from './web-route.guard';

@Controller()
class UnguardedController {
  @Get('unmarked')
  unmarked() {
    return 'private';
  }
}

@Controller('test')
@UseGuards(JwtAuthGuard, UserRolesGuard)
@Roles(UserRoleEnum.Admin)
class TestController {
  @Get('admin')
  restricted() {
    return 'admin';
  }

  @Get(':id')
  @Roles(UserRoleEnum.User)
  read(
    @Param('id') id: number,
    @Query('observationId') observationId: number,
    @SearchQueryParams() pagination: ISearchQueryParams,
    @Query(
      'includes',
      new ParseEnumArrayPipe({
        type: ['readings', 'protocol'],
        separator: ',',
      }),
    )
    includes: string[],
    @Query('searchString', ParseFilterPipe) filter?: string,
  ) {
    return { id, observationId, pagination, includes, filter };
  }
}

describe('Web route protections', () => {
  const env = process.env;
  const secret = randomUUID();
  const id = 21;
  const sid = randomUUID();
  const bearer =
    'Bearer ' +
    new JwtService({ secret }).sign(
      { id, sid },
      { audience: WEB_AUDIENCE, expiresIn: 60 },
    );
  const sessions = {
    authenticate: jest.fn(() => ({ id, sid, roles: [UserRoleEnum.User] })),
    revoke: jest.fn(),
    exchange: jest.fn(),
    refresh: jest.fn(),
  };
  const accounts = {
    current: jest.fn((userId: number) => ({ id: userId })),
    deleteCurrent: jest.fn(),
  };
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  beforeAll(async () => {
    process.env = { ...env, JWT_SECRET: secret };
    delete process.env.DEV_ELECTRON;
    const module = await Test.createTestingModule({
      controllers: [WebSessionController, UnguardedController, TestController],
      providers: [
        { provide: APP_GUARD, useClass: WebRouteGuard },
        { provide: APP_PIPE, useClass: WebNumberPipe },
        { provide: WebSessionService, useValue: sessions },
        { provide: WebAccountService, useValue: accounts },
        WebJwtStrategy,
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        forbidUnknownValues: true,
      }),
    );
    await app.listen(0, '127.0.0.1');
    http = request(app.getHttpServer());
  });
  beforeEach(() => {
    jest.clearAllMocks();
  });
  afterAll(async () => {
    await app?.close();
    process.env = env;
  });

  it('requires an explicit guard or public marker and uses class roles', async () => {
    await http.get('/unmarked').expect(403);
    await http.get('/unmarked').set('Authorization', bearer).expect(403);
    await http.get('/security/say-hi').expect(200, 'hi');
    await http
      .post('/security/web/session')
      .send({ siteToken: 'site', roles: ['admin'] })
      .expect(400);
    await http.post('/auth-jwt/refreshToken').send({ token: '' }).expect(400);
    expect(sessions.exchange).not.toHaveBeenCalled();
    expect(sessions.refresh).not.toHaveBeenCalled();
    await http.get('/test/admin').expect(401);
    await http.get('/test/admin').set('Authorization', bearer).expect(403);
    expect(sessions.authenticate).toHaveBeenCalledTimes(1);
  });

  it('rejects ambiguous credentials before looking up any session', async () => {
    const current = () => http.get('/users/current');
    await current()
      .query({ token: bearer.slice(7) })
      .expect(401);
    await current()
      .set('Authorization', bearer + ' extra')
      .expect(401);
    await current()
      .set({ Authorization: [bearer, bearer] })
      .expect(401);
    expect(sessions.authenticate).not.toHaveBeenCalled();
    await current().set('Authorization', bearer).expect(200, { id });
    expect(sessions.authenticate).toHaveBeenCalledTimes(1);
  });

  it('deletes only the authenticated account and rechecks its session', async () => {
    const remove = () =>
      http.delete('/users/current').set('Authorization', bearer);
    await remove().query({ userId: 22 }).expect(400);
    await remove().send({ id: 22 }).expect(400);
    expect(accounts.deleteCurrent).not.toHaveBeenCalled();
    await remove().expect(204);
    expect(accounts.deleteCurrent).toHaveBeenCalledWith(id, sid);
    expect(sessions.authenticate).toHaveBeenLastCalledWith(
      expect.objectContaining({ id, sid }),
      false,
    );
    await http
      .delete('/security/web/session')
      .set('Authorization', bearer)
      .expect(204);
    expect(sessions.authenticate).toHaveBeenLastCalledWith(
      expect.objectContaining({ id, sid }),
      true,
    );
    expect(sessions.revoke).toHaveBeenCalledWith(sid);
  });

  it('checks original route and query IDs before numeric coercion', async () => {
    const get = (path: string) =>
      http.get('/test/' + path).set('Authorization', bearer);
    for (const invalid of [
      '0',
      '-1',
      '1e2',
      '0x10',
      '1.2',
      '01',
      '2147483648',
    ]) {
      await get(invalid).query({ observationId: '2' }).expect(400);
      await get('1').query({ observationId: invalid }).expect(400);
    }
    await get('1?observationId=2&observationId=3').expect(400);
    await get('1').expect(400);
    await get('2147483647').query({ observationId: '1' }).expect(200);
  });

  it('bounds pagination and rejects duplicate or unknown relations', async () => {
    const page = () =>
      http.get('/test/1?observationId=2').set('Authorization', bearer);
    for (const invalid of [
      { limit: 0 },
      { limit: 1001 },
      { limit: '2abc' },
      { limit: [1, 2] },
      { offset: -1 },
      { offset: '1.1' },
      { offset: 2147483648 },
      { includes: 'readings,readings' },
      { includes: ['readings', 'protocol'] },
      { includes: 'user' },
      { searchString: 'x'.repeat(513) },
    ])
      await page().query(invalid).expect(400);
    const response = await page()
      .query({
        limit: 1000,
        offset: 0,
        includes: 'readings,protocol',
        searchString: '*x%_*',
      })
      .expect(200);
    expect(response.body).toMatchObject({
      id: 1,
      observationId: 2,
      pagination: { limit: 1000, offset: 0 },
      includes: ['readings', 'protocol'],
      filter: '%x\\%\\_%',
    });
  });
});
