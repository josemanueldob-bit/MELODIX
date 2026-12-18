/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

export const LATIN_GENRES_LIST = [
  'Reguetón',
  'Trap latino',
  'Rap latino',
  'Corridos tumbados',
  'Música regional mexicana',
  'Pop latino',
  'Pop brasileño',
  'Funk brasileño',
  'Salsa',
  'Bachata',
  'Merengue',
  'Dembow',
  'Cumbia',
  'Vallenato',
  'Música tropical',
  'Rock latino',
  'Indie latino',
  'Música romántica',
  'Música tradicional y folclórica',
  'Música urbana alternativa',
] as const;

const CANONICAL_GENRES_BY_LOWER = new Map<string, string>(
  [
    ...LATIN_GENRES_LIST,
    'Urbano',
    'Hip-Hop',
    'Pop',
    'Rock',
    'Flamenco',
    'Electrónica',
    'R&B / Soul',
    'Indie',
    'Instrumental',
    'Latino / Tropical',
  ].map((g) => [g.toLowerCase(), g]),
);

const PLATFORM_GENRE_ALIASES = new Set([
  '',
  'youtube music',
  'youtube',
  'yt music',
  'yt',
  'streaming',
  'streaming hd',
  'audius streaming',
  'jiosaavn',
  'música',
  'musica',
  'music',
  'worldwide',
  'general',
  'desconocido',
]);

const EXTERNAL_GENRE_MAP: Array<{ pattern: RegExp; genre: string }> = [
  { pattern: /\b(corridos?\s*tumbados?|sierreño)\b/i, genre: 'Corridos tumbados' },
  { pattern: /\b(regional\s+mexican[ao]?|banda|mariachi|norteñ[ao]|ranchera)\b/i, genre: 'Música regional mexicana' },
  { pattern: /\b(baile\s+funk|funk\s+brasileir[ao]|funk\s+brasileñ[ao]|funk\s+carioca)\b/i, genre: 'Funk brasileño' },
  { pattern: /\b(mpb|sertanejo|pagode|bossa\s+nova|ax[eé]|forr[oó]|pop\s+brasileir[ao]|pop\s+brasileñ[ao])\b/i, genre: 'Pop brasileño' },
  { pattern: /\b(salsa)\b/i, genre: 'Salsa' },
  { pattern: /\b(bachata)\b/i, genre: 'Bachata' },
  { pattern: /\b(merengue)\b/i, genre: 'Merengue' },
  { pattern: /\b(dembow)\b/i, genre: 'Dembow' },
  { pattern: /\b(cumbia)\b/i, genre: 'Cumbia' },
  { pattern: /\b(vallenato)\b/i, genre: 'Vallenato' },
  { pattern: /\b(reggaet[oó]n)\b/i, genre: 'Reguetón' },
  { pattern: /\b(trap\s+latino)\b/i, genre: 'Trap latino' },
  { pattern: /\b(rap\s+latino)\b/i, genre: 'Rap latino' },
  { pattern: /\b(rock\s+latino|rock\s+en\s+español)\b/i, genre: 'Rock latino' },
  { pattern: /\b(indie\s+latino)\b/i, genre: 'Indie latino' },
  { pattern: /\b(música\s+tropical|musica\s+tropical|kompa|compas|zouk|latino\s*\/\s*tropical)\b/i, genre: 'Música tropical' },
  { pattern: /\b(pop\s+latino|latin\s+pop|pop\s+en\s+español)\b/i, genre: 'Pop latino' },
  { pattern: /\b(urbano\s+latino|latin\s+urban)\b/i, genre: 'Urbano' },
  { pattern: /\b(hip[\s-]*hop\/rap|gangsta\s+rap|hardcore\s+rap|rap|hip[\s-]*hop)\b/i, genre: 'Hip-Hop' },
  { pattern: /\b(mandopop|k-pop|synthpop|electropop|pop)\b/i, genre: 'Pop' },
  { pattern: /\b(rock\s+y\s+alternativo|alternative|hard\s+rock|punk|metal|indie\s+rock|rock)\b/i, genre: 'Rock' },
  { pattern: /\b(flamenco|rumba|sevillanas|copla)\b/i, genre: 'Flamenco' },
  { pattern: /\b(dance|electronic|electr[oó]nica|house|techno|trance|dubstep|edm)\b/i, genre: 'Electrónica' },
  { pattern: /\b(r&b\/soul|r&b|soul|neo-soul|funk)\b/i, genre: 'R&B / Soul' },
  { pattern: /\b(indie|singer\/songwriter|cantautor|folk|acoustic|acústica)\b/i, genre: 'Indie' },
  { pattern: /\b(classical|clásica|instrumental|soundtrack|banda\s+sonora|ambient|jazz)\b/i, genre: 'Instrumental' },
];

