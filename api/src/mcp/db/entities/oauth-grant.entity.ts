import { User } from '@users/entities/user.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { epochMs } from '../columns';

/** Une application connectée par OAuth (porte web), et sa famille de jetons. */
@Entity('oauth_grants')
export class OAuthGrant {
  /** UUID. */
  @PrimaryColumn({ type: 'text' })
  id!: string;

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

  @Column({ type: 'text', nullable: true })
  revokeReason!: string | null;
}
