import { IEntity } from '@services/utils/entity.interface';
import { IUser } from '@services/users/user.interface';
import { ObservationType } from '@actograph/core';

export interface IActivityGraph extends IEntity {
  name: string;
  description?: string;
  observation?: IObservation;
}

export enum ProtocolItemTypeEnum {
  Category = 'category',
  Observable = 'observable',
}

export enum ProtocolItemActionEnum {
  Continuous = 'continuous',
  Discrete = 'discrete',
}

export enum BackgroundPatternEnum {
  /** Aucun motif - couleur unie */
  Solid = 'solid',
  /** Lignes horizontales */
  Horizontal = 'horizontal',
  /** Lignes verticales */
  Vertical = 'vertical',
  /** Lignes diagonales (/) */
  Diagonal = 'diagonal',
  /** Grille (horizontal + vertical) */
  Grid = 'grid',
  /** Pointillés */
  Dots = 'dots',
}

export enum DisplayModeEnum {
  /** Mode normal : traits horizontaux (step-lines) */
  Normal = 'normal',
  /** Mode arrière-plan : zones colorées sur le fond du graphique (catégorie retirée de l'axe Y) */
  Background = 'background',
  /** Mode frise : bandeau horizontal découpé en zones colorées (catégorie visible sur l'axe Y) */
  Frieze = 'frieze',
  /** Mode trait vertical (catégories ponctuelles) : un trait par relevé sur une cible (catégorie retirée de l'axe Y) */
  VerticalLine = 'verticalLine',
}

export interface IGraphPreferences {
  color?: string;
  strokeWidth?: number;
  backgroundPattern?: BackgroundPatternEnum;
  displayMode?: DisplayModeEnum;
  supportCategoryId?: string | null;
  /** Arrière-plan ciblant un groupe de catégories (exclusif avec supportCategoryId). */
  supportGroupName?: string | null;
  visible?: boolean;
  /** Étiquette de l'observable dans sa frise (non défini = réglage de la chronique). */
  showLabel?: boolean;
}

export interface IProtocolItem {
  id: string;
  name: string;
  description?: string;
  action?: ProtocolItemActionEnum;
  type: ProtocolItemTypeEnum;
  protocolId?: number;
  order?: number;
  graphPreferences?: IGraphPreferences;
  children?: IProtocolItem[];
}

export interface IProtocol extends IEntity {
  name: string;
  description?: string;
  observation?: IObservation;
  user?: IUser;
  items?: string; // JSON string containing protocol categories and observables
  _items?: IProtocolItem[];
}

export enum ReadingTypeEnum {
  START = 'start',
  STOP = 'stop',
  PAUSE_START = 'pause_start',
  PAUSE_END = 'pause_end',
  DATA = 'data',
}

export interface IReading extends Partial<IEntity> {
  id?: number;
  createdAt?: Date;
  updatedAt?: Date;
  deletedAt?: Date;
  name: string;
  description?: string;
  observation?: IObservation;
  type: ReadingTypeEnum;
  dateTime: Date;
  tempId?: string | null;
  /** Stable position for readings sharing the same timestamp. */
  sortOrder?: number | null;
}

export enum ObservationModeEnum {
  Calendar = 'calendar',
  Chronometer = 'chronometer',
}

export interface IObservation extends IEntity {
  name: string;
  description?: string;
  type: ObservationType;
  videoPath?: string | null;
  mode?: ObservationModeEnum | null;
  /**
   * Métadonnées de disposition persistées avec la chronic (uiScale, ...).
   * Null/undefined pour les observations anciennes (compat ascendante).
   */
  meta?: Record<string, any> | null;
  user: IUser;
  protocol?: IProtocol;
  readings?: IReading[];
  activityGraph?: IActivityGraph;
}
