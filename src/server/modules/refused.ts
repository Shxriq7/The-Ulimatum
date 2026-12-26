/**
 * Businesses we refuse, as clients and as companies we write to: riba, alcohol, gambling and other clearly haram trades.
 * Word matching catches the obvious ones for free. It reads a business's name, industry or own description, never
 * free research notes ("opposite the casino" is not a casino). Everything subtler is the chat's call (`research.halal`).
 */
const REFUSED: [reason: string, words: RegExp][] = [
  ["alcohol", /\b(alcohol|alcoholic|liquors?|wines?|winery|wineries|beers?|brewery|breweries|brewing company|distillery|distilleries|whisk(?:e)?y|vodka|cocktails?|pubs?|night ?clubs?)\b|خمور|كحول/],
  ["gambling", /\b(casinos?|gambling|betting|bookmakers?|poker|lottery|lotteries|sportsbook)\b|كازينو|قمار/],
  ["interest-based finance", /\b(banks?|banking|loans?|lending|lenders?|mortgages?|moneylend(?:er|ers|ing)|payday|credit cards?|forex|cfds?)\b|بنك|قروض/],
  ["conventional insurance", /\b(insurance|insurers?|reinsurance)\b|تأمين/],
  ["pork", /\b(pork|swine|pig farm(?:s|ing)?)\b/],
  ["adult content", /\b(adult entertainment|porn\w*|escorts?|strip clubs?|onlyfans)\b/],
  ["tobacco", /\b(tobacco|cigarettes?|cigars?|vapes?|vaping|shisha|hookah)\b|تبغ|شيشة/],
  ["fortune telling or magic", /\b(astrolog\w+|horoscopes?|fortune[- ]tell\w+|psychics?|tarot)\b/],
];

/** Halal uses of the same words. Removed before matching. */
const FINE = /\b(?:non|zero|no)[- ]alcohol(?:ic)?\b|\balcohol[- ]free\b|\b(?:food|blood|power|piggy|seed|data|time|eye|river|west) banks?\b/g;
const ISLAMIC = /\b(islamic|islami|shari'?a?h?[- ]compliant|takaful|halal)\b|إسلامي|الإسلامي|تكافل/;

/** Why this business looks refused, or null. */
export function refusedReason(...about: (string | null | undefined)[]): string | null {
  const text = about.filter(Boolean).join("\n").toLowerCase().replace(FINE, " ");
  const islamicFinance = ISLAMIC.test(text);
  for (const [reason, words] of REFUSED) {
    if (islamicFinance && (reason === "interest-based finance" || reason === "conventional insurance")) continue;
    const hit = text.match(words);
    if (hit) return `${reason} ("${hit[0]}")`;
  }
  return null;
}
