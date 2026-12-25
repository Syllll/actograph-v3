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

/** Fichier produit par un outil, à télécharger (porte web). */
@Entity('mcp_files')
export class McpFile {
  /** Empreinte SHA-256 du secret du lien, qui n'est écrit nulle part. */
  @PrimaryColumn({ type: 'text' })
  id!: string;

  @Column({ type: 'integer' })
  @Index('IDX_mcp_files_user')
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user?: User;

  /**
   * Connexion (`oauth_grants`) qui a produit le fichier. Nulle : personne ne
   * peut le télécharger.
   */
  @Column({ type: 'integer', nullable: true })
  grantId!: number | null;

  @Column({ type: 'text' })
  name!: string;

  @Column({ type: 'text' })
  mime!: string;

  /** Contenu en base64 : `text` est le seul type commun aux deux bases. */
  @Column({ type: 'text' })
  bytes!: string;

  /** Taille du contenu décodé, pour les plafonds : `bytes` n'est pas relu. */
  @Column({ type: 'integer', default: 0 })
  size!: number;

  @Column(epochMs())
  @Index('IDX_mcp_files_expiry')
  expiresAt!: number;
}
