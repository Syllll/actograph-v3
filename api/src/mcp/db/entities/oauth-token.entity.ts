import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { epochMs } from '../columns';
import { OAuthGrant } from './oauth-grant.entity';

/** Jeton d'accès ou de renouvellement. Seule son empreinte est stockée. */
@Entity('oauth_tokens')
export class OAuthToken {
  @PrimaryColumn({ type: 'text' })
  hash!: string;

  @Column({ type: 'integer' })
  @Index('IDX_oauth_tokens_grant')
  grantId!: number;

  @ManyToOne(() => OAuthGrant, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'grantId' })
  grant?: OAuthGrant;

  @Column({ type: 'text' })
  /** `access` ou `refresh`, suivi de `:` et du jeton parent (lignée d'un renouvellement). */
  kind!: string;

  @Column(epochMs())
  @Index('IDX_oauth_tokens_expiry')
  expiresAt!: number;

  /**
   * Un jeton de renouvellement utilisé reste en base jusqu'à la fin de
   * l'autorisation : sans lui, sa réutilisation serait indétectable.
   */
  @Column(epochMs({ nullable: true }))
  usedAt!: number | null;
}
