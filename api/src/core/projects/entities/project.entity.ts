import { User } from '@users/entities/user.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('projects')
export class ProjectEntity {
  @PrimaryGeneratedColumn() id!: number;
  @Index('IDX_projects_owner')
  @Column({ type: 'integer' })
  userId!: number;
  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @Column({ type: 'text' }) name!: string;
  @Column({ type: 'text' }) description!: string;
  @Column({ type: 'text' }) updatedAt!: string;
  @Column({ type: 'text' }) revision!: string;
  @Column({ type: 'text' }) configuration!: string;
}
