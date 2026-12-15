import { Injectable } from '@nestjs/common';
import { name as appName, version } from '../package.json';

@Injectable()
export class AppService {
  getHello(): string {
    return `<html><head><title>${appName}</title></head><body>${appName} version ${version}</body></html>`;
  }
}
