import { ObservationService } from './index.service';
import { ObservationRepository } from '../../repositories/obsavation.repository';
import { ProtocolService } from '../protocol/index.service';
import { ReadingService } from '../reading.service';
import { NotFoundException } from '@nestjs/common';
import { buildChronicExport, type IChronicExport } from './build-export';

export type { IChronicExport } from './build-export';

export class Export {
  constructor(
    private readonly observationService: ObservationService,
    private readonly observationRepository: ObservationRepository,
    private readonly protocolService: ProtocolService,
    private readonly readingService: ReadingService,
  ) {}

  /**
   * Exporte une observation au format .jchronic
   *
   * Processus d'export :
   * 1. Récupération de l'observation avec ses relations (protocol, readings)
   * 2. Vérification des permissions (l'observation doit appartenir à l'utilisateur)
   * 3. Construction de l'objet d'export sans IDs
   * 4. Traitement récursif des items du protocole pour retirer les IDs
   * 5. Formatage des dates en ISO 8601
   *
   * @param observationId ID de l'observation à exporter
   * @param userId ID de l'utilisateur (pour vérifier les permissions)
   * @returns Données au format JSON pour l'export (sans IDs)
   */
  public async exportObservation(
    observationId: number,
    userId: number,
  ): Promise<IChronicExport> {
    // ÉTAPE 1 : Récupérer l'observation avec toutes ses relations
    // On charge protocol et readings pour avoir toutes les données nécessaires
    // La clause where garantit que seul le propriétaire peut exporter son observation
    const observation = await this.observationService.findOne(observationId, {
      where: {
        user: {
          id: userId,
        },
      },
      relations: ['protocol', 'readings'],
    });

    // Vérification de sécurité : l'observation doit exister
    if (!observation) {
      throw new NotFoundException('Observation not found');
    }

    // Vérification de validité : l'observation doit avoir un nom
    if (!observation.name) {
      throw new NotFoundException('Observation name is required');
    }

    // ÉTAPES 2 à 4 : métadonnées, protocole et relevés, sans aucun ID.
    // Un protocole sans ID n'est pas enregistré : il n'est pas exporté.
    return buildChronicExport({
      ...observation,
      name: observation.name,
      protocol: observation.protocol?.id ? observation.protocol : null,
    });
  }
}