const GENRE_RULES: Array<{ genre: string; pattern: RegExp }> = [
  {
    genre: 'Corridos tumbados',
    pattern:
      /\b(peso pluma|natanael cano|junior h|fuerza regida|tito double p|gabito ballesteros|oscar maydon|eslab[oó]n armado|chino pacas|corridos?\s*tumbados?|belikeada|g[eé]nesis|nata montana)\b/i,
  },
  {
    genre: 'Música regional mexicana',
    pattern:
      /\b(grupo frontera|car[ií]n le[oó]n|christian nodal|[aá]ngela aguilar|vicente fern[aá]ndez|alejandro fern[aá]ndez|mariachi|banda\s+ms|norteñ[ao]|ranchera)\b/i,
  },
  {
    genre: 'Funk brasileño',
    pattern:
      /\b(anitta|ludmilla|mc cabelinho|baile\s+funk|funk\s+generation|favela\s+love|proibid[aã]o)\b/i,
  },
  {
    genre: 'Pop brasileño',
    pattern:
      /\b(pabllo vittar|luan santana|mar[ií]lia mendon[cç]a|henrique\s*&\s*juliano|gusttavo lima|jorge\s*&\s*mateus|simone mendes|marisa monte|ivete sangalo|caetano veloso|gilberto gil|seu jorge|tim maia|sertanejo)\b/i,
  },
  {
    genre: 'Bachata',
    pattern: /\b(romeo santos|aventura|frank reyes|h[eé]ctor acosta|bachata)\b/i,
  },
  {
    genre: 'Salsa',
    pattern: /\b(grupo niche|joe arroyo|rub[eé]n blades|celia cruz|daniela darcourt|yahaira plasencia|servando y florentino|salsa)\b/i,
  },
  {
    genre: 'Merengue',
    pattern: /\b(juan luis guerra|milly quezada|sergio vargas|toño rosario|omega|merengue)\b/i,
  },
  {
    genre: 'Dembow',
    pattern: /\b(el alfa|tokischa|dembow)\b/i,
  },
  {
    genre: 'Cumbia',
    pattern: /\b(los [aá]ngeles azules|grupo 5|agua marina|la joaqui|lucas sugo|rombai|m[aá]rama|kchiporros|marilina|cumbia)\b/i,
  },
  {
    genre: 'Vallenato',
    pattern: /\b(carlos vives|vallenato)\b/i,
  },
  {
    genre: 'Urbano',
    pattern:
      /\b(bad bunny|quevedo|anuel|feid|rauw|karol g|ozuna|daddy yankee|myke towers|eladio|duki|bizarrap|mora|arc[aá]ngel|tainy|j balvin|maluma|nicky jam|sech|trueno|rel[sx] b|saiko|yan block|dei v|omar courtz|jc reyes|beny jr|la pantera|lucho rk|yung beef|delaossa|cruz cafun[eé]|omar montes|recycled j|maikel delacalle|ptazeta|albany|morad|rvfv|camin|bryant myers|clarent|hades66|jhayco|jhay cortez|lunay|kidd keo|bad gyal|gsus iz|cris mj|floyymenor|tiago pzk|lit killah|khea|emilia|maria becerra|nicki nicole|young miko|villano antillano|yandel|wisin|plan b|ñengo flow|cosculluela|tego calder[oó]n|don omar|chencho corleone|farruko|blessd|ryan castro|kapo|be[eé]le|manuel turizo|young cister|polim[aá]|pablo chill-e|pailita|luar la l|ysy a|reggaet[oó]n|reggaeton|perreo|trap|urbano|bzrp|malianteo|bandolero)\b/i,
  },
  {
    genre: 'Hip-Hop',
    pattern:
      /\b(kendrick|drake|kanye|travis scott|eminem|j\.?\s*cole|tyler,?\s*the creator|residente|canserbero|natos|waor|ayax|prok|fernando\s?costa|kase\.?o|hoke|foyone|sfdk|toteking|nach|violadores del verso|chuty|acru|wos|c\.?\s*tangana|israel b|2pac|tupac|snoop dogg|metro boomin|playboi carti|future|21 savage|nas|jay-z|mac miller|a\$ap rocky|asap rocky|santa fe klan|alem[aá]n|gera mx|nanpa b[aá]sico|akapellah|neutro shorty|ana tijoux|orishas|wyclef jean|matu[eê]|filipe ret|rap|hip-hop|hip hop|freestyle|boombap|drill|cypher)\b/i,
  },
  {
    genre: 'Flamenco',
    pattern:
      /\b(niña pastori|nina pastori|estrella morente|india mart[ií]nez|miguel poveda|jos[eé] merc[eé]|camar[oó]n|paco de luc[ií]a|el barrio|andy y lucas|andy & lucas|los del r[ií]o|antonio carmona|ketama|kiko veneno|triana|flamenco|rumba|buler[ií]a|sevillanas)\b/i,
  },
  {
    genre: 'Electrónica',
    pattern:
      /\b(daft punk|fred again|disclosure|justice|calvin harris|david guetta|ti[eë]sto|fisher|skrillex|bicep|caribou|four tet|peggy gou|deadmau5|avicii|martin garrix|charlotte de witte|amelie lens|solomun|kaytranada|techno|house|synth|edm|electro|electr[oó]nica|remix|club mix)\b/i,
  },
  {
    genre: 'Rock',
    pattern:
      /\b(estopa|fito|fitipaldis|oreja de van gogh|amaral|hombres g|extremoduro|marea|la fuga|vetusta morla|leiva|pereza|m-clan|canto del loco|los secretos|arde bogot[aá]|izal|sidecars|celtas cortos|m[aä]go de oz|jarabe de palo|loquillo|arctic monkeys|tame impala|queen|nirvana|radiohead|coldplay|muse|the strokes|foo fighters|metallica|pink floyd|soda stereo|fito p[aá]ez|charly garc[ií]a|andrés calamaro|babas[oó]nicos|los fabulosos cadillacs|airbag|man[aá]|caf[eé] tacvba|zo[eé]|molotov|juanes|los bunkers|los prisioneros|la ley|cuarteto de nos|no te va gustar|la vela puerca|legi[aã]o urbana|skank|h[eé]roes del silencio|ac\/dc|linkin park|rock|punk|metal|grunge|alternativo)\b/i,
  },
  {
    genre: 'R&B / Soul',
    pattern:
      /\b(frank ocean|sza|daniel caesar|alicia keys|anderson \.paak|the weeknd|usher|sade|amy winehouse|brent faiyaz|giveon|kali uchis|r&b|soul|neo-soul)\b/i,
  },
  {
    genre: 'Indie',
    pattern:
      /\b(natalia lafourcade|jorge drexler|ed maverick|mon laferte|gepe|rawayana|mac demarco|phoebe bridgers|bon iver|love of lesbian|cala vento|carolina durante|sen senra|alizzz|rusowsky|ralphie choo|guitarr[ai]cadela|indie|acoustic|ac[uú]stica|unplugged)\b/i,
  },
  {
    genre: 'Pop',
    pattern:
      /\b(taylor swift|dua lipa|billie eilish|ariana grande|bruno mars|aitana|rosal[ií]a|lola [ií]ndigo|ana mena|melendi|pablo albor[aá]n|manuel carrasco|beret|alejandro sanz|enrique iglesias|david bisbal|dani mart[ií]n|dani fern[aá]ndez|nil moliner|[aá]lvaro de luna|mal[uú]|pablo l[oó]pez|vanesa mart[ií]n|m[oó]nica naranjo|nathy peluso|shakira|sebasti[aá]n yatra|morat|camilo|tini|lali|miranda|kenia os|julieta venegas|danna|humbe|danny ocean|elena rose|lasso|ricardo arjona|luis miguel|kany garc[ií]a|luis fonsi|olivia rodrigo|sabrina carpenter|harry styles|ed sheeran|lorde|charli xcx|pop)\b/i,
  },
  {
    genre: 'Instrumental',
    pattern:
      /\b(ludovico|hans zimmer|max richter|chopin|mozart|beethoven|vivaldi|piano|orquesta|sinfon[ií]a|instrumental|ambient|lo-fi|lofi)\b/i,
  },
];

