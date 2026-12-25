import { User } from '@users/entities/user.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { epochMs } from '../columns';

/** Clé de la porte bureau. Seule son empreinte est stockée. */
@Entity('mcp_desktop_keys')
export class McpDesktopKey {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  @Index('IDX_mcp_desktop_keys_user')
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @Column({ type: 'text' })
  @Index('IDX_mcp_desktop_keys_hash', { unique: true })
  hash!: string;

  @Column({ type: 'integer' })
  epoch!: number;

  @Column(epochMs())
  createdAt!: number;

  @Column(epochMs({ nullable: true }))
  lastUsedAt!: number | null;
}
