import { Test, TestingModule } from '@nestjs/testing';
import { version } from '../package.json';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return the app HTML status page', () => {
      const response = appController.getHello();
      expect(response).toContain('actograph-v3-api');
      expect(response).toContain(`actograph-v3-api version ${version}`);
    });
  });
});
