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
import type {
  McpInterventionKind,
  McpInterventionStatus,
} from '../../contracts/settings-api';
import { epochMs } from '../columns';

/** Une écriture faite par l'IA, avec de quoi la défaire. */
@Entity('mcp_interventions')
// Un nouvel essai du même envoi retrouve la première écriture. Les lignes sans
// `requestId` ne se gênent pas : NULL est distinct de NULL dans les deux bases.
@Index('IDX_mcp_interventions_request', ['userId', 'requestId'], {
  unique: true,
})
export class McpIntervention {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'integer' })
  @Index('IDX_mcp_interventions_user')
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user?: User;

  /**
   * Entier simple, sans clé étrangère : l'effacement d'un compte supprime les
   * chroniques avant l'utilisateur, une référence le bloquerait.
   */
  @Column({ type: 'integer' })
  @Index('IDX_mcp_interventions_observation')
  observationId!: number;

  @Column({ type: 'text' })
  door!: Door;

  @Column({ type: 'text' })
  clientName!: string;

  @Column({ type: 'text' })
  tool!: string;

  @Column({ type: 'text' })
  kind!: McpInterventionKind;

  @Column({ type: 'text' })
  summary!: string;

  @Column({ type: 'text', nullable: true })
  requestId!: string | null;

  /** `ChronicleSnapshotV1` en JSON, compressé (gzip) puis codé en base64. */
  @Column({ type: 'text', nullable: true })
  snapshot!: string | null;

  @Column({ type: 'text', nullable: true })
  contentHashBefore!: string | null;

  @Column({ type: 'text', nullable: true })
  contentHashAfter!: string | null;

  @Column({ type: 'text', default: 'done' })
  status!: McpInterventionStatus;

  /**
   * La purge ne la retire pas avant 30 jours : première photographie du jour,
   * suppression, grosse suppression de relevés, action confirmée.
   */
  @Column({ type: 'boolean', default: false })
  pinned!: boolean;

  @Column(epochMs())
  createdAt!: number;

  @Column(epochMs({ nullable: true }))
  undoneAt!: number | null;
}
