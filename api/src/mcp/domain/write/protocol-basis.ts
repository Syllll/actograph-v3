/**
 * D'où vient un protocole. Une IA à qui l'on dit « fais-moi un protocole » en
 * invente un, le même pour tout le monde : tout appel qui crée des catégories
 * doit donc déclarer comment elles ont été décidées. Le serveur ne peut pas
 * vérifier que la déclaration est vraie ; il la garde et la montre à
 * l'utilisateur.
 */
import {
  MCP_PROTOCOL_SOURCES,
  McpProtocolBasis,
  McpProtocolSource,
} from '../../contracts/settings-api';
import type { Problem } from './problems';
import { plainText } from './text';

export const BASIS_LIMITS = {
  goal: { min: 10, max: 500 },
  hypothesis: { min: 5, max: 300 },
  hypotheses: 10,
} as const;

export interface DeclaredBasis {
  /** Nettoyée ; absente si l'appel ne crée aucune catégorie ou est refusé. */
  basis?: McpProtocolBasis;
  problems: Problem[];
}

/** Le refus est la leçon : pour bien des IA, c'est le seul passage lu à temps. */
const LESSON = `this call creates categories, so it must say how they were decided. Do not just add the field and retry, unless the user already gave or accepted this protocol. Do not invent a protocol. Ask the user what they want to observe, for what purpose, and their starting hypotheses. If they do not know, suggest two to four directions as a senior ergonomist would, and let them choose. Then show them the whole protocol and wait for an explicit yes. Send {"source": "built_with_user", "goal": "...", "hypotheses": ["..."]} once this is done; {"source": "given_by_user"} if the user gave the categories and observables themselves; {"source": "from_user_notes"} if you deduced them from notes the user had already taken and they agreed to your grouping. Declare what really happened: the user sees it in ActoGraph. Method: actograph_guide, topic "protocol".`;

/** `needed` : l'appel crée des catégories. Sinon la déclaration est ignorée. */
export function readProtocolBasis(
  needed: boolean,
  sent: unknown,
): DeclaredBasis {
  const problems: Problem[] = [];
  if (!needed) return { problems };
  const refuse = (name: string, message: string) => {
    const field = ['protocolBasis', name].filter(Boolean).join('.');
    problems.push({
      field,
      code: 'PROTOCOL_BASIS_REQUIRED',
      message: `${field}: ${message}`,
    });
  };
  const { source, goal, hypotheses, ...others } = (sent ?? {}) as Record<
    string,
    unknown
  >;
  if (!isSource(source)) {
    refuse(sent ? 'source' : '', LESSON);
    return { problems };
  }
  for (const name of Object.keys(others).slice(0, 5)) {
    refuse(
      name.slice(0, 40),
      'unknown field. Accepted: "source", "goal", "hypotheses".',
    );
  }
  const built = source === 'built_with_user';
  const basis: McpProtocolBasis = { source };

  if (built || !isEmpty(goal)) {
    const text = readText(goal, BASIS_LIMITS.goal);
    if (text) basis.goal = text;
    else {
      const { min, max } = BASIS_LIMITS.goal;
      refuse(
        'goal',
        `send what the user wants to observe and why, in their words and language, in ${min} to ${max} characters. If they have not said it, ask them: do not write it for them.`,
      );
    }
  }
  if (built || !isEmpty(hypotheses)) {
    const texts = (Array.isArray(hypotheses) ? hypotheses : [])
      .slice(0, BASIS_LIMITS.hypotheses + 1)
      .map((text) => readText(text, BASIS_LIMITS.hypothesis));
    if (
      texts.length > 0 &&
      texts.length <= BASIS_LIMITS.hypotheses &&
      texts.every(Boolean)
    ) {
      basis.hypotheses = texts as string[];
    } else {
      const { min, max } = BASIS_LIMITS.hypothesis;
      refuse(
        'hypotheses',
        `send a list of 1 to ${BASIS_LIMITS.hypotheses} starting hypotheses of the user, each of ${min} to ${max} characters. An open question they want to explore counts. If they have not said any, ask them, or suggest some and let them choose.`,
      );
    }
  }
  return problems.length ? { problems } : { basis, problems };
}

const isSource = (source: unknown): source is McpProtocolSource =>
  MCP_PROTOCOL_SOURCES.includes(source as McpProtocolSource);

/** Beaucoup d'IA remplissent un champ facultatif avec du vide. */
const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && !value.length);

function readText(
  value: unknown,
  { min, max }: { min: number; max: number },
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = plainText(value);
  return text.length >= min && text.length <= max ? text : undefined;
}
