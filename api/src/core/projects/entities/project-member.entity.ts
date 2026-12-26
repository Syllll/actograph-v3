import { Observation } from '../../observations/entities/observation.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { ProjectEntity } from './project.entity';

@Entity('project_members')
export class ProjectMemberEntity {
  @PrimaryColumn({ type: 'integer' }) projectId!: number;
  @ManyToOne(() => ProjectEntity, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project?: ProjectEntity;

  @Index('IDX_project_members_observation')
  @PrimaryColumn({ type: 'integer' })
  observationId!: number;
  @ManyToOne(() => Observation, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'observationId' })
  observation?: Observation;

  @Column({ type: 'integer' }) position!: number;
  @Column({ type: 'text' }) configuration!: string;
}
