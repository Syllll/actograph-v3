import { User } from '@users/entities/user.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Door } from '../../contracts/context';
import type { McpInterventionKind } from '../../contracts/settings-api';
import { epochMs } from '../columns';

/** Pas de FK projet : la photographie survit à la suppression du projet. */
@Entity('mcp_project_interventions')
@Index('IDX_project_history', ['userId', 'projectId'])
@Index('IDX_project_request', ['userId', 'requestId'], { unique: true })
export class McpProjectIntervention {
  @PrimaryGeneratedColumn() id!: number;
  @Column({ type: 'integer' }) userId!: number;
  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_project_history_owner',
  })
  user?: User;
  @Column({ type: 'integer' }) projectId!: number;
  @Column({ type: 'text' }) name!: string;
  @Column({ type: 'text' }) door!: Door;
  @Column({ type: 'text' }) clientName!: string;
  @Column({ type: 'text' }) tool!: string;
  @Column({ type: 'text' }) kind!: McpInterventionKind;
  @Column({ type: 'text' }) summary!: string;
  @Column({ type: 'text', nullable: true }) requestId!: string | null;
  @Column({ type: 'text', nullable: true }) requestHash!: string | null;
  @Column({ type: 'integer', nullable: true }) undoTarget!: number | null;
  @Column({ type: 'text', nullable: true }) contentHashBefore!: string | null;
  @Column({ type: 'text', nullable: true }) contentHashAfter!: string | null;
  @Column({ type: 'text', select: false }) snapshot!: string;
  @Column(epochMs()) createdAt!: number;
  @Column(epochMs({ nullable: true })) undoneAt!: number | null;
}
