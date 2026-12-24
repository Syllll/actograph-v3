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

/**
 * Demande d'autorisation déjà consommée. Les demandes sont des jetons scellés,
 * jamais stockés : seul l'usage, après authentification, écrit une ligne.
 */
@Entity('oauth_used_requests')
export class OAuthUsedRequest {
  @PrimaryColumn({ type: 'text' })
  hash!: string;

  @Column({ type: 'integer' })
  @Index('IDX_oauth_used_requests_user')
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @Column(epochMs())
  @Index('IDX_oauth_used_requests_expiry')
  expiresAt!: number;
}