export function inferGenreFromMeta(meta?: {
  title?: string;
  artist?: string;
  album?: string;
}): string {
  const haystack = `${meta?.artist ?? ''} ${meta?.title ?? ''} ${meta?.album ?? ''}`.trim();
  if (haystack) {
    for (const rule of GENRE_RULES) {
      if (rule.pattern.test(haystack)) {
        return rule.genre;
      }
    }
  }
  return 'Música';
}

export function normalizeMusicGenre(
  rawGenre: string | undefined,
  meta?: { title?: string; artist?: string; album?: string },
): string {
  const trimmed = (rawGenre ?? '').trim();
  const lower = trimmed.toLowerCase();
  if (trimmed && !PLATFORM_GENRE_ALIASES.has(lower)) {
    const exactCanonical = CANONICAL_GENRES_BY_LOWER.get(lower);
    if (exactCanonical) {
      return exactCanonical;
    }
    for (const ext of EXTERNAL_GENRE_MAP) {
      if (ext.pattern.test(trimmed)) {
        return ext.genre;
      }
    }
    if (lower === 'música latina' || lower === 'musica latina' || lower === 'latin') {
      const inferred = inferGenreFromMeta(meta);
      return inferred !== 'Música' ? inferred : 'Urbano';
    }
    return trimmed;
  }
  return inferGenreFromMeta(meta);
}

export function sanitizeFormatLabel(rawFormat: string | undefined): string {
  const trimmed = (rawFormat ?? '').trim();
  if (!trimmed || /\b(yt music|yt video|youtube)\b/i.test(trimmed)) {
    return 'Audio HD · Completa';
  }
  return trimmed;
}
