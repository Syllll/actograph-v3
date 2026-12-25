const MAX_NAME = 60;

/** Noms qu'une application non reconnue ne peut pas prendre. */
const RESERVED = [
  'claude',
  'anthropic',
  'chatgpt',
  'openai',
  'codex',
  'cursor',
  'anysphere',
  'mistral',
  'lechat',
  'copilot',
  'github',
  'microsoft',
  'visualstudio',
  'vscode',
  'gemini',
  'google',
  'actograph',
];

/** Mots qui parlent au nom d'ActoGraph : retirés, ils ne prouvent rien. */
const CLAIMS =
  'verified verifie verifiee verifies verifiees official officiel officielle officiels officielles approved approuve approuvee certified certifie certifiee trusted recognized recognised reconnu reconnue';

/** Lettres d'autres alphabets, ou barrées, qui se lisent comme les nôtres. */
const LOOKALIKES: Record<string, string> = {
  а: 'a',
  в: 'b',
  г: 'r',
  ԁ: 'd',
  е: 'e',
  ө: 'o',
  һ: 'h',
  і: 'i',
  ј: 'j',
  к: 'k',
  ӏ: 'l',
  м: 'm',
  н: 'h',
  о: 'o',
  п: 'n',
  р: 'p',
  ԛ: 'q',
  ѕ: 's',
  с: 'c',
  т: 't',
  у: 'y',
  ү: 'y',
  ѵ: 'v',
  ԝ: 'w',
  х: 'x',
  α: 'a',
  β: 'b',
  ϲ: 'c',
  δ: 'd',
  ε: 'e',
  η: 'n',
  ι: 'i',
  κ: 'k',
  μ: 'u',
  ν: 'v',
  ο: 'o',
  π: 'n',
  ρ: 'p',
  σ: 'o',
  ς: 'c',
  τ: 't',
  υ: 'u',
  χ: 'x',
  γ: 'y',
  ω: 'w',
  ł: 'l',
  ı: 'i',
  đ: 'd',
  ð: 'd',
  ø: 'o',
  ħ: 'h',
  ŧ: 't',
  æ: 'ae',
  œ: 'oe',
  ß: 'ss',
  þ: 'p',
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '6': 'g',
  '7': 't',
  '8': 'b',
  '9': 'g',
  '@': 'a',
  $: 's',
  '€': 'e',
  '!': 'i',
  '|': 'i',
  '¡': 'i',
  '(': 'c',
  '©': 'c',
  '®': 'r',
};

/** Forme d'un mot telle que l'œil la lit : sans casse, accent ni espace. */
function skeleton(text: string): string {
  const letters = [...text.normalize('NFKD').toLowerCase()]
    .map((char) => LOOKALIKES[char] ?? char)
    .join('')
    .replace(/[^\p{L}]/gu, '');
  // « l » et « I », « rn » et « m », « vv » et « w » se confondent à l'écran.
  return letters.replace(/i/g, 'l').replace(/rn/g, 'm').replace(/vv/g, 'w');
}

const reserved = RESERVED.map(skeleton);
const claims = CLAIMS.split(' ').map(skeleton);
const WORDS = /[\p{L}\p{M}\p{N}]+/gu;
/** Ni émojis, ni coches, ni symboles : ils imitent une marque de confiance. */
const SYMBOLS = /[^\p{L}\p{M}\p{N} .,:;'’"«»()&+/_\-–—!?#@·]/gu;

function withoutClaims(name: string): string | null {
  const shown = name
    .replace(SYMBOLS, ' ')
    .replace(WORDS, (word) => (claims.includes(skeleton(word)) ? '' : word))
    .replace(/\s+/gu, ' ')
    .trim();
  // Épelé (« v é r i f i é ») : ce qu'aucun mot ne dit seul, l'œil le lit.
  const words = (shown.match(WORDS) ?? []).map(skeleton);
  const spelled = claims.some(
    (claim) =>
      skeleton(shown).includes(claim) &&
      !words.some((word) => word.includes(claim)),
  );
  return spelled ? null : shown;
}

const KNOWN_SCRIPTS =
  /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Thai}\p{Script=Common}\p{Script=Inherited}]*$/u;
/** Petites capitales, lettres phonétiques… : du latin qui n'est pas du texte. */
const ODD_LATIN = /(?![\u0000-\u024f\u1e00-\u1eff])\p{Script=Latin}/u;

/**
 * Nom déclaré par une application non reconnue, prêt à être affiché. Null si
 * rien n'en reste, ou s'il peut passer pour celui d'une application connue :
 * mieux vaut aucun nom qu'un nom trompeur, l'écran montre l'adresse de retour.
 */
export function safeDeclaredName(declared: unknown): string | null {
  if (typeof declared !== 'string') return null;
  const name = declared
    .slice(0, 1000)
    // Lettres pleine chasse, stylisées ou encerclées : leur forme ordinaire.
    .normalize('NFKC')
    // Contrôle, sens d'écriture, largeur nulle, usage privé, non attribué.
    .replace(/\s+/gu, ' ')
    .replace(/[\p{C}\p{Default_Ignorable_Code_Point}\u2800]/gu, '')
    // Au-delà de deux, les accents empilés débordent sur le reste de l'écran.
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!KNOWN_SCRIPTS.test(name) || ODD_LATIN.test(name)) return null;
  // Un mot qui mêle le latin et un alphabet ressemblant cherche à tromper.
  for (const word of name.split(/[^\p{L}\p{M}]+/u)) {
    if (
      /\p{Script=Latin}/u.test(word) &&
      /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word)
    ) {
      return null;
    }
  }
  // Sur le nom entier : la coupe ne doit pas cacher ce qu'il imitait.
  const seen = skeleton(name);
  if (reserved.some((word) => seen.includes(word))) return null;
  const short = [...(withoutClaims(name) ?? '')].slice(0, MAX_NAME).join('');
  return /[\p{L}\p{N}]/u.test(short) ? short.trim() : null;
}
