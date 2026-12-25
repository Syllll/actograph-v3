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
 * Demande d'autorisation ouverte par un compte, et par lui seul. Les demandes
 * sont des jetons scellés, jamais stockés : une ligne n'est écrite qu'après
 * authentification, quand un compte qui a activé la fonction ouvre la demande.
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

  /** Accord ou refus donné : la demande ne sert qu'une fois. */
  @Column(epochMs({ nullable: true }))
  usedAt!: number | null;
}
