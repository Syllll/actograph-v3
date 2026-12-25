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

/** Ticket de confirmation d'une action critique, à usage unique. */
@Entity('mcp_confirmations')
export class McpConfirmation {
  /** Empreinte du ticket ; le ticket lui-même n'est jamais stocké. */
  @PrimaryColumn({ type: 'text' })
  hash!: string;

  @Column({ type: 'integer' })
  @Index('IDX_mcp_confirmations_user')
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @Column({ type: 'integer' })
  epoch!: number;

  @Column({ type: 'text' })
  clientId!: string;

  @Column({ type: 'text' })
  tool!: string;

  @Column({ type: 'text' })
  targetsHash!: string;

  @Column(epochMs())
  @Index('IDX_mcp_confirmations_expiry')
  expiresAt!: number;

  @Column(epochMs({ nullable: true }))
  usedAt!: number | null;
}
