import { User } from '@users/entities/user.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { McpWebClientOrigin } from '../../contracts/web-api';
import { epochMs } from '../columns';

/** Une application connectée par OAuth (porte web), et sa famille de jetons. */
@Entity('oauth_grants')
export class OAuthGrant {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  @Index('IDX_oauth_grants_user')
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @Column({ type: 'integer' })
  epoch!: number;

  @Column({ type: 'text' })
  clientId!: string;

  /** Comment l'application s'est fait connaître au moment de l'accord. */
  @Column({ type: 'text' })
  clientOrigin!: McpWebClientOrigin;

  /** Nom sûr, ou nom déclaré déjà nettoyé ; null si aucun ne peut être montré. */
  @Column({ type: 'text', nullable: true })
  clientName!: string | null;

  @Column({ type: 'text' })
  redirectUri!: string;

  @Column({ type: 'text' })
  scope!: string;

  @Column({ type: 'text' })
  resource!: string;

  @Column({ type: 'text' })
  @Index('IDX_oauth_grants_code', { unique: true })
  codeHash!: string;

  @Column({ type: 'text' })
  codeChallenge!: string;

  @Column(epochMs())
  codeExpiresAt!: number;

  @Column(epochMs({ nullable: true }))
  codeUsedAt!: number | null;

  @Column(epochMs())
  createdAt!: number;

  @Column(epochMs())
  @Index('IDX_oauth_grants_expiry')
  expiresAt!: number;

  @Column(epochMs({ nullable: true }))
  lastUsedAt!: number | null;

  @Column(epochMs({ nullable: true }))
  revokedAt!: number | null;

  /**
   * Première liste des connexions demandée par une session ouverte après
   * l'accord. Celle qui a donné l'accord, peut-être volée, ne compte pas.
   */
  @Column(epochMs({ nullable: true }))
  seenAt!: number | null;

  @Column({ type: 'text', nullable: true })
  revokeReason!: string | null;
}
