import type { Provider } from '@nestjs/common';
import { isWebMode } from 'config/mode';
import { DesktopDoor } from './desktop-door';

/** Porte du bureau : clé, écoute locale, fichier d'accès. */
export const DESKTOP_PROVIDERS: Provider[] = isWebMode() ? [] : [DesktopDoor];
