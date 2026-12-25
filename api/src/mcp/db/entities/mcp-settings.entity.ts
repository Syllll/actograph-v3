import { User } from '@users/entities/user.entity';
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { epochMs } from '../columns';

/**
 * Activation du serveur MCP, par utilisateur. Ne pas lire `enabled` seul :
 * `activationOf` (`db/activation.ts`) dit ce que vaut l'absence de choix.
 */
@Entity('mcp_settings')
export class McpSettings {
  @PrimaryColumn({ type: 'integer' })
  userId!: number;

  // ManyToOne et non OneToOne : la clé primaire garantit déjà l'unicité.
  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @Column({ type: 'boolean', default: false })
  enabled!: boolean;

  /**
   * Incrémenté à chaque activation et désactivation, donc 0 tant que
   * l'utilisateur n'a rien choisi. Une preuve d'accès porte
   * l'epoch de sa création : réactiver ne ranime donc aucune ancienne preuve.
   */
  @Column({ type: 'integer', default: 0 })
  epoch!: number;

  @Column(epochMs({ nullable: true }))
  enabledAt!: number | null;

  @Column(epochMs({ nullable: true }))
  warningAcceptedAt!: number | null;

  /** Dernière vérification du compte auprès du site (web). */
  @Column(epochMs({ nullable: true }))
  verifiedAt!: number | null;

  /** Statut professionnel constaté à cette vérification ; null si inconnu. */
  @Column({ type: 'boolean', nullable: true })
  verifiedProfessional!: boolean | null;
}
